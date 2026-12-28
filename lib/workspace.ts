import { promises as fs } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { redact } from "./redact";
import { isTransientNetworkError } from "./network-errors";
import { DEVOPS_FILE, devBranchFrom } from "./dev-branch";
import { strandedMds } from "./task-source";

/** What commitAndPush reports when the working copy holds nothing to commit. */
export const NO_CHANGES_DETAIL = "keine Aenderungen";

// Git workspace helpers for req-006. Clones/updates a target repo into a work
// dir using the GitHub token for auth, and ensures the `dev` branch. All git
// runs shell out; process output is captured for logging.
//
// req-013 adds a second way to check a repo out: the appbaua rollout must not
// leave a `dev` branch behind in a repo that never had one, so it takes the
// repo's own default branch in that case (prepareRepoOnDevOrDefault).
//
// req-020 adds the third and makes it the one the worker's own steps use
// (prepareRepoOnConvention): the branch is no longer appbaua's decision at all,
// it is read from the TARGET repo's devops.md. prepareRepo — fixed on `dev`,
// creating it where there is none — is left for appbaua's OWN checkout, the
// source of the rollout, where `dev` is a fact and not an assumption.
//
// bug-020: every call that leaves the machine (clone, fetch, the ls-remote
// probes) goes through runRemote, which grants it ONE second attempt when the
// first failed on the network — and only then. A repo the worker cannot prepare
// is a repo whose whole run is lost, and a single connect that never came up was
// costing several of those a week.
//
// bug-003: the token is never part of the remote URL — it travels as an HTTP
// Authorization header supplied per call (see authEnv), so it lands neither in
// `.git/config` nor in the URL git quotes back in its error messages. What git
// does print goes through the redaction filter before anyone logs it.

const WORK_ROOT = process.env.WORKER_WORKDIR || "/tmp/appbaua-work";

export type RunResult = {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
  /**
   * The signal that ended the process, if it died from one instead of exiting
   * on its own (bug-026) — e.g. "SIGKILL" when the kernel's OOM killer picked
   * it. Optional: run()'s own timeout kill never sets this (it settles via
   * timeoutResult before the real exit arrives), and most callers never care.
   */
  signal?: NodeJS.Signals | null;
};

export type RunOptions = {
  cwd?: string;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  /**
   * Called with every stdout/stderr chunk as it arrives (req-008), so a
   * caller can publish a live tail while the process is still running. The
   * full output is still returned at the end.
   */
  onData?: (chunk: string) => void;
  /**
   * How the child's stdin is wired. "ignore" closes it right away, which
   * keeps a CLI from waiting on (and warning about) piped input that never
   * comes (bug-001). Defaults to a pipe nobody writes to.
   */
  stdin?: "ignore" | "pipe";
  /**
   * Wie lange der Prozessbaum nach dem freundlichen Beenden noch bekommt, bevor
   * er hart abgeschossen wird (bug-023). Naht fuer Tests; im Betrieb gilt
   * {@link TREE_KILL_GRACE_MS}.
   */
  killGraceMs?: number;
  /**
   * Bricht den Lauf von aussen ab (bug-030: der Stopp-Knopf im Chat). Behandelt
   * wie ein Timeout, nur ausgeloest durch den Aufrufer statt durch die Uhr:
   * derselbe Prozessbaum-Kill, dieselbe Gnadenfrist, und das Ergebnis traegt
   * {@link ABORT_EXIT_CODE} statt eines echten Exit-Codes.
   */
  signal?: AbortSignal;
};

/** Seam so the git calls below can be observed in tests without a real repo. */
export type WorkspaceDeps = {
  runImpl?: typeof run;
  /**
   * The pause between the two attempts of a remote call (bug-020). A seam of
   * its own so a test does not have to sit the wait out.
   */
  sleepImpl?: (ms: number) => Promise<void>;
};

/**
 * A working copy plus the branch it is sitting on (req-013, req-020), and what
 * an earlier, aborted run had left lying in it and was thrown away before this
 * one started (bug-047) — empty or absent when there was nothing.
 */
export type PreparedRepo = {
  dir: string;
  branch: string;
  discarded?: string[];
  /**
   * What happened to commits an earlier run had made but never got onto the
   * server (bug-050) — pushed now, kept for the next push, or parked on a
   * branch of their own. Empty or absent when there were none.
   */
  rescued?: Rescued[];
};

/** One Verlauf note about rescued commits (bug-050): what happened, and whether they are on the server now. */
export type Rescued = { message: string; onServer: boolean };

/**
 * Thrown when a target repo has no branch the worker may work on (bug-050): no
 * `dev` on the server, and the repo's devops.md does not name one. Falling back
 * to the default branch is exactly what cost Landhus eleven drafts — so the
 * step does not start, and the Verlauf says what is missing.
 */
export class NoWorkBranchError extends Error {
  constructor(readonly defaultBranch: string | null) {
    super(
      "Branch `dev` gibt es auf dem Server nicht, und delivery/devops.md nennt keinen Arbeits-Branch" +
        (defaultBranch ? ` — der Worker arbeitet nicht auf dem Default-Branch \`${defaultBranch}\`` : "") +
        `. Abhilfe: Branch \`dev\` anlegen oder ihn in delivery/devops.md unter "## Environments" nennen.`,
    );
    this.name = "NoWorkBranchError";
  }
}

export type PrepareDeps = WorkspaceDeps & {
  /**
   * Keep what is in the working copy (bug-040): no `reset --hard`, no
   * `git clean`. Only the chat sets this — it works like a session at a
   * machine, so local commits and edits survive until Claude pushes or drops
   * them. The remote's state is fetched, never forced onto the branch; Claude
   * pulls it itself. The worker keeps the default (reset to origin).
   */
  keepLocalWork?: boolean;
  /**
   * Reads the repo's devops.md out of the working copy (req-020). A seam of its
   * own, so the branch decision is testable without a filesystem.
   */
  readFileImpl?: (dir: string, rel: string) => Promise<string | null>;
  /**
   * Clone roots are a shared resource keyed only by the repo's normalized URL
   * (see repoDir), so two callers that must never see each other's working
   * copy need two different roots. req-040 is the first such caller: the chat
   * clones each target repo under its OWN root (chat-workspace.ts), separate
   * from the worker's — a chat edit must never land in the worker's checkout
   * and vice versa. Defaults to WORK_ROOT, the worker's own root, so every
   * existing caller is unaffected.
   */
  root?: string;
  /** The clock that names a branch rescued commits are parked on (bug-050). */
  now?: () => Date;
};

// bug-023: Ein Aufruf nimmt seinen GANZEN Prozessbaum mit, nicht nur sein
// direktes Kind. Vorher hing an jedem vorzeitig beendeten Lauf ein Rudel
// Enkelprozesse: `npm test` startet vitest, vitest startet seinen Worker-Pool,
// und ein SIGKILL an `npm` liess die Pool-Prozesse — je rund ein Gigabyte —
// einfach weiterlaufen. Am 26.09. hielt der Container so 4,7 GB mit vier
// vitest-Prozessen aus einem Lauf von sechs Tagen zuvor, bis der OOM-Killer auf
// demselben Rechner einen fremden Prod-Deploy samt Runner-Dienst erwischte.
//
// Das ist NICHT bug-018: dessen `init: true` raeumt ab, was BEENDET ist. Ein
// lebender Enkel ist kein Zombie, den bringt kein init um. Also muss der Lauf es
// selbst tun — ueber eine eigene Prozessgruppe pro Aufruf (`detached: true`,
// womit die PID des Kindes die Gruppen-ID IST), die als GANZES beendet wird:
// freundlich per SIGTERM, und was darauf nicht reagiert, nach
// TREE_KILL_GRACE_MS hart per SIGKILL.

/**
 * Wie lange ein Prozessbaum nach dem freundlichen Beenden noch bekommt, bevor er
 * hart abgeschossen wird (bug-023).
 *
 * Dieselbe Frist deckt den zweiten Fall ab, in dem ein Lauf sonst haengen
 * bliebe: Das direkte Kind ist durch, aber ein Enkel haelt noch die
 * Ausgabe-Pipe offen, weshalb `close` nie kommt.
 */
export const TREE_KILL_GRACE_MS = 5_000;

/**
 * Der Code, den ein Lauf traegt, den `signal` von aussen abgebrochen hat
 * (bug-030) — unterscheidbar von einem echten Exit-Code UND vom
 * Timeout-Code 124, weil beide Faelle unterschiedlich behandelt werden
 * muessen (ein Timeout ist ein echter Fehler, ein Abbruch nicht).
 */
export const ABORT_EXIT_CODE = 130;

/**
 * Die Prozessgruppen der Kinder, deren Aufruf gerade laeuft (bug-023). Damit
 * kann ein Worker, der selbst beendet wird, seine Laeufe mitnehmen statt sie an
 * PID 1 zu vererben — siehe {@link installProcessTreeCleanup}.
 */
const liveGroups = new Set<number>();

/**
 * Ein Signal an die ganze Prozessgruppe `pid` — also an das Kind UND jeden
 * Enkel, der die Gruppe geerbt hat. Das negative Argument ist der ganze Trick;
 * dass es eine Gruppe gibt, ist das `detached: true` in {@link run}.
 *
 * false heisst: da ist keine Gruppe (mehr). Ein bereits leerer Baum ist der
 * Normalfall nach einem sauberen Lauf, kein Fehler.
 */
export function killProcessGroup(
  pid: number,
  signal: NodeJS.Signals = "SIGKILL",
): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

/**
 * Wie {@link killProcessGroup}, faellt aber auf das Kind allein zurueck, wenn es
 * keine Gruppe gibt (eine Plattform ohne setsid). Nur fuer ein Kind, das
 * NACHWEISLICH noch laeuft: nach dem Abraeumen des Kindes darf seine PID nicht
 * mehr einzeln beschossen werden, weil sie da schon neu vergeben sein kann.
 */
export function killProcessTree(
  pid: number,
  signal: NodeJS.Signals = "SIGKILL",
): boolean {
  if (killProcessGroup(pid, signal)) return true;
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    return false;
  }
}

/**
 * Alle laufenden Prozessbaeume dieses Prozesses beenden (bug-023) und
 * zurueckgeben, wie viele es waren. Gedacht fuer das Ende des Workers: ein
 * abgebrochener Lauf nimmt seine Kindprozesse mit.
 */
export function killAllProcessTrees(
  signal: NodeJS.Signals = "SIGKILL",
): number {
  let killed = 0;
  for (const pid of [...liveGroups]) {
    if (killProcessTree(pid, signal)) killed++;
  }
  return killed;
}

/** Wie viele Prozessbaeume gerade laufen — fuer Diagnose und Tests. */
export function liveProcessTreeCount(): number {
  return liveGroups.size;
}

/** Signale, nach denen der Worker seine Kindprozesse mitnimmt (bug-023). */
export const CLEANUP_SIGNALS: NodeJS.Signals[] = ["SIGTERM", "SIGINT", "SIGHUP"];

type CleanupTarget = {
  on(event: string, listener: () => void): unknown;
  exit?: (code?: number) => void;
};

let cleanupInstalled = false;

/**
 * Den Prozess so verdrahten, dass er beim Beenden keine Kindprozesse
 * zuruecklaesst (bug-023). Aufgerufen vom Worker-Einstiegspunkt.
 *
 * Notwendig geworden durch die eigene Prozessgruppe: Ein Kind in der Gruppe
 * seines Elternteils stirbt mit, wenn diese Gruppe beendet wird — ein detached
 * Kind nicht. Was der Lauf an Robustheit gewinnt, muss er hier zurueckgeben.
 *
 * Gibt false zurueck, wenn schon verdrahtet — zweimal registrieren wuerde nur
 * Listener stapeln.
 */
export function installProcessTreeCleanup(
  target: CleanupTarget = process,
): boolean {
  if (cleanupInstalled) return false;
  cleanupInstalled = true;
  // Beim regulaeren Ende ist nichts mehr abzuwarten, nur noch abzuraeumen.
  target.on("exit", () => {
    killAllProcessTrees();
  });
  for (const signal of CLEANUP_SIGNALS) {
    target.on(signal, () => {
      killAllProcessTrees();
      // Ein eigener Signal-Listener ersetzt das Standardverhalten, also muss das
      // Beenden hier von Hand nachgeholt werden.
      target.exit?.(0);
    });
  }
  return true;
}

/**
 * Die eigene Umgebung ohne die Datenbank-Zugangsdaten (bug-064): alles ausser
 * `PG*` und `DATABASE_URL`.
 *
 * Was hier gestartet wird, arbeitet in einem Ziel-Repo, und dessen
 * Postgres-Treiber nimmt `PG*` von selbst, wenn das Repo keine Datenbank nennt —
 * so liefen fremde Migrationen in appbauas eigene Datenbank. Keiner dieser
 * Prozesse braucht sie; auf die Datenbank greift nur der Worker selbst zu.
 */
function envWithoutDatabase(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (name.startsWith("PG") || name === "DATABASE_URL") delete env[name];
  }
  return env;
}

export function run(
  cmd: string,
  args: string[],
  opts: RunOptions = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: { ...envWithoutDatabase(), ...opts.env },
      stdio: [opts.stdin ?? "pipe", "pipe", "pipe"],
      // Eigene Prozessgruppe fuer diesen Aufruf (bug-023): erst damit gibt es
      // ueberhaupt etwas, das man als Ganzes beenden kann.
      detached: true,
    });
    // Ohne PID ist der Start gescheitert; dann kommt gleich "error".
    const pid = child.pid;
    if (pid !== undefined) liveGroups.add(pid);

    const graceMs = opts.killGraceMs ?? TREE_KILL_GRACE_MS;
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    let hardTimer: NodeJS.Timeout | null = null;
    let drainTimer: NodeJS.Timeout | null = null;

    const timeoutResult = (): RunResult => ({
      ok: false,
      code: 124,
      stdout,
      stderr: stderr + "\n[timeout]",
    });
    // bug-030: derselbe Baum-Kill wie ein Timeout, nur vom Aufrufer statt von
    // der Uhr ausgeloest — der Stopp-Knopf im Chat hat keinen anderen Griff auf
    // den laufenden Prozess als den, den diese Funktion schon fuer Timeouts hat.
    const abortResult = (): RunResult => ({
      ok: false,
      code: ABORT_EXIT_CODE,
      stdout,
      stderr: stderr + "\n[aborted]",
    });
    const exitResult = (
      code: number | null,
      signal: NodeJS.Signals | null,
    ): RunResult =>
      timedOut
        ? timeoutResult()
        : aborted
          ? abortResult()
          : { ok: code === 0, code: code ?? 1, stdout, stderr, signal };

    const onAbort = () => {
      aborted = true;
      if (pid === undefined) return;
      killProcessTree(pid, "SIGTERM");
      hardTimer = setTimeout(() => settle(abortResult()), graceMs);
    };

    /**
     * Den Aufruf genau einmal beantworten — und dabei den Prozessbaum
     * abraeumen. Was jetzt noch laeuft, hat niemanden mehr, der auf es wartet;
     * genau diese Prozesse waren es, die tagelang den Speicher hielten.
     */
    const settle = (result: RunResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (hardTimer) clearTimeout(hardTimer);
      if (drainTimer) clearTimeout(drainTimer);
      // Der Listener muss weg, sobald der Aufruf beantwortet ist — sonst
      // koennte ein spaeteres abort() noch diese PID treffen, die inzwischen
      // an einen voellig anderen Prozess neu vergeben sein kann.
      opts.signal?.removeEventListener("abort", onAbort);
      if (pid !== undefined) {
        killProcessGroup(pid, "SIGKILL");
        liveGroups.delete(pid);
      }
      resolve(result);
    };

    if (opts.signal?.aborted) {
      // Schon abgebrochen, bevor der Prozess ueberhaupt antworten konnte —
      // kein Fall fuer onAbort, der auf das "abort"-Ereignis wartet.
      settle(abortResult());
      return;
    }
    opts.signal?.addEventListener("abort", onAbort);

    timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          if (pid === undefined) return;
          // Erst freundlich an den ganzen Baum, damit ein Testlauf noch seine
          // Kinder einsammeln kann ...
          killProcessTree(pid, "SIGTERM");
          hardTimer = setTimeout(() => {
            // ... und was darauf nicht reagiert, wird hart beendet. Danach ist
            // der Aufruf erledigt, auch wenn noch jemand die Pipe haelt.
            settle(timeoutResult());
          }, graceMs);
        }, opts.timeoutMs)
      : null;
    const emit = (chunk: string) => {
      if (!opts.onData) return;
      // A broken listener must never take the process down.
      try {
        opts.onData(chunk);
      } catch {
        /* ignore */
      }
    };
    // Optional chaining because an explicit stdio array widens the spawn type:
    // both streams are pipes here, so they are always present.
    child.stdout?.on("data", (d) => {
      const s = d.toString();
      stdout += s;
      emit(s);
    });
    child.stderr?.on("data", (d) => {
      const s = d.toString();
      stderr += s;
      emit(s);
    });
    child.on("close", (code, signal) => {
      settle(exitResult(code, signal));
    });
    // Das direkte Kind ist durch, aber "close" wartet zusaetzlich darauf, dass
    // die Ausgabe-Stroeme zugehen — und die haelt ein Enkel offen, der die Pipe
    // geerbt hat. Bleibt "close" aus, ist der Aufruf nach derselben Frist
    // trotzdem vorbei; settle raeumt den Rest der Gruppe ab (bug-023).
    child.on("exit", (code, signal) => {
      if (settled || drainTimer) return;
      drainTimer = setTimeout(() => settle(exitResult(code, signal)), graceMs);
    });
    child.on("error", (err) => {
      settle({ ok: false, code: 127, stdout, stderr: String(err) });
    });
  });
}

/**
 * Was this git call defeated on the way to the remote, rather than by anything
 * about the repo itself (bug-020)? A connect that never came up, a host that did
 * not resolve, a connection that dropped mid-transfer — those are the ones a
 * second attempt a few seconds later regularly gets through.
 *
 * A missing permission, an unknown repo or a rejected token read differently and
 * would fail identically the second time, so none of their words are listed
 * here: retrying those is nothing but lost minutes.
 *
 * `[timeout]` is what `run` appends when IT cut the call off (see
 * REMOTE_PROBE_TIMEOUT_MS) — the same hanging connection, only noticed by us
 * instead of by git.
 */
// Liegt seit req-037 in `network-errors.ts` — die Oberflaeche braucht dieselbe
// Pruefung, kann diese Datei aber nicht importieren (node:path, node:fs,
// Kindprozesse). Re-exportiert, damit die bisherigen Aufrufer unveraendert
// bleiben.
export { isTransientNetworkError } from "./network-errors";

/**
 * How long the second attempt waits (bug-020). Long enough for a blip to pass,
 * short enough that a real outage is not dragged out — and there is exactly one
 * retry, so this is paid at most once per call.
 */
export const NETWORK_RETRY_DELAY_MS = 5_000;

/**
 * Wall-clock cap for the ref probes (bug-020). git has no connect timeout of its
 * own — the reported outage sat 134 s in a connect that was never going to come
 * up — so the cap has to be ours. It applies to `ls-remote` only: listing refs
 * is a few kilobytes, so a probe still silent after half a minute is dead, while
 * clone and fetch move real data and keep their open end.
 */
export const REMOTE_PROBE_TIMEOUT_MS = 30_000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * A git call that talks to the remote, with exactly ONE second attempt when the
 * first one lost the network (bug-020). One, not more: a repeated failure is an
 * outage, and further tries only stretch the standstill.
 */
async function runRemote(
  git: typeof run,
  args: string[],
  opts: RunOptions,
  wait: (ms: number) => Promise<void>,
): Promise<RunResult> {
  const first = await git("git", args, opts);
  if (first.ok || !isTransientNetworkError(first.stderr)) return first;
  await wait(NETWORK_RETRY_DELAY_MS);
  return git("git", args, opts);
}

/**
 * The URL git talks to and stores in `.git/config`: plain https, no credentials
 * (bug-003).
 */
export function remoteUrl(normalizedUrl: string): string {
  // normalizedUrl is like github.com/owner/repo
  return `https://${normalizedUrl}.git`;
}

/**
 * The Authorization header value that authenticates the PAT against GitHub.
 * Same credential as before (`x-access-token:<PAT>`), only sent as HTTP Basic
 * auth instead of being baked into the URL.
 */
export function basicAuthHeader(token: string): string {
  const basic = Buffer.from(`x-access-token:${token}`, "utf8").toString("base64");
  return `Authorization: Basic ${basic}`;
}

/**
 * Environment for every git call that talks to the remote (bug-003). The header
 * is handed over as one-shot config via GIT_CONFIG_*, which is what
 * `git -c http.extraHeader=…` does — but it also keeps the token out of the
 * process command line, where any `ps` could read it. Command-level config is
 * never written to `.git/config`, so nothing of this survives the call.
 */
export function authEnv(token: string): Record<string, string> {
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.extraHeader",
    GIT_CONFIG_VALUE_0: basicAuthHeader(token),
    // Headless worker: a rejected header must fail the call, not park git on a
    // username prompt that nobody will ever answer.
    GIT_TERMINAL_PROMPT: "0",
  };
}

/**
 * Git credential helper that answers from the `GITHUB_TOKEN` environment
 * variable (bug-041). The chat lets Claude run a plain `git push` / `git pull`
 * in its working copy; the helper makes git find the token without it being
 * written anywhere — `.git/config` holds only the name of the variable.
 */
export const ENV_CREDENTIAL_HELPER =
  '!f() { test "$1" = get || exit 0; echo username=x-access-token; echo "password=$GITHUB_TOKEN"; }; f';

/** Local directory name for a repo (owner-repo), under `root` (default: the worker's own). */
export function repoDir(normalizedUrl: string, root: string = WORK_ROOT): string {
  const slug = normalizedUrl.replace(/[^a-z0-9]+/gi, "-");
  return path.join(root, slug);
}

/** The branch the worker commits on (delivery/devops.md). */
export const DEV_BRANCH = "dev";

/**
 * Clone (or fetch+reset) the repo into its work dir and make it commit-ready.
 * Which branch is checked out afterwards is left to the caller — that is the
 * only thing prepareRepo and prepareRepoOnDevOrDefault disagree about.
 */
async function syncRepo(
  normalizedUrl: string,
  token: string,
  git: typeof run,
  wait: (ms: number) => Promise<void>,
  root: string = WORK_ROOT,
  withCredentialHelper = false,
  keepLocalWork = false,
): Promise<{ dir: string; auth: Record<string, string>; discarded: string[] }> {
  const dir = repoDir(normalizedUrl, root);
  const url = remoteUrl(normalizedUrl);
  const auth = authEnv(token);
  await fs.mkdir(root, { recursive: true });

  const exists = await fs
    .stat(path.join(dir, ".git"))
    .then(() => true)
    .catch(() => false);

  if (!exists) {
    const clone = await runRemote(git, ["clone", url, dir], { env: auth }, wait);
    if (!clone.ok) throw new Error(`clone failed: ${redact(clone.stderr, [token])}`);
  } else {
    // Rewriting the remote also heals a working copy an earlier worker left
    // behind with the token in its URL: set-url replaces that line in
    // .git/config with the credential-free one (bug-003).
    await git("git", ["remote", "set-url", "origin", url], { cwd: dir });
    const fetch = await runRemote(
      git,
      ["fetch", "origin"],
      { cwd: dir, env: auth },
      wait,
    );
    if (!fetch.ok) throw new Error(`fetch failed: ${redact(fetch.stderr, [token])}`);
  }

  // A run that was cut off mid-work (container restart, deploy) leaves its
  // edits behind, and the checkout below then refuses to overwrite them — for
  // every later run of this repo, not just the aborted one (bug-047). So start
  // from a clean slate, and say what was thrown away. The chat keeps its work
  // on purpose (bug-040).
  const discarded =
    exists && !keepLocalWork ? await discardLeftovers(git, dir) : [];

  // Ensure identity so commits succeed in a fresh container.
  await git("git", ["config", "user.email", "worker@appbaua.local"], { cwd: dir });
  await git("git", ["config", "user.name", "appbaua-worker"], { cwd: dir });

  if (withCredentialHelper) {
    await git("git", ["config", "credential.helper", ENV_CREDENTIAL_HELPER], {
      cwd: dir,
    });
  }

  return { dir, auth, discarded };
}

/**
 * Throw away whatever uncommitted work lies in the working copy — tracked edits
 * and untracked files alike — and return the paths that were dropped (bug-047).
 * Ignored files (node_modules, .env, …) are not leftovers and stay. A clean
 * working copy costs one `git status` and nothing else.
 */
async function discardLeftovers(git: typeof run, dir: string): Promise<string[]> {
  const status = await git(
    "git",
    ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    { cwd: dir },
  );
  if (!status.ok) return [];
  const paths = parsePorcelainZ(status.stdout);
  if (paths.length === 0) return [];
  // An interrupted merge would survive a plain reset of the files; drop it too.
  await git("git", ["merge", "--abort"], { cwd: dir });
  await git("git", ["reset", "--hard"], { cwd: dir });
  await git("git", ["clean", "-fd"], { cwd: dir });
  return paths;
}

/** Paths out of `git status --porcelain=v1 -z` (a rename names its target). */
export function parsePorcelainZ(out: string): string[] {
  const parts = out.split("\0");
  const paths: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    paths.push(entry.slice(3));
    // Renames and copies carry their source as the next NUL-separated field.
    if (entry[0] === "R" || entry[0] === "C") i++;
  }
  return paths;
}

/** How many discarded paths the Verlauf names before it only counts. */
const DISCARDED_LISTED = 10;

/**
 * The Verlauf line for what an aborted run had left behind (bug-047), or ""
 * when nothing was thrown away.
 */
export function describeDiscarded(paths: string[]): string {
  if (paths.length === 0) return "";
  const shown = paths.slice(0, DISCARDED_LISTED).join(", ");
  const rest = paths.length - DISCARDED_LISTED;
  return (
    "Liegengebliebenes eines abgebrochenen Laufs verworfen: " +
    shown +
    (rest > 0 ? ` und ${rest} weitere` : "")
  );
}

/**
 * Does the remote have this BRANCH? Asked as `refs/heads/<name>`, so a tag of
 * the same name cannot pass for one — the answer decides whether the rollout
 * may check the branch out, and a wrong yes would end in creating it (req-013).
 *
 * A lost connection here is not an answer at all: it would read as "no such
 * branch" and send the caller off to the default branch, or worse, off to create
 * one. So this probe gets the second attempt too (bug-020).
 */
async function remoteHasBranch(
  git: typeof run,
  dir: string,
  auth: Record<string, string>,
  branch: string,
  wait: (ms: number) => Promise<void>,
): Promise<boolean> {
  const res = await runRemote(
    git,
    ["ls-remote", "--exit-code", "origin", `refs/heads/${branch}`],
    { cwd: dir, env: auth, timeoutMs: REMOTE_PROBE_TIMEOUT_MS },
    wait,
  );
  return res.ok;
}

/**
 * Track `branch` and reset the working copy to it. Only for a branch that
 * exists on the remote — that is what makes the reset meaningful. A checkout
 * that fails throws instead of leaving the caller on some other branch: work
 * committed on the wrong branch is worse than a step that says it could not
 * start (req-020).
 */
async function checkoutTracking(
  git: typeof run,
  dir: string,
  branch: string,
  token: string,
  keepLocalWork = false,
  now: () => Date = () => new Date(),
): Promise<Rescued[]> {
  if (keepLocalWork) {
    // Already on the branch: touch nothing. Otherwise switch to the existing
    // local branch (keeping its unpushed commits) or create it from the remote.
    if ((await currentBranch(git, dir)) === branch) return [];
    const local = await git(
      "git",
      ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`],
      { cwd: dir },
    );
    const sw = await git(
      "git",
      local.ok
        ? ["checkout", branch]
        : ["checkout", "-B", branch, `origin/${branch}`],
      { cwd: dir },
    );
    if (!sw.ok) {
      throw new Error(`checkout ${branch} failed: ${redact(sw.stderr, [token])}`);
    }
    return [];
  }
  // Commits an earlier run made but never got onto the server must not be
  // reset away (bug-050): that is how Landhus lost eleven drafts while the
  // Verlauf listed them as written.
  const rescue = await rescueUnpushed(git, dir, branch, token, now);
  if (rescue.onBranch) return rescue.notes;
  const co = await git("git", ["checkout", "-B", branch, `origin/${branch}`], {
    cwd: dir,
  });
  if (!co.ok) {
    throw new Error(`checkout ${branch} failed: ${redact(co.stderr, [token])}`);
  }
  await git("git", ["reset", "--hard", `origin/${branch}`], { cwd: dir });
  return rescue.notes;
}

/** Prefix of the branch unpushed commits are parked on when they no longer fit (bug-050). */
export const RESCUE_BRANCH_PREFIX = "worker-gesichert";

/**
 * Commits on the local `branch` the server does not have (bug-050).
 *
 * They are finished work of an earlier run whose push failed or never came —
 * the worker commits each Business-Requirements draft locally and pushes once
 * at the end. Resetting onto the remote would throw them away silently. So:
 *
 *  - they are replayed onto the remote state and pushed right away; the
 *    working copy stays on the branch (`onBranch`), nothing is reset;
 *  - when the push fails again, they stay on the branch all the same and go
 *    out with this run's push — still nothing thrown away;
 *  - when they do not fit onto the remote state any more (a real conflict),
 *    they are parked on a branch of their own, pushed there, and the working
 *    copy is reset as before. Gone they are never.
 *
 * No commits ahead (or no answer from git) costs one `rev-list` and nothing
 * else.
 */
async function rescueUnpushed(
  git: typeof run,
  dir: string,
  branch: string,
  token: string,
  now: () => Date,
): Promise<{ onBranch: boolean; notes: Rescued[] }> {
  const ahead = await git(
    "git",
    ["rev-list", "--count", `origin/${branch}..refs/heads/${branch}`],
    { cwd: dir },
  );
  const n = ahead.ok ? Number(ahead.stdout.trim()) : 0;
  if (!Number.isFinite(n) || n <= 0) return { onBranch: false, notes: [] };
  const what = `${n} ungepushte(r) Commit(s) eines früheren Laufs`;

  const co = await git("git", ["checkout", branch], { cwd: dir });
  if (co.ok) {
    const rebase = await git("git", ["rebase", `origin/${branch}`], { cwd: dir });
    if (rebase.ok) {
      const pushed = await pushWithRebaseRetry(git, dir, branch, token);
      return {
        onBranch: true,
        notes: [
          pushed.ok
            ? { message: `${what} auf ${branch} nachgeschoben`, onServer: true }
            : {
                message: `${what} behalten, Push fehlgeschlagen: ${redact(pushed.stderr, [token])} — sie gehen mit dem nächsten Push mit`,
                onServer: false,
              },
        ],
      };
    }
    await git("git", ["rebase", "--abort"], { cwd: dir });
  }

  const stamp = now().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const parked = `${RESCUE_BRANCH_PREFIX}/${branch}-${stamp}`;
  await git("git", ["branch", "-f", parked, `refs/heads/${branch}`], { cwd: dir });
  const pushed = await git("git", ["push", "origin", parked], {
    cwd: dir,
    env: authEnv(token),
  });
  return {
    onBranch: false,
    notes: [
      {
        message:
          `${what} passten nicht mehr auf den Stand von ${branch} — ` +
          (pushed.ok
            ? `gesichert auf dem Branch ${parked}`
            : `nur lokal gesichert im Branch ${parked}, Push fehlgeschlagen: ${redact(pushed.stderr, [token])}`),
        // Auf dem Server, aber nicht auf dem Arbeits-Branch: das braucht einen
        // Blick des Betreibers, also zählt es wie nicht angekommen.
        onServer: false,
      },
    ],
  };
}

/**
 * The branch the working copy currently has checked out, or null when git
 * cannot name one (a detached HEAD, a repo without a commit).
 */
async function currentBranch(
  git: typeof run,
  dir: string,
): Promise<string | null> {
  const res = await git("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: dir,
  });
  const name = res.stdout.trim();
  return res.ok && name && name !== "HEAD" ? name : null;
}

/**
 * Clone (or fetch+reset) the repo and check out the branch ITS OWN devops.md
 * says the dev environment lives on (req-020). Returns the local path and the
 * branch that was checked out, or throws — every failure on this path has to be
 * loud, because a repo the worker cannot prepare is a repo whose work never
 * happens.
 *
 * Three cases, in the order the requirement states them:
 *
 *  - the devops.md names a concrete branch: that one. It is created when the
 *    remote does not have it yet — the repo asked for it by name, so this is
 *    its own decision and not a surprise branch;
 *  - the devops.md states a convention instead of a name ("aktueller
 *    `feature/*`-Branch"): the branch the working copy is already on, i.e. the
 *    one the repo itself has checked out. NOTHING is created here — a repo that
 *    deliberately has no `dev` must not grow one;
 *  - the devops.md says nothing usable: the repo's `dev` if it has one. If it
 *    has none, the worker does not start (NoWorkBranchError, bug-050) — it no
 *    longer falls back to the default branch, and it creates nothing either.
 *    Only the chat (keepLocalWork) still takes the default branch there: it is
 *    the operator's own session.
 *
 * The convention is read out of the working copy right after the fetch, i.e.
 * off the branch the clone landed on. That is the repo's own instruction file
 * and it changes about never; reading it from a second checkout would cost a
 * fetch on every step to learn the same answer.
 *
 * In the convention case a current branch the REMOTE does not have does not
 * count as one: that is a leftover of an earlier run in this work directory —
 * exactly the `dev` this requirement does away with — and the repo's default
 * branch is taken instead.
 */
/**
 * The repo's devops.md as the server has it now (bug-062): fetch has just run,
 * but the working copy still stands where the last run left it. When that run
 * never got that far — Betriebskosten failed once for want of a work branch —
 * the working copy keeps the OLD devops.md for good, and a devops.md fixed on
 * the server would never be read. So it is read from the branch's upstream;
 * only without one (or in the operator's own chat session, whose local edits
 * count) from the working copy.
 */
async function readDevops(
  git: NonNullable<PrepareDeps["runImpl"]>,
  read: NonNullable<PrepareDeps["readFileImpl"]>,
  dir: string,
  keepLocal: boolean,
): Promise<string | null> {
  if (!keepLocal) {
    const upstream = await git("git", ["show", `@{upstream}:${DEVOPS_FILE}`], { cwd: dir });
    if (upstream.ok && upstream.stdout.trim()) return upstream.stdout;
  }
  return read(dir, DEVOPS_FILE).catch(() => null);
}

export async function prepareRepoOnConvention(
  normalizedUrl: string,
  token: string,
  deps: PrepareDeps = {},
): Promise<PreparedRepo> {
  const git = deps.runImpl ?? run;
  const wait = deps.sleepImpl ?? sleep;
  const read = deps.readFileImpl ?? readRepoFile;
  const { dir, auth, discarded } = await syncRepo(
    normalizedUrl,
    token,
    git,
    wait,
    deps.root ?? WORK_ROOT,
    deps.keepLocalWork === true,
    deps.keepLocalWork === true,
  );

  const stated = devBranchFrom(await readDevops(git, read, dir, deps.keepLocalWork === true));
  // Untracked leftovers of an earlier run must not be swept into this step's
  // commit, whichever way the branch was found (bug-002).
  const keep = deps.keepLocalWork === true;
  const clean = async () => {
    if (!keep) await git("git", ["clean", "-fd"], { cwd: dir });
  };

  if (stated?.kind === "named") {
    const branch = stated.branch;
    let rescued: Rescued[] = [];
    if (await remoteHasBranch(git, dir, auth, branch, wait)) {
      rescued = await checkoutTracking(git, dir, branch, token, keep, deps.now);
    } else {
      // The repo names a branch the remote does not have yet: create it where
      // the clone stands, exactly as the worker always did for `dev`. A local
      // branch of that name from an earlier run is switched to, not re-created
      // — `checkout -B` would reset it and drop the commits that never made it
      // to the server (bug-050).
      const local = await git(
        "git",
        ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`],
        { cwd: dir },
      );
      const created = await git(
        "git",
        local.ok && local.stdout.trim()
          ? ["checkout", branch]
          : ["checkout", "-B", branch],
        { cwd: dir },
      );
      if (!created.ok) {
        throw new Error(
          `checkout ${branch} failed: ${redact(created.stderr, [token])}`,
        );
      }
    }
    await clean();
    return { dir, branch, discarded, rescued };
  }

  let branch: string;
  if (stated?.kind === "current") {
    // The branch the repo itself has checked out — but only when the remote
    // really has it. A purely local one is a leftover of an earlier run here,
    // not this repo's branch.
    const here = await currentBranch(git, dir);
    branch =
      here && (await remoteHasBranch(git, dir, auth, here, wait))
        ? here
        : await defaultBranch(dir, token, deps);
  } else if (await remoteHasBranch(git, dir, auth, DEV_BRANCH, wait)) {
    // The repo says nothing: req-013's answer, and no branch is ever created.
    branch = DEV_BRANCH;
  } else if (keep) {
    // The chat is the operator's own session: it may sit on the default
    // branch, the operator decides there what gets committed (bug-040).
    branch = await defaultBranch(dir, token, deps);
  } else {
    // No `dev`, and the repo names no other branch. The worker does NOT fall
    // back to the default branch (bug-050): it committed there, the push did
    // not go through, and the next run reset the drafts away. It does not
    // create `dev` either — a repo that never asked for one must not grow one
    // (req-013). The step does not start, and the Verlauf says what is missing.
    const fallback = await defaultBranch(dir, token, deps).catch(() => null);
    throw new NoWorkBranchError(fallback);
  }

  const rescued = await checkoutTracking(git, dir, branch, token, keep, deps.now);
  await clean();
  return { dir, branch, discarded, rescued };
}

/**
 * Clone (or fetch+reset) the repo and check out `dev` (creating it from the
 * default branch if it does not exist). Returns the local path or throws.
 *
 * Since req-020 this is appbaua's OWN checkout only — the source the rollout
 * reads the standard from. Target repos go through prepareRepoOnConvention.
 */
export async function prepareRepo(
  normalizedUrl: string,
  token: string,
  deps: WorkspaceDeps = {},
): Promise<string> {
  const git = deps.runImpl ?? run;
  const wait = deps.sleepImpl ?? sleep;
  const { dir, auth } = await syncRepo(normalizedUrl, token, git, wait);

  // Check out dev: track origin/dev if present, else create from current HEAD.
  if (await remoteHasBranch(git, dir, auth, DEV_BRANCH, wait)) {
    await git("git", ["checkout", "-B", DEV_BRANCH, `origin/${DEV_BRANCH}`], {
      cwd: dir,
    });
    await git("git", ["reset", "--hard", `origin/${DEV_BRANCH}`], { cwd: dir });
  } else {
    await git("git", ["checkout", "-B", DEV_BRANCH], { cwd: dir });
  }
  // reset --hard restores tracked files but leaves untracked leftovers of an
  // earlier run lying around, where the next `git add -A` would sweep them into
  // an unrelated commit (bug-002). Start every step from a clean working copy.
  await git("git", ["clean", "-fd"], { cwd: dir });
  return dir;
}

/**
 * The remote's default branch, read from what its HEAD points at — `main`,
 * `master`, or whatever the repo actually uses. Throws when it cannot be read:
 * falling back to a guessed name would create exactly the surprise branch
 * req-013 does away with.
 *
 * This is the call the reported outage died on, so it too gets one more attempt
 * when the network was what failed (bug-020).
 */
export async function defaultBranch(
  dir: string,
  token: string,
  deps: WorkspaceDeps = {},
): Promise<string> {
  const git = deps.runImpl ?? run;
  const wait = deps.sleepImpl ?? sleep;
  const res = await runRemote(
    git,
    ["ls-remote", "--symref", "origin", "HEAD"],
    { cwd: dir, env: authEnv(token), timeoutMs: REMOTE_PROBE_TIMEOUT_MS },
    wait,
  );
  // "ref: refs/heads/master\tHEAD" — the first symref line is the one for HEAD.
  const ref = res.stdout.match(/^ref:\s+refs\/heads\/(\S+)/m);
  if (!res.ok || !ref) {
    throw new Error(
      `default branch unknown: ${redact(res.stderr || res.stdout, [token])}`,
    );
  }
  return ref[1];
}

/**
 * Clone (or fetch+reset) the repo and check out the branch the appbaua rollout
 * writes to (req-013): the repo's own `dev` when it has one, otherwise its
 * default branch. Unlike prepareRepo this NEVER creates a branch — a repo that
 * only has `main` must not end up with a `dev` its owner never asked for.
 * Returns the local path and the branch that was checked out, or throws.
 */
export async function prepareRepoOnDevOrDefault(
  normalizedUrl: string,
  token: string,
  deps: WorkspaceDeps & { root?: string } = {},
): Promise<PreparedRepo> {
  const git = deps.runImpl ?? run;
  const wait = deps.sleepImpl ?? sleep;
  const { dir, auth, discarded } = await syncRepo(
    normalizedUrl,
    token,
    git,
    wait,
    deps.root ?? WORK_ROOT,
  );

  const branch = (await remoteHasBranch(git, dir, auth, DEV_BRANCH, wait))
    ? DEV_BRANCH
    : await defaultBranch(dir, token, deps);

  // Either way the branch already exists on the remote, so both cases are
  // checked out the same way: track it and reset to it.
  await git("git", ["checkout", "-B", branch, `origin/${branch}`], { cwd: dir });
  await git("git", ["reset", "--hard", `origin/${branch}`], { cwd: dir });
  // Same reason as in prepareRepo: untracked leftovers of an earlier run must
  // not be swept into this commit (bug-002).
  await git("git", ["clean", "-fd"], { cwd: dir });
  return { dir, branch, discarded };
}

/**
 * Throw away everything uncommitted in the working copy — tracked changes and
 * untracked leftovers alike (bug-002). Used after a failed step, so a
 * half-finished attempt cannot end up in the commit that parks its .md under
 * failed/. Ignored files (node_modules, .env, …) survive: `git clean` without
 * `-x` leaves them alone.
 */
export async function discardChanges(dir: string): Promise<void> {
  await run("git", ["reset", "--hard"], { cwd: dir });
  await run("git", ["clean", "-fd"], { cwd: dir });
}

/**
 * Wie viele Commits liegen lokal, die das Remote noch nicht hat?
 *
 * Das sind seit req-036 die fertigen Etappen eines Laufs, der abgebrochen ist,
 * bevor er pushen konnte. Sie zu erkennen ist die Voraussetzung dafür, sie zu
 * retten — sonst wären sie zwar nicht verworfen (`reset --hard` setzt auf HEAD
 * zurück und lässt Commits stehen), aber sie lägen nur im Arbeitsverzeichnis
 * des Containers und wären beim nächsten Neuaufsetzen weg.
 *
 * 0 bei jedem Zweifel: Kennt git den Remote-Zweig nicht, ist die Frage nicht
 * beantwortbar, und "es gibt nichts zu retten" ist die harmlosere Annahme als
 * ein Push ins Ungewisse.
 */
export async function unpushedCommitCount(
  dir: string,
  branch: string,
  deps: WorkspaceDeps = {},
): Promise<number> {
  const git = deps.runImpl ?? run;
  let res = await git(
    "git",
    ["rev-list", "--count", `origin/${branch}..HEAD`],
    { cwd: dir },
  );
  if (!res.ok) {
    // The server does not have the branch yet — the worker just created it
    // because the repo's devops.md names it (req-020). Then every commit the
    // server has on no branch at all is unpushed. Answering 0 here is what
    // left such a run with "nichts gepusht" (bug-050).
    res = await git(
      "git",
      ["rev-list", "--count", "HEAD", "--not", "--remotes=origin"],
      { cwd: dir },
    );
  }
  if (!res.ok) return 0;
  const n = Number(res.stdout.trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Die fertigen Etappen eines abgebrochenen Laufs pushen (req-036).
 *
 * Anders als `commitAndPush` committet das hier NICHTS: Was noch nicht
 * committet ist, ist eine halbfertige Etappe, und die gehört verworfen, nicht
 * gesichert. Gepusht wird nur, was Claude selbst als fertig committet hat.
 *
 * Schlägt der Push fehl, ist das kein Grund, den Lauf anders zu bewerten — die
 * Arbeit liegt dann weiterhin lokal und wird beim nächsten erfolgreichen Lauf
 * mitgepusht. Deshalb gibt diese Funktion nur Auskunft und wirft nie.
 */
export async function pushStages(
  dir: string,
  branch: string,
  token: string,
  deps: WorkspaceDeps = {},
): Promise<{ pushed: number; detail: string }> {
  const git = deps.runImpl ?? run;
  const count = await unpushedCommitCount(dir, branch, deps);
  if (count === 0) return { pushed: 0, detail: "" };

  // Mit Rebase-Retry, genau wie commitAndPush (bug-017). Ohne ihn kostete ein
  // inzwischen weitergezogener Branch am 11.09. sieben fertige Etappen an
  // req-062: gerettet, aber nicht gepusht — und beim naechsten Deploy war das
  // Arbeitsverzeichnis samt reflog weg.
  const res = await pushWithRebaseRetry(git, dir, branch, token);
  if (!res.ok) {
    return {
      pushed: 0,
      detail: `${count} Etappe(n) liegen lokal, Push fehlgeschlagen: ${redact(res.stderr, [token])}`,
    };
  }
  // bug-053: "gesichert" erst, wenn der Server alles hat.
  const missing = await missingOnServer(git, dir, branch, token);
  if (missing.length > 0) {
    return { pushed: 0, detail: `${count} Etappe(n): ${missingDetail(missing)}` };
  }
  return {
    pushed: count,
    detail: res.rebased
      ? `${count} Etappe(n) gesichert (${REBASED_DETAIL})`
      : `${count} Etappe(n) gesichert`,
  };
}

export type PushOptions = WorkspaceDeps & {
  /**
   * Which branch to push to. Defaults to `dev`, the branch the worker commits
   * on; the appbaua rollout passes the branch it checked out (req-013).
   */
  branch?: string;
  /**
   * req-074: Dieser Push soll KEINEN Deploy auslösen. Die Commit-Nachricht
   * bekommt `[skip ci]`, und weil GitHub nur den obersten Commit eines Pushs
   * liest, entsteht notfalls ein leerer Commit, der es trägt — sonst stünde
   * oben ein Etappen-Commit von Claude, und der löste den Deploy doch aus.
   */
  skipCi?: boolean;
  /**
   * req-074: Auch ohne Änderung einen (leeren) Commit machen und pushen —
   * der Push selbst ist dann der Auslöser des Deploys.
   */
  allowEmpty?: boolean;
};

/** req-074: Was GitHub Actions in der obersten Commit-Nachricht liest, um nicht zu starten. */
export const SKIP_CI_TOKEN = "[skip ci]";

/**
 * bug-056: Verwaltungsdateien des Workers — Requirements, Bugs, Listen,
 * Berichte. Nur ein Push, der AUSSCHLIESSLICH solche Dateien trägt, darf
 * `[skip ci]` bekommen.
 */
export const ADMIN_DIR = "delivery/";

/** bug-056: Ist diese Datei eine Verwaltungsdatei (und kein Code)? */
export function isAdminPath(file: string): boolean {
  return file.startsWith(ADMIN_DIR);
}

/** bug-056: Was der Verlauf sagt, wenn ein Push ohne Deploy gewollt war, aber Code mitnimmt. */
export const DEPLOY_WITH_CODE_DETAIL = "mit Deploy, weil Code dabei ist";

/**
 * bug-056: Trägt der anstehende Push (ungepushte Commits + Index) nur
 * Verwaltungsdateien? GitHub liest `[skip ci]` im obersten Commit für den
 * GANZEN Push — steht es über Code, läuft für diesen Code kein Deploy
 * (ischenka req-017, 13.12.). Lässt es sich nicht feststellen, gilt der Push
 * als Code: lieber ein Deploy zu viel als Code, der nie in dev ankommt.
 */
async function onlyAdminFiles(git: typeof run, dir: string, branch: string): Promise<boolean> {
  const diff = await git("git", ["diff", "--cached", "--name-only", `origin/${branch}`], {
    cwd: dir,
  });
  // Auch ein Branch, den der Server noch nicht kennt (bug-050), landet hier.
  if (!diff.ok) return false;
  return diff.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .every(isAdminPath);
}

/**
 * Pushen, und bei einem Stand, der inzwischen veraltet ist, GENAU EINMAL
 * erneut — nach fetch und rebase.
 *
 * Gemeinsam genutzt von commitAndPush und pushStages. Anfangs hatte nur
 * commitAndPush diesen Retry (bug-017); pushStages kam mit req-036 dazu und
 * bekam ihn nicht. Am 11.09. kostete das sieben fertige Etappen an
 * req-062 (Wegfara): Die Zeitgrenze riss, die Etappen waren committet, aber
 * der Push scheiterte an einem inzwischen weitergezogenen dev — und beim
 * naechsten Deploy war das Arbeitsverzeichnis weg.
 *
 * Deshalb liegt die Logik jetzt an EINER Stelle. Zwei Aufrufer, ein Verhalten.
 */
async function pushWithRebaseRetry(
  git: typeof run,
  dir: string,
  branch: string,
  token: string,
): Promise<{ ok: boolean; rebased: boolean; stderr: string }> {
  const auth = authEnv(token);
  const first = await git("git", ["push", "origin", branch], { cwd: dir, env: auth });
  if (first.ok) return { ok: true, rebased: false, stderr: "" };

  // Alles ausser "das Remote ist weitergezogen" ist nicht unsere Sache: ein
  // fehlender Scope oder ein geschuetzter Branch scheitert beim zweiten Mal
  // genauso.
  if (!isStaleBranchPush(first.stderr)) {
    return { ok: false, rebased: false, stderr: first.stderr };
  }

  const fetched = await git("git", ["fetch", "origin", branch], { cwd: dir, env: auth });
  if (!fetched.ok) return { ok: false, rebased: false, stderr: first.stderr };

  const rebase = await git("git", ["rebase", `origin/${branch}`], { cwd: dir });
  if (!rebase.ok) {
    // Beide Seiten haben dieselben Zeilen geaendert. Die Arbeitskopie nicht
    // mitten im Rebase stehen lassen, und die URSPRUENGLICHE Ablehnung melden
    // — das ist, was passiert ist.
    await git("git", ["rebase", "--abort"], { cwd: dir });
    return { ok: false, rebased: false, stderr: first.stderr };
  }

  const retry = await git("git", ["push", "origin", branch], { cwd: dir, env: auth });
  return { ok: retry.ok, rebased: retry.ok, stderr: retry.stderr };
}

/**
 * Was this push refused because the remote moved on, rather than for a real
 * reason (no permission, protected branch, missing scope)? Only the first case
 * is worth retrying — git says so in the words below (bug-017).
 */
export function isStaleBranchPush(stderr: string): boolean {
  return /\bfetch first\b|\bnon-fast-forward\b|tip of your current branch is behind/i.test(
    stderr,
  );
}

/** What the Verlauf says when the retry succeeded, appended to the push detail. */
export const REBASED_DETAIL = "nach Rebase auf den neuen Remote-Stand";

/**
 * Stage everything, commit, push to origin/<branch> (`dev` unless told
 * otherwise). Returns false if nothing to commit. The token is needed for the
 * push itself: the remote URL no longer carries it, so the credential has to
 * come along per call (bug-003).
 *
 * A step takes minutes to an hour, and the worker starts it by resetting hard
 * onto the remote. Anything pushed to that branch in the meantime — by the
 * operator, or by a run in another repo that touches the same one — makes the
 * push land on a stale base and git refuses it with "fetch first". Losing a
 * finished step to that is pure waste, so the push is retried ONCE on top of
 * the fresh remote state (bug-017).
 *
 * Rebase, not merge: the worker's commit is the only local one, so replaying it
 * onto the new tip keeps the history linear and produces no merge commit nobody
 * asked for. A rebase that hits a conflict is aborted and reported — two
 * authors changed the same lines, and picking a winner is not the worker's call.
 */
export async function commitAndPush(
  dir: string,
  message: string,
  token: string,
  opts: PushOptions = {},
): Promise<{ pushed: boolean; detail: string; skippedCi?: boolean }> {
  const git = opts.runImpl ?? run;
  const branch = opts.branch ?? DEV_BRANCH;
  const auth = authEnv(token);
  await git("git", ["add", "-A"], { cwd: dir });
  const status = await git("git", ["status", "--porcelain"], { cwd: dir });
  // bug-056: `[skip ci]` nur, wenn der Push keinen Code mitnimmt.
  const skipCi = Boolean(opts.skipCi) && (await onlyAdminFiles(git, dir, branch));
  const ciDropped = Boolean(opts.skipCi) && !skipCi;
  let empty = false;
  let commitNeeded = true;
  if (!status.stdout.trim()) {
    // req-074: Ohne Änderung gibt es nur dann einen Commit, wenn er gebraucht
    // wird — als Auslöser (allowEmpty), oder damit oben auf noch ungepushten
    // Etappen `[skip ci]` steht. bug-056: Tragen diese Etappen Code, kommt
    // kein `[skip ci]` darüber — sie gehen so hinaus, wie sie sind.
    const unpushed = opts.skipCi ? await unpushedCommitCount(dir, branch, { runImpl: git }) : 0;
    if (!opts.allowEmpty && unpushed === 0) return { pushed: false, detail: NO_CHANGES_DETAIL };
    if (opts.allowEmpty || skipCi) empty = true;
    else commitNeeded = false;
  }
  if (commitNeeded) {
    const fullMessage = skipCi ? `${message} ${SKIP_CI_TOKEN}` : message;
    const commit = await git(
      "git",
      empty ? ["commit", "--allow-empty", "-m", fullMessage] : ["commit", "-m", fullMessage],
      { cwd: dir },
    );
    if (!commit.ok) {
      return { pushed: false, detail: `commit failed: ${redact(commit.stderr, [token])}` };
    }
  }

  // bug-053: wie viele Commits dieser Push hinausträgt — steht im Verlauf,
  // damit ein fehlender beim Lesen auffällt.
  const count = await unpushedCommitCount(dir, branch, { runImpl: git });
  const res = await pushWithRebaseRetry(git, dir, branch, token);
  if (!res.ok) {
    return { pushed: false, detail: `push failed: ${redact(res.stderr, [token])}` };
  }
  // bug-053: Ein gelungener `git push` heißt nicht, dass alle Commits des
  // Laufs angekommen sind — am 06.12. fehlte der Code-Commit für bug-052, und
  // der Verlauf meldete trotzdem "auf dev gepusht". Die Prüfung hängt am
  // Branch, nicht an einzelnen Dateien.
  const missing = await missingOnServer(git, dir, branch, token);
  if (missing.length > 0) {
    return { pushed: false, detail: `push unvollständig: ${missingDetail(missing)}` };
  }
  const extras = [
    ...(count > 0 ? [commitCountText(count)] : []),
    ...(res.rebased ? [REBASED_DETAIL] : []),
    ...(ciDropped ? [DEPLOY_WITH_CODE_DETAIL] : []),
  ];
  return {
    pushed: true,
    detail: extras.length
      ? `auf ${branch} gepusht (${extras.join(", ")})`
      : `auf ${branch} gepusht`,
    ...(opts.skipCi ? { skippedCi: skipCi } : {}),
  };
}

/** "1 Commit" / "3 Commits" — die Zahl im Verlauf eines Pushs (bug-053). */
export function commitCountText(n: number): string {
  return n === 1 ? "1 Commit" : `${n} Commits`;
}

/** Ein fehlender Commit, wie ihn der Verlauf nennt: Kurz-SHA und Betreff. */
export type MissingCommit = { sha: string; subject: string };

/** Wie der Verlauf die Commits nennt, die nach dem Push nicht auf dem Server sind (bug-053). */
export const MISSING_ON_SERVER_MESSAGE = "nicht auf dem Server";

function missingDetail(missing: MissingCommit[]): string {
  const shown = missing.slice(0, 5).map((m) => `${m.sha} ${m.subject}`.trim());
  const more = missing.length > shown.length ? ` und ${missing.length - shown.length} weitere` : "";
  return `${commitCountText(missing.length)} ${MISSING_ON_SERVER_MESSAGE}: ${shown.join("; ")}${more}`;
}

/**
 * Welche lokalen Commits hat der Server nach dem Push NICHT (bug-053)?
 *
 * Geprüft werden HEAD und der lokale Arbeits-Branch gegen den Stand, den der
 * Server für `branch` meldet (`ls-remote`). Antwortet der Server nicht oder
 * kennt git dessen Stand nicht, wird gegen `origin/<branch>` geprüft — den
 * der Push eben selbst gesetzt hat. Kann git gar nichts sagen, gilt: nichts
 * fehlt — das ist dieselbe Zweifelsregel wie bei `unpushedCommitCount`.
 * Wirft nie.
 */
export async function missingOnServer(
  git: typeof run,
  dir: string,
  branch: string,
  token: string,
): Promise<MissingCommit[]> {
  try {
    const bases: string[] = [];
    const remote = await git(
      "git",
      ["ls-remote", "origin", `refs/heads/${branch}`],
      { cwd: dir, env: authEnv(token) },
    );
    const serverSha = remote.ok ? remote.stdout.trim().split(/\s+/)[0] : "";
    if (serverSha && /^[0-9a-f]{7,64}$/i.test(serverSha)) bases.push(serverSha);
    bases.push(`refs/remotes/origin/${branch}`);
    for (const base of bases) {
      const log = await git(
        "git",
        ["log", "--format=%h %s", "HEAD", `refs/heads/${branch}`, "--not", base],
        { cwd: dir },
      );
      if (!log.ok) continue;
      return log.stdout
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const i = l.indexOf(" ");
          return i < 0 ? { sha: l, subject: "" } : { sha: l.slice(0, i), subject: l.slice(i + 1) };
        });
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Stage everything and commit it, WITHOUT pushing (req-060). A run that writes
 * several drafts commits each one as soon as it stands, so a run that breaks
 * off later keeps what it finished: `pushStages` sends those commits out, at
 * the end of the run or on the way out of an aborted one. Never throws.
 */
export async function commitLocal(
  dir: string,
  message: string,
  deps: WorkspaceDeps = {},
): Promise<{ committed: boolean; detail: string }> {
  const git = deps.runImpl ?? run;
  await git("git", ["add", "-A"], { cwd: dir });
  const status = await git("git", ["status", "--porcelain"], { cwd: dir });
  if (!status.stdout.trim()) return { committed: false, detail: NO_CHANGES_DETAIL };
  const commit = await git("git", ["commit", "-m", message], { cwd: dir });
  if (!commit.ok) return { committed: false, detail: `commit failed: ${commit.stderr}` };
  return { committed: true, detail: "committet" };
}

/**
 * req-074: Die Dateien, die sich seit `base` geändert haben — committet,
 * nur in der Arbeitskopie oder neu und noch unverfolgt. Daraus leitet der
 * Worker die betroffenen Tests ab. Leer, wenn git nichts sagen kann; wirft nie.
 */
export async function changedFiles(
  dir: string,
  base: string | null,
  deps: WorkspaceDeps = {},
): Promise<string[]> {
  const git = deps.runImpl ?? run;
  const out = new Set<string>();
  if (base) {
    const diff = await git("git", ["diff", "--name-only", base], { cwd: dir });
    if (!diff.ok) return [];
    for (const l of diff.stdout.split("\n")) if (l.trim()) out.add(l.trim());
  }
  const untracked = await git("git", ["ls-files", "--others", "--exclude-standard"], { cwd: dir });
  if (untracked.ok) for (const l of untracked.stdout.split("\n")) if (l.trim()) out.add(l.trim());
  return [...out].sort();
}

/**
 * Short SHA of the current HEAD, or null when it cannot be read. Used to say
 * which state of the repo a filed report describes (req-010); a missing SHA
 * must never fail the step, so this never throws.
 */
export async function headCommit(dir: string): Promise<string | null> {
  const res = await run("git", ["rev-parse", "--short", "HEAD"], { cwd: dir });
  const sha = res.stdout.trim();
  return res.ok && sha ? sha : null;
}

/**
 * req-077: Die volle Kennung, auf die git `spec` auflöst — ein Commit
 * ("HEAD") oder ein Pfad in einem Commit ("<sha>:guide/bestellen"), dann
 * die Kennung seines Inhalts. Null, wenn es das nicht gibt. Wirft nie.
 */
export async function gitRevParse(dir: string, spec: string): Promise<string | null> {
  const res = await run("git", ["rev-parse", "--verify", "--quiet", spec], { cwd: dir });
  const sha = res.stdout.trim();
  return res.ok && sha ? sha : null;
}

/**
 * req-077: HEAD auf `commit` zurücksetzen, die Dateien bleiben liegen. Hat
 * ein Lauf entgegen dem Auftrag selbst committet, ist sein Stand danach
 * wieder bloße Änderung in der Arbeitskopie — und `discardChanges` erreicht
 * ihn. Wirft nie.
 */
export async function resetSoft(dir: string, commit: string): Promise<void> {
  await run("git", ["reset", "--soft", commit], { cwd: dir });
}

/**
 * req-077: Eine Datei so, wie sie in `commit` stand — die alte Fassung einer
 * Handbuchseite. Null, wenn es sie dort nicht gibt. Wirft nie.
 */
export async function readAtCommit(
  dir: string,
  commit: string,
  rel: string,
): Promise<string | null> {
  const res = await run("git", ["show", `${commit}:${rel}`], { cwd: dir });
  return res.ok ? res.stdout : null;
}

/**
 * Write a file inside the repo working copy, creating its folder if needed
 * (req-010). The next commitAndPush picks it up like any other change.
 */
export async function writeRepoFile(
  dir: string,
  relPath: string,
  content: string,
): Promise<void> {
  const target = path.join(dir, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, "utf8");
}

/** Move a file from ready/ to done|failed/ inside the repo working copy. */
export async function moveMd(
  dir: string,
  fromRel: string,
  toRel: string,
): Promise<void> {
  const from = path.join(dir, fromRel);
  const to = path.join(dir, toRel);
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.rename(from, to);
}

export async function listReady(dir: string, readyRel: string): Promise<string[]> {
  try {
    return await fs.readdir(path.join(dir, readyRel));
  } catch {
    return [];
  }
}

/**
 * bug-044: Packages that wait in `<base>/ready/` on the repo's DEFAULT branch
 * (main) but that the working branch (`branch`, e.g. dev) knows nowhere below
 * `<base>`. The worker reads ready/ on its working branch only, so such a
 * package would never be picked up — and without this look, never be
 * mentioned either.
 *
 * Purely local: the step's own fetch has just brought every `origin/*` up to
 * date, and `origin/HEAD` (set by the clone) names the default branch. Null
 * when the working branch IS the default branch, or when anything cannot be
 * read — this is a hint for the Verlauf, never a reason for a step to fail.
 */
export async function strandedOnDefaultBranch(
  dir: string,
  branch: string,
  base: string,
  deps: WorkspaceDeps = {},
): Promise<{ branch: string; mds: string[] } | null> {
  const git = deps.runImpl ?? run;
  try {
    await fs.stat(path.join(dir, ".git"));
    const head = await git(
      "git",
      ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
      { cwd: dir },
    );
    const defaultName = head.stdout.trim().replace(/^origin\//, "");
    if (!head.ok || !defaultName || defaultName === branch) return null;

    const there = await git(
      "git",
      ["ls-tree", "--name-only", `origin/${defaultName}`, "--", `${base}/ready/`],
      { cwd: dir },
    );
    const here = await git("git", ["ls-tree", "-r", "--name-only", "HEAD", "--", base], {
      cwd: dir,
    });
    if (!there.ok || !here.ok) return null;

    const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
    const mds = strandedMds(lines(there.stdout), lines(here.stdout));
    return mds.length ? { branch: defaultName, mds } : null;
  } catch {
    return null;
  }
}

/**
 * Every folder and file below `rel`, as repo-relative paths, sorted (req-012).
 * This is what makes the appbaua rollout read its source at runtime instead of
 * carrying a hardcoded list: whatever `.claude/skills/` and `delivery/` contain
 * on the day it runs is what gets rolled out.
 *
 * A missing `rel` yields empty lists rather than an error — a source repo
 * without one of the two folders simply rolls out nothing from it. Symlinks are
 * ignored: neither branch of the walk claims them, so nothing outside the
 * working copy can be pulled in through one.
 */
export async function listTree(
  dir: string,
  rel: string,
): Promise<{ dirs: string[]; files: string[] }> {
  const dirs: string[] = [];
  const files: string[] = [];

  const walk = async (current: string): Promise<void> => {
    // Missing or unreadable folder: nothing to roll out from it.
    const entries = await fs
      .readdir(path.join(dir, current), { withFileTypes: true })
      .catch(() => null);
    if (!entries) return;
    for (const entry of entries) {
      const childRel = `${current}/${entry.name}`;
      if (entry.isDirectory()) {
        dirs.push(childRel);
        await walk(childRel);
      } else if (entry.isFile()) {
        files.push(childRel);
      }
    }
  };

  await walk(rel);
  dirs.sort();
  files.sort();
  return { dirs, files };
}

/** Does `rel` exist inside the working copy (file or folder)? */
export async function repoPathExists(dir: string, rel: string): Promise<boolean> {
  return fs
    .stat(path.join(dir, rel))
    .then(() => true)
    .catch(() => false);
}

/** Create `rel` and its parents inside the working copy. */
export async function ensureRepoDir(dir: string, rel: string): Promise<void> {
  await fs.mkdir(path.join(dir, rel), { recursive: true });
}

/** Read a file from the working copy, or null when it is not there. */
export async function readRepoFile(
  dir: string,
  rel: string,
): Promise<string | null> {
  return fs.readFile(path.join(dir, rel), "utf8").catch(() => null);
}

/**
 * Copy one file from one working copy into another, creating the target folder
 * and overwriting a file of the same name (req-012).
 */
export async function copyRepoFile(
  fromDir: string,
  fromRel: string,
  toDir: string,
  toRel: string,
): Promise<void> {
  const target = path.join(toDir, toRel);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.copyFile(path.join(fromDir, fromRel), target);
}

// ---------------------------------------------------------------------------
// Arbeit, die neben dem Arbeits-Branch gelandet ist (bug-051).
//
// Mitdenkas req-051 war fertig gebaut — 8 Commits, Suite grün — und landete
// trotzdem in failed/: Der Lauf hatte auf einem eigenen Branch `req-051-wip`
// (in einem Worktree) committet. Der Worker pusht aber nur den Arbeits-Branch;
// dev bekam den Code nie, und der Nachweis prüfte einen Stand ohne die Arbeit.
// Deshalb merkt sich der Schritt die Branch-Stände vor dem Claude-Lauf und
// holt danach alles, was neu oder weitergezogen ist, auf den Arbeits-Branch.

/** Branch-Name → Commit, für alle lokalen Branches. Branches teilen sich alle Worktrees. */
export type BranchTips = Record<string, string>;

/** Die lokalen Branches und ihre Stände, oder null, wenn git nicht antwortet. Wirft nie. */
export async function branchTips(
  dir: string,
  deps: WorkspaceDeps = {},
): Promise<BranchTips | null> {
  const git = deps.runImpl ?? run;
  const res = await git(
    "git",
    ["for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads"],
    { cwd: dir },
  ).catch(() => null);
  if (!res || !res.ok) return null;
  const tips: BranchTips = {};
  for (const line of res.stdout.split("\n")) {
    const [name, sha] = line.trim().split(/\s+/);
    if (name && sha) tips[name] = sha;
  }
  return tips;
}

export type WorkHome = {
  /** Was für den Verlauf zu sagen ist — leer, wenn der Lauf ordentlich auf dem Branch blieb. */
  notes: string[];
  /** Branches mit Arbeit des Laufs, die sich NICHT auf den Arbeits-Branch holen ließ. */
  stranded: string[];
};

/**
 * Holt die Arbeit des Laufs auf den Arbeits-Branch (bug-051).
 *
 *  - Steht die Arbeitskopie nicht mehr auf `branch`, wird Liegengebliebenes
 *    dort committet, wo es liegt, und `branch` wieder ausgecheckt.
 *  - Jeder lokale Branch, der seit `before` neu ist oder weitergezogen wurde
 *    (auch aus einem Worktree — Branches teilen sich alle Worktrees), wird auf
 *    `branch` gemergt, wenn er dort nicht schon enthalten ist. Gesicherte
 *    Branches (RESCUE_BRANCH_PREFIX) bleiben unberührt.
 *  - Lässt sich einer nicht konfliktfrei mergen, wird der Merge abgebrochen,
 *    der Branch bleibt stehen, wird nach origin gesichert und in `stranded`
 *    genannt — weg ist die Arbeit nie.
 *
 * Ohne `before` (die Stände waren nicht lesbar) wird nur der ausgecheckte
 * Branch zurückgeholt: Alte Branches eines früheren Laufs ungefragt zu mergen,
 * wäre schlimmer als nichts. Weiß git gar nichts, passiert nichts. Wirft nie.
 */
export async function bringWorkHome(
  dir: string,
  branch: string,
  before: BranchTips | null,
  token: string,
  deps: WorkspaceDeps = {},
): Promise<WorkHome> {
  const git = deps.runImpl ?? run;
  const notes: string[] = [];
  const stranded: string[] = [];
  try {
    const cur = await currentBranch(git, dir);
    let detached: string | null = null;
    if (cur === null) {
      const head = await git("git", ["rev-parse", "HEAD"], { cwd: dir });
      if (!head.ok || !head.stdout.trim()) return { notes, stranded };
      detached = head.stdout.trim();
    }
    const candidates: string[] = [];
    if (cur !== branch) {
      await git("git", ["add", "-A"], { cwd: dir });
      const status = await git("git", ["status", "--porcelain"], { cwd: dir });
      if (status.ok && status.stdout.trim()) {
        await git("git", ["commit", "-m", "worker: offener Rest des Laufs"], { cwd: dir });
      }
      if (detached) {
        const head = await git("git", ["rev-parse", "HEAD"], { cwd: dir });
        detached = head.ok && head.stdout.trim() ? head.stdout.trim() : detached;
      }
      const where = cur ?? `losgelöstem HEAD ${detached?.slice(0, 7)}`;
      const co = await git("git", ["checkout", branch], { cwd: dir });
      if (!co.ok) {
        stranded.push(cur ?? detached ?? "HEAD");
        notes.push(
          `Der Lauf hat auf ${where} gearbeitet, zurück auf ${branch} ging es nicht: ${redact(co.stderr, [token]).trim()}`,
        );
        return { notes, stranded };
      }
      notes.push(`Der Lauf hat auf ${where} gearbeitet statt auf ${branch}`);
      candidates.push(cur ?? (detached as string));
    }
    if (before) {
      const after = (await branchTips(dir, deps)) ?? {};
      for (const [name, sha] of Object.entries(after)) {
        if (name === branch || name.startsWith(`${RESCUE_BRANCH_PREFIX}/`)) continue;
        if (before[name] === sha || candidates.includes(name)) continue;
        candidates.push(name);
      }
    }
    const pending: string[] = [];
    for (const c of candidates) {
      const contained = await git("git", ["merge-base", "--is-ancestor", c, "HEAD"], {
        cwd: dir,
      });
      if (!contained.ok) pending.push(c);
    }
    if (pending.length > 0) {
      // Was auf dem Arbeits-Branch offen liegt (mindestens die Übernahme der
      // .md nach in-progress/), würde den Merge blockieren — erst committen.
      await git("git", ["add", "-A"], { cwd: dir });
      const status = await git("git", ["status", "--porcelain"], { cwd: dir });
      if (status.ok && status.stdout.trim()) {
        await git("git", ["commit", "-m", "worker: Stand vor dem Zurückholen der Arbeit"], {
          cwd: dir,
        });
      }
    }
    for (const c of pending) {
      const label = c === detached ? c.slice(0, 7) : c;
      const merged = await git("git", ["merge", "--no-edit", c], { cwd: dir });
      if (merged.ok) {
        notes.push(`Arbeit von ${label} auf ${branch} geholt`);
        continue;
      }
      await git("git", ["merge", "--abort"], { cwd: dir });
      stranded.push(label);
      if (c !== detached) {
        const pushed = await git("git", ["push", "origin", c], {
          cwd: dir,
          env: authEnv(token),
        });
        notes.push(
          `Arbeit auf ${c} passt nicht konfliktfrei auf ${branch} — ` +
            (pushed.ok
              ? `der Branch ${c} ist auf dem Server gesichert`
              : `nur lokal im Branch ${c}, Push fehlgeschlagen: ${redact(pushed.stderr, [token]).trim()}`),
        );
      } else {
        notes.push(`Arbeit auf ${label} passt nicht konfliktfrei auf ${branch}`);
      }
    }
  } catch (err) {
    notes.push(`Arbeit des Laufs nicht prüfbar: ${String(err)}`);
  }
  return { notes, stranded };
}

/**
 * Liegt der Stand, den der Nachweis prüfen soll, wirklich auf dem Server
 * (bug-051)? Die Arbeitskopie muss auf `branch` stehen, und HEAD muss in
 * `origin/<branch>` enthalten sein — sonst prüft dev einen Stand ohne die
 * Arbeit. Kann git es nicht sagen, gilt es als ausgeliefert: dann entscheidet
 * wie bisher, was dev meldet. Wirft nie.
 */
export async function workDelivered(
  dir: string,
  branch: string,
  deps: WorkspaceDeps = {},
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const git = deps.runImpl ?? run;
  try {
    const head = await git("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: dir });
    if (!head.ok) return { ok: true };
    const cur = head.stdout.trim();
    if (cur !== branch) {
      return {
        ok: false,
        reason: `die Arbeitskopie steht auf ${cur === "HEAD" ? "losgelöstem HEAD" : cur}, gepusht wird ${branch}`,
      };
    }
    const contained = await git(
      "git",
      ["merge-base", "--is-ancestor", "HEAD", `origin/${branch}`],
      { cwd: dir },
    );
    // 1 heißt "nicht enthalten"; alles andere (128: Ref unbekannt) ist Zweifel.
    if (!contained.ok && contained.code === 1) {
      return { ok: false, reason: `der fertige Stand liegt nicht auf origin/${branch}` };
    }
    return { ok: true };
  } catch {
    return { ok: true };
  }
}
