import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  authEnv,
  basicAuthHeader,
  NETWORK_RETRY_DELAY_MS,
  REBASED_DETAIL,
  REMOTE_PROBE_TIMEOUT_MS,
  commitAndPush,
  commitLocal,
  isStaleBranchPush,
  isTransientNetworkError,
  prepareRepo,
  pushStages,
  unpushedCommitCount,
  prepareRepoOnConvention,
  prepareRepoOnDevOrDefault,
  NoWorkBranchError,
  RESCUE_BRANCH_PREFIX,
  remoteUrl,
  repoDir,
  type RunOptions,
  type RunResult,
  locateMd,
  run,
} from "./workspace";

// bug-003: the worker used to bake the PAT into the remote URL, which put it in
// clear text into `.git/config` and into every git error message that quotes
// the URL back — and from there into the run log and the UI. The git helpers
// now authenticate through a header and scrub what they report.

const PAT = "ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const FRESH = "github.com/appbaua-test/frisch";
const EXISTING = "github.com/appbaua-test/vorhanden";

type GitCall = { args: string[]; opts: RunOptions };

/**
 * Stands in for `run`: records every git invocation and answers it. `answer`
 * may override the result for a given subcommand; everything else succeeds
 * silently with empty output.
 */
function fakeGit(
  answer: (args: string[]) => Partial<RunResult> | undefined = () => undefined,
) {
  const calls: GitCall[] = [];
  const runImpl = async (
    _cmd: string,
    args: string[],
    opts: RunOptions = {},
  ): Promise<RunResult> => {
    calls.push({ args, opts });
    return { ok: true, code: 0, stdout: "", stderr: "", ...(answer(args) ?? {}) };
  };
  return { runImpl, calls };
}

const sub = (calls: GitCall[], name: string) =>
  calls.find((c) => c.args[0] === name);

/** git stderr as it looks when the credential travelled in the URL. */
const stderrWithToken = (verb: string) =>
  `remote: Invalid username or password.\nfatal: ${verb} failed for ` +
  `'https://x-access-token:${PAT}@github.com/appbaua-test/frisch.git/'`;

/** Answers `git status` as a working copy with something to commit. */
const dirtyStatus = (args: string[]) =>
  args[0] === "status"
    ? { stdout: " M delivery/bugs/ready/bug-003.md\n" }
    : undefined;

beforeEach(async () => {
  // FRESH must not exist (clone path), EXISTING must (fetch path).
  await fs.rm(repoDir(FRESH), { recursive: true, force: true });
  await fs.mkdir(path.join(repoDir(EXISTING), ".git"), { recursive: true });
});

afterEach(async () => {
  await fs.rm(repoDir(EXISTING), { recursive: true, force: true });
});

describe("git-Auth ohne Token in der URL (bug-003)", () => {
  it("AC: no git argument carries the token, so .git/config cannot pick it up", async () => {
    const { runImpl, calls } = fakeGit(dirtyStatus);
    await prepareRepo(FRESH, PAT, { runImpl });
    await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });

    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      for (const arg of call.args) expect(arg).not.toContain(PAT);
    }
  });

  it("clones from the plain https URL", async () => {
    const { runImpl, calls } = fakeGit();
    await prepareRepo(FRESH, PAT, { runImpl });
    expect(sub(calls, "clone")?.args).toEqual([
      "clone",
      "https://github.com/appbaua-test/frisch.git",
      repoDir(FRESH),
    ]);
  });

  it("AC: an existing checkout gets its remote rewritten, healing an old one", async () => {
    // A working copy an earlier worker left behind still has the token in its
    // .git/config; set-url is what replaces that line.
    const { runImpl, calls } = fakeGit();
    await prepareRepo(EXISTING, PAT, { runImpl });
    expect(sub(calls, "remote")?.args).toEqual([
      "remote",
      "set-url",
      "origin",
      "https://github.com/appbaua-test/vorhanden.git",
    ]);
  });

  it("hands the credential to the remote calls as a header instead", async () => {
    const { runImpl, calls } = fakeGit();
    await prepareRepo(FRESH, PAT, { runImpl });
    for (const name of ["clone", "ls-remote"]) {
      const env = sub(calls, name)?.opts.env;
      expect(env?.GIT_CONFIG_KEY_0).toBe("http.extraHeader");
      expect(env?.GIT_CONFIG_VALUE_0).toBe(basicAuthHeader(PAT));
    }
  });

  it("the push authenticates the same way", async () => {
    const { runImpl, calls } = fakeGit(dirtyStatus);
    const res = await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });
    expect(res.pushed).toBe(true);
    expect(sub(calls, "push")?.opts.env?.GIT_CONFIG_VALUE_0).toBe(
      basicAuthHeader(PAT),
    );
  });

  it("purely local calls need no credential at all", async () => {
    const { runImpl, calls } = fakeGit(dirtyStatus);
    await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });
    expect(sub(calls, "commit")).toBeDefined();
    expect(sub(calls, "commit")?.opts.env).toBeUndefined();
    expect(sub(calls, "add")?.opts.env).toBeUndefined();
  });

  it("basicAuthHeader sends the PAT as HTTP Basic auth", () => {
    expect(basicAuthHeader(PAT)).toBe(
      `Authorization: Basic ${Buffer.from(`x-access-token:${PAT}`).toString("base64")}`,
    );
  });

  it("remoteUrl carries no credentials", () => {
    expect(remoteUrl(FRESH)).toBe("https://github.com/appbaua-test/frisch.git");
  });

  it("git never stops to ask for a password in a headless worker", () => {
    expect(authEnv(PAT).GIT_TERMINAL_PROMPT).toBe("0");
  });
});

describe("git-Fehlermeldungen ohne Token (bug-003)", () => {
  it("AC: a failing clone is reported without the credential", async () => {
    const { runImpl } = fakeGit((args) =>
      args[0] === "clone"
        ? { ok: false, code: 128, stderr: stderrWithToken("clone") }
        : undefined,
    );
    const err = await prepareRepo(FRESH, PAT, { runImpl }).catch((e) => e);
    expect(String(err)).toContain("clone failed");
    expect(String(err)).not.toContain(PAT);
    expect(String(err)).toContain("Invalid username or password"); // still useful
  });

  it("AC: a failing fetch is reported without the credential", async () => {
    const { runImpl } = fakeGit((args) =>
      args[0] === "fetch"
        ? { ok: false, code: 128, stderr: stderrWithToken("fetch") }
        : undefined,
    );
    const err = await prepareRepo(EXISTING, PAT, { runImpl }).catch((e) => e);
    expect(String(err)).toContain("fetch failed");
    expect(String(err)).not.toContain(PAT);
  });

  it("AC: a failing push is reported without the credential", async () => {
    const { runImpl } = fakeGit(
      (args) =>
        dirtyStatus(args) ??
        (args[0] === "push"
          ? { ok: false, code: 128, stderr: stderrWithToken("push") }
          : undefined),
    );
    const res = await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });
    expect(res.pushed).toBe(false);
    expect(res.detail).toContain("push failed");
    expect(res.detail).not.toContain(PAT);
  });

  it("a failing commit is reported without the credential", async () => {
    const { runImpl } = fakeGit(
      (args) =>
        dirtyStatus(args) ??
        (args[0] === "commit"
          ? { ok: false, code: 1, stderr: `nope, token was ${PAT}` }
          : undefined),
    );
    const res = await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });
    expect(res.pushed).toBe(false);
    expect(res.detail).toContain("commit failed");
    expect(res.detail).not.toContain(PAT);
  });
});

// A step runs for minutes to an hour after resetting hard onto the remote.
// Whatever gets pushed to that branch meanwhile — the operator working in the
// same repo, another run touching it — leaves the worker's commit on a stale
// base, and git refuses it. Throwing away finished work over that is waste.
describe("Push auf veraltetem Stand: einmal rebasen statt aufgeben (bug-017)", () => {
  /** git's rejection when the remote has commits the push does not build on. */
  const STALE = [
    " ! [rejected]        main -> main (fetch first)",
    "error: failed to push some refs",
    "hint: Updates were rejected because the remote contains work that you do",
    "hint: not have locally.",
  ].join("\n");

  /** Fails the first push with `stderr`, lets a later one through. */
  function pushFailsOnce(stderr: string) {
    let pushes = 0;
    return fakeGit((args) => {
      const dirty = dirtyStatus(args);
      if (dirty) return dirty;
      if (args[0] !== "push") return undefined;
      pushes += 1;
      return pushes === 1 ? { ok: false, code: 1, stderr } : undefined;
    });
  }

  it("recognises only a stale branch, not a real refusal", () => {
    expect(isStaleBranchPush(STALE)).toBe(true);
    expect(isStaleBranchPush("non-fast-forward")).toBe(true);
    // A missing scope or a protected branch must NOT be retried — rebasing
    // changes nothing about either, and the second push would fail identically.
    expect(
      isStaleBranchPush(
        "refusing to allow a Personal Access Token to create or update workflow",
      ),
    ).toBe(false);
    expect(isStaleBranchPush("protected branch hook declined")).toBe(false);
    expect(isStaleBranchPush("Permission to repo denied")).toBe(false);
  });

  it("AC: fetches, rebases onto the new tip and pushes again", async () => {
    const { runImpl, calls } = pushFailsOnce(STALE);
    const res = await commitAndPush(repoDir(FRESH), "worker: x", PAT, {
      runImpl,
      branch: "main",
    });

    expect(res.pushed).toBe(true);
    expect(res.detail).toContain(REBASED_DETAIL);
    expect(sub(calls, "fetch")?.args).toEqual(["fetch", "origin", "main"]);
    expect(sub(calls, "rebase")?.args).toEqual(["rebase", "origin/main"]);
    expect(calls.filter((c) => c.args[0] === "push")).toHaveLength(2);
  });

  it("retries exactly once — a second rejection is reported, not retried again", async () => {
    // Guards against a loop: were the retry itself retried, a branch somebody
    // keeps pushing to would spin here instead of ending the step.
    const { runImpl, calls } = fakeGit(
      (args) =>
        dirtyStatus(args) ??
        (args[0] === "push" ? { ok: false, code: 1, stderr: STALE } : undefined),
    );
    const res = await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });

    expect(res.pushed).toBe(false);
    expect(calls.filter((c) => c.args[0] === "push")).toHaveLength(2);
  });

  it("a conflicting rebase is aborted, so no working copy is left mid-rebase", async () => {
    // Both sides changed the same lines; picking a winner is not the worker's
    // call. What matters is that the next step finds a usable checkout.
    const { runImpl, calls } = fakeGit(
      (args) =>
        dirtyStatus(args) ??
        (args[0] === "push"
          ? { ok: false, code: 1, stderr: STALE }
          : args[0] === "rebase"
            ? { ok: false, code: 1, stderr: "CONFLICT (content): delivery/x.md" }
            : undefined),
    );
    const res = await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });

    expect(res.pushed).toBe(false);
    expect(res.detail).toContain("push failed");
    expect(calls.some((c) => c.args[0] === "rebase" && c.args[1] === "--abort")).toBe(
      true,
    );
    // Only the first push happened: after a failed rebase there is nothing new
    // to push, so trying again would just repeat the same rejection.
    expect(calls.filter((c) => c.args[0] === "push")).toHaveLength(1);
  });

  it("a refusal that is not about staleness is NOT retried", async () => {
    const { runImpl, calls } = fakeGit(
      (args) =>
        dirtyStatus(args) ??
        (args[0] === "push"
          ? { ok: false, code: 1, stderr: "protected branch hook declined" }
          : undefined),
    );
    const res = await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });

    expect(res.pushed).toBe(false);
    expect(calls.filter((c) => c.args[0] === "push")).toHaveLength(1);
    expect(calls.some((c) => c.args[0] === "rebase")).toBe(false);
  });

  it("the retry carries the credential too, and never in an argument", async () => {
    const { runImpl, calls } = pushFailsOnce(STALE);
    await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });

    const pushes = calls.filter((c) => c.args[0] === "push");
    for (const p of pushes) expect(p.opts.env?.GIT_CONFIG_VALUE_0).toBeTruthy();
    for (const call of calls) {
      for (const arg of call.args) expect(arg).not.toContain(PAT);
    }
  });
});

// bug-020: an einzelner Netzwerk-Aussetzer beim Verbinden zu GitHub hat den
// ganzen Lauf für das betroffene Repo beendet — an fünf von sieben Tagen. Die
// Gegenprobe zeigte jedes Mal ein einwandfrei erreichbares Repo. Ein zweiter
// Versuch nach kurzer Pause rettet den Lauf; bei einem Zugangsfehler bleibt es
// beim sofortigen Abbruch.
describe("Netzwerk-Aussetzer beendet den Lauf nicht mehr (bug-020)", () => {
  /** Der gemeldete Aussetzer, wörtlich aus dem Verlauf. */
  const OUTAGE =
    "fatal: unable to access 'https://github.com/kruianer/livinggardenkeeper.git/': " +
    "Failed to connect to github.com:443 after 134549 ms: Could not connect to server";

  /** Ein Zugangsfehler: beim zweiten Mal scheitert er genauso. */
  const DENIED =
    "remote: Repository not found.\nfatal: repository " +
    "'https://github.com/kruianer/livinggardenkeeper.git/' not found";

  /** Die Pause wird eigens geprüft; die übrigen Tests sollen sie nicht absitzen. */
  const noWait = async () => {};

  const isSymref = (args: string[]) => args.includes("--symref");
  const isBranchProbe = (args: string[]) =>
    args[0] === "ls-remote" && !isSymref(args);
  const matching = (calls: GitCall[], pred: (args: string[]) => boolean) =>
    calls.filter((c) => pred(c.args));

  /** Ein Remote ohne `dev`, dessen HEAD auf `def` zeigt. */
  const noDevHeadAt = (def: string) => (args: string[]) => {
    if (args[0] !== "ls-remote") return undefined;
    return isSymref(args)
      ? { stdout: `ref: refs/heads/${def}\tHEAD\n1234abc\tHEAD\n` }
      : { ok: false, code: 2 };
  };

  /** Lässt den ERSTEN passenden Aufruf mit `stderr` scheitern, spätere nicht. */
  function failsOnce(
    match: (args: string[]) => boolean,
    stderr: string,
    rest: (args: string[]) => Partial<RunResult> | undefined = () => undefined,
  ) {
    let seen = 0;
    return fakeGit((args) => {
      if (!match(args)) return rest(args);
      seen += 1;
      return seen === 1 ? { ok: false, code: 128, stderr } : rest(args);
    });
  }

  it("erkennt einen Aussetzer, aber keinen Zugangsfehler", () => {
    expect(isTransientNetworkError(OUTAGE)).toBe(true);
    expect(isTransientNetworkError("Connection timed out")).toBe(true);
    expect(isTransientNetworkError("Could not resolve host: github.com")).toBe(true);
    // Was `run` selbst gekappt hat, ist dieselbe hängende Verbindung.
    expect(isTransientNetworkError("something\n[timeout]")).toBe(true);

    // Diese scheitern beim zweiten Mal genauso — Wiederholen wäre nur Wartezeit.
    expect(isTransientNetworkError(DENIED)).toBe(false);
    expect(isTransientNetworkError("Invalid username or password")).toBe(false);
    expect(isTransientNetworkError("Permission to repo denied")).toBe(false);
    expect(isTransientNetworkError("Authentication failed")).toBe(false);
  });

  it("AC: nach einem Aussetzer beim Default-Branch läuft der Schritt weiter", async () => {
    const { runImpl, calls } = failsOnce(isSymref, OUTAGE, noDevHeadAt("main"));

    const { branch } = await prepareRepoOnDevOrDefault(FRESH, PAT, {
      runImpl,
      sleepImpl: noWait,
    });

    expect(branch).toBe("main");
    expect(matching(calls, isSymref)).toHaveLength(2);
  });

  it("AC: ein Zugangsfehler wird NICHT wiederholt", async () => {
    const { runImpl, calls } = fakeGit((args) =>
      args[0] !== "ls-remote"
        ? undefined
        : isSymref(args)
          ? { ok: false, code: 128, stderr: DENIED }
          : { ok: false, code: 2 },
    );

    const err = await prepareRepoOnDevOrDefault(FRESH, PAT, {
      runImpl,
      sleepImpl: noWait,
    }).catch((e) => e);

    expect(String(err)).toContain("default branch unknown");
    expect(matching(calls, isSymref)).toHaveLength(1);
  });

  it("AC: genau ein zweiter Versuch — bleibt es dabei, gilt das Repo als nicht erreichbar", async () => {
    // Sonst zöge eine echte Störung den Stillstand nur in die Länge.
    const { runImpl, calls } = fakeGit((args) =>
      args[0] !== "ls-remote"
        ? undefined
        : isSymref(args)
          ? { ok: false, code: 128, stderr: OUTAGE }
          : { ok: false, code: 2 },
    );

    const err = await prepareRepoOnDevOrDefault(FRESH, PAT, {
      runImpl,
      sleepImpl: noWait,
    }).catch((e) => e);

    expect(String(err)).toContain("default branch unknown");
    expect(String(err)).toContain("Could not connect to server");
    expect(matching(calls, isSymref)).toHaveLength(2);
  });

  it("ein Aussetzer beim Klonen bekommt denselben zweiten Versuch", async () => {
    const { runImpl, calls } = failsOnce((a) => a[0] === "clone", OUTAGE);

    await prepareRepo(FRESH, PAT, { runImpl, sleepImpl: noWait });

    expect(matching(calls, (a) => a[0] === "clone")).toHaveLength(2);
  });

  it("ein Aussetzer beim Aktualisieren einer vorhandenen Arbeitskopie ebenso", async () => {
    const { runImpl, calls } = failsOnce((a) => a[0] === "fetch", OUTAGE);

    await prepareRepo(EXISTING, PAT, { runImpl, sleepImpl: noWait });

    expect(matching(calls, (a) => a[0] === "fetch")).toHaveLength(2);
  });

  it("ein Aussetzer bei der Branch-Abfrage schickt ihn nicht auf den falschen Branch", async () => {
    // Ohne zweiten Versuch läse sich der Aussetzer als "das Repo hat kein dev" —
    // und der Schritt landete auf dem Default-Branch, obwohl es dev gibt.
    const { runImpl, calls } = failsOnce(isBranchProbe, OUTAGE);

    const { branch } = await prepareRepoOnDevOrDefault(FRESH, PAT, {
      runImpl,
      sleepImpl: noWait,
    });

    expect(branch).toBe("dev");
    expect(matching(calls, isBranchProbe)).toHaveLength(2);
    expect(calls.some((c) => isSymref(c.args))).toBe(false);
  });

  it("wartet kurz, bevor er es noch einmal versucht", async () => {
    const waits: number[] = [];
    const { runImpl } = failsOnce((a) => a[0] === "clone", OUTAGE);

    await prepareRepo(FRESH, PAT, {
      runImpl,
      sleepImpl: async (ms) => {
        waits.push(ms);
      },
    });

    expect(waits).toEqual([NETWORK_RETRY_DELAY_MS]);
  });

  it("ohne Aussetzer wird nichts wiederholt und nicht gewartet", async () => {
    const waits: number[] = [];
    const { runImpl, calls } = fakeGit();

    await prepareRepo(FRESH, PAT, {
      runImpl,
      sleepImpl: async (ms) => {
        waits.push(ms);
      },
    });

    expect(waits).toEqual([]);
    expect(matching(calls, (a) => a[0] === "clone")).toHaveLength(1);
    expect(matching(calls, isBranchProbe)).toHaveLength(1);
  });

  it("eine hängende Ref-Abfrage wird gekappt, statt zwei Minuten zu kosten", async () => {
    // git kennt keinen eigenen Connect-Timeout — im Verlauf hing der Aufruf
    // 134549 ms. Die Ref-Abfrage überträgt kaum Daten, also darf sie eine harte
    // Obergrenze haben; clone und fetch bewegen echte Daten und behalten ihr
    // offenes Ende.
    const { runImpl, calls } = fakeGit(noDevHeadAt("main"));

    await prepareRepoOnDevOrDefault(FRESH, PAT, { runImpl, sleepImpl: noWait });

    const probes = matching(calls, (a) => a[0] === "ls-remote");
    expect(probes.length).toBeGreaterThan(0);
    for (const p of probes) expect(p.opts.timeoutMs).toBe(REMOTE_PROBE_TIMEOUT_MS);
    expect(REMOTE_PROBE_TIMEOUT_MS).toBeLessThan(134_549);
    for (const name of ["clone", "fetch"]) {
      for (const c of matching(calls, (a) => a[0] === name)) {
        expect(c.opts.timeoutMs).toBeUndefined();
      }
    }
  });

  it("der zweite Versuch ist beglaubigt und trägt den Token nicht im Argument (bug-003)", async () => {
    const { runImpl, calls } = failsOnce(isSymref, OUTAGE, noDevHeadAt("main"));

    await prepareRepoOnDevOrDefault(FRESH, PAT, { runImpl, sleepImpl: noWait });

    for (const p of matching(calls, isSymref)) {
      expect(p.opts.env?.GIT_CONFIG_VALUE_0).toBe(basicAuthHeader(PAT));
    }
    for (const call of calls) {
      for (const arg of call.args) expect(arg).not.toContain(PAT);
    }
  });

  it("auch der Konventions-Pfad übersteht einen Aussetzer (req-020)", async () => {
    const { runImpl, calls } = failsOnce(isBranchProbe, OUTAGE);

    const { branch } = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      sleepImpl: noWait,
      readFileImpl: async () =>
        [
          "## Environments",
          "",
          "| Environment | Branch | URL |",
          "|---|---|---|",
          "| dev | dev | https://dev.example.com |",
        ].join("\n"),
    });

    expect(branch).toBe("dev");
    expect(matching(calls, isBranchProbe)).toHaveLength(2);
  });
});

// The worker's own steps live on dev (delivery/devops.md): prepareRepo checks it
// out and creates it from the default branch when the repo has none yet. The
// appbaua rollout no longer uses this path — see req-013 below.
describe("dev-Branch für die Worker-Schritte (req-006)", () => {
  it("AC: fehlt dev, wird es vom aktuellen HEAD (Default-Branch) abgezweigt", async () => {
    const { runImpl, calls } = fakeGit((args) =>
      args[0] === "ls-remote" ? { ok: false, code: 2 } : undefined,
    );
    await prepareRepo(FRESH, PAT, { runImpl });

    expect(sub(calls, "checkout")?.args).toEqual(["checkout", "-B", "dev"]);
    // Nothing to reset to: the branch starts at the cloned default branch.
    expect(calls.some((c) => c.args[0] === "reset")).toBe(false);
  });

  it("ein vorhandenes dev wird getrackt statt neu erzeugt", async () => {
    const { runImpl, calls } = fakeGit();
    await prepareRepo(FRESH, PAT, { runImpl });

    expect(sub(calls, "checkout")?.args).toEqual([
      "checkout",
      "-B",
      "dev",
      "origin/dev",
    ]);
  });

  it("ohne genannten Branch geht der Push auf dev", async () => {
    const { runImpl, calls } = fakeGit(dirtyStatus);
    await commitAndPush(repoDir(FRESH), "worker: x", PAT, { runImpl });

    expect(sub(calls, "push")?.args).toEqual(["push", "origin", "dev"]);
  });
});

// req-013: die Umstellung eines Repos auf den appbaua-Standard darf im Zielrepo
// keinen neuen dev-Branch anlegen. Sie nimmt dessen dev nur, wenn es ihn schon
// gibt — sonst den Default-Branch des Zielrepos, wie immer der heißt.
describe("Ziel-Branch der Umstellung (req-013)", () => {
  /** A remote that has no `dev` and whose HEAD points at `def`. */
  const noDevHeadAt = (def: string) => (args: string[]) => {
    if (args[0] !== "ls-remote") return undefined;
    return args.includes("--symref")
      ? { stdout: `ref: refs/heads/${def}\tHEAD\n1234abc\tHEAD\n` }
      : { ok: false, code: 2 };
  };

  /** Did any git call try to check out or push `dev`? */
  const touchesDev = (calls: GitCall[]) =>
    calls.some(
      (c) =>
        (c.args[0] === "checkout" || c.args[0] === "push") &&
        c.args.includes("dev"),
    );

  it("AC: hat das Zielrepo nur main, wird auf main gearbeitet — kein dev angelegt", async () => {
    const { runImpl, calls } = fakeGit(noDevHeadAt("main"));

    const { dir, branch } = await prepareRepoOnDevOrDefault(FRESH, PAT, {
      runImpl,
    });

    expect(branch).toBe("main");
    expect(dir).toBe(repoDir(FRESH));
    expect(sub(calls, "checkout")?.args).toEqual([
      "checkout",
      "-B",
      "main",
      "origin/main",
    ]);
    expect(touchesDev(calls)).toBe(false);
  });

  it("AC: der Push eines solchen Zielrepos geht auf main, nicht auf dev", async () => {
    const { runImpl, calls } = fakeGit(dirtyStatus);

    const res = await commitAndPush(repoDir(FRESH), "appbaua: Standard", PAT, {
      runImpl,
      branch: "main",
    });

    expect(res.pushed).toBe(true);
    expect(res.detail).toBe("auf main gepusht");
    expect(sub(calls, "push")?.args).toEqual(["push", "origin", "main"]);
    expect(touchesDev(calls)).toBe(false);
  });

  it("AC: hat das Zielrepo ein dev, wird wie bisher dorthin gearbeitet", async () => {
    const { runImpl, calls } = fakeGit();

    const { branch } = await prepareRepoOnDevOrDefault(FRESH, PAT, { runImpl });

    expect(branch).toBe("dev");
    expect(sub(calls, "checkout")?.args).toEqual([
      "checkout",
      "-B",
      "dev",
      "origin/dev",
    ]);
    // Der Default-Branch interessiert dann gar nicht mehr.
    expect(calls.some((c) => c.args.includes("--symref"))).toBe(false);
  });

  it("AC: heißt der Default-Branch master, wird master genommen — kein main, kein dev", async () => {
    const { runImpl, calls } = fakeGit(noDevHeadAt("master"));

    const { branch } = await prepareRepoOnDevOrDefault(FRESH, PAT, { runImpl });

    expect(branch).toBe("master");
    expect(sub(calls, "checkout")?.args).toEqual([
      "checkout",
      "-B",
      "master",
      "origin/master",
    ]);
    expect(touchesDev(calls)).toBe(false);
    expect(calls.some((c) => c.args.includes("main"))).toBe(false);
  });

  it("ein unlesbarer Default-Branch bricht ab, statt einen Namen zu raten", async () => {
    const { runImpl, calls } = fakeGit((args) =>
      args[0] === "ls-remote" ? { ok: false, code: 2 } : undefined,
    );

    const err = await prepareRepoOnDevOrDefault(FRESH, PAT, { runImpl }).catch(
      (e) => e,
    );

    expect(String(err)).toContain("default branch unknown");
    expect(calls.some((c) => c.args[0] === "checkout")).toBe(false);
  });

  it("der Default-Branch wird beglaubigt geholt und verrät den Token nicht", async () => {
    const { runImpl, calls } = fakeGit(noDevHeadAt("main"));

    await prepareRepoOnDevOrDefault(FRESH, PAT, { runImpl });

    const symref = calls.find((c) => c.args.includes("--symref"));
    expect(symref?.args).toEqual(["ls-remote", "--symref", "origin", "HEAD"]);
    expect(symref?.opts.env?.GIT_CONFIG_VALUE_0).toBe(basicAuthHeader(PAT));
    for (const call of calls) {
      for (const arg of call.args) expect(arg).not.toContain(PAT);
    }
  });
});

// req-020: der Worker legt nicht mehr fest auf `dev` ab. Welcher Branch es ist,
// steht in der devops.md des ZIELREPOS — ein Repo, das bewusst keinen
// dev-Branch führt, wird auf seinem eigenen Branch bearbeitet statt gar nicht.
describe("Branch-Konvention des Zielrepos (req-020)", () => {
  /** A devops.md whose dev environment names `branch`. */
  const namesBranch = (branch: string) =>
    [
      "## Environments",
      "",
      "| Environment | Branch | URL |",
      "|---|---|---|",
      `| dev | ${branch} | https://dev.example.com |`,
    ].join("\n");

  /** A devops.md that states a convention instead of a branch name. */
  const CONVENTION = [
    "## Environments",
    "",
    "| Environment | Branch | URL |",
    "|---|---|---|",
    "| dev | aktueller `feature/*`-Branch | https://dev.example.com |",
    "| prod | main | https://example.com |",
  ].join("\n");

  const reading = (devops: string | null) => async () => devops;

  /** ls-remote answers: which branches the remote has, and where its HEAD points. */
  function remote(opts: { branches: string[]; head: string }) {
    return (args: string[]) => {
      if (args[0] !== "ls-remote") return undefined;
      if (args.includes("--symref")) {
        return { stdout: `ref: refs/heads/${opts.head}\tHEAD\n1234abc\tHEAD\n` };
      }
      const wanted = args[args.length - 1].replace("refs/heads/", "");
      return opts.branches.includes(wanted) ? undefined : { ok: false, code: 2 };
    };
  }

  /** What `git rev-parse --abbrev-ref HEAD` says the working copy is on. */
  const headIs = (branch: string) => (args: string[]) =>
    args[0] === "rev-parse" && args.includes("--abbrev-ref")
      ? { stdout: `${branch}\n` }
      : undefined;

  /** Did any git call try to check out or push `dev`? */
  const touchesDev = (calls: GitCall[]) =>
    calls.some(
      (c) =>
        (c.args[0] === "checkout" || c.args[0] === "push") &&
        c.args.includes("dev"),
    );

  it("AC: nennt die devops.md 'dev', wird wie bisher auf dev gearbeitet", async () => {
    const { runImpl, calls } = fakeGit(remote({ branches: ["dev"], head: "main" }));

    const { dir, branch } = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(namesBranch("dev")),
    });

    expect(branch).toBe("dev");
    expect(dir).toBe(repoDir(FRESH));
    expect(sub(calls, "checkout")?.args).toEqual([
      "checkout",
      "-B",
      "dev",
      "origin/dev",
    ]);
    expect(sub(calls, "reset")?.args).toEqual(["reset", "--hard", "origin/dev"]);
  });

  it("die Konvention wird aus der devops.md des Zielrepos gelesen", async () => {
    const read = vi.fn(async () => namesBranch("dev"));
    const { runImpl } = fakeGit(remote({ branches: ["dev"], head: "main" }));

    await prepareRepoOnConvention(FRESH, PAT, { runImpl, readFileImpl: read });

    expect(read).toHaveBeenCalledWith(repoDir(FRESH), "delivery/devops.md");
  });

  it("AC: bei einer Konvention statt eines Namens bleibt er auf dem ausgecheckten Branch", async () => {
    const { runImpl, calls } = fakeGit(
      (args) =>
        headIs("feature/garten")(args) ??
        remote({ branches: ["feature/garten", "main"], head: "main" })(args),
    );

    const { branch } = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(CONVENTION),
    });

    expect(branch).toBe("feature/garten");
    expect(sub(calls, "checkout")?.args).toEqual([
      "checkout",
      "-B",
      "feature/garten",
      "origin/feature/garten",
    ]);
    expect(touchesDev(calls)).toBe(false); // AC: KEIN dev angelegt
  });

  it("AC: ein nur lokal übrig gebliebenes dev zählt nicht als der Branch des Repos", async () => {
    // Genau der Zustand, den der alte Worker hinterlassen hat: ein lokales dev,
    // das die Gegenseite nie gesehen hat. Dann gilt der Default-Branch.
    const { runImpl, calls } = fakeGit(
      (args) =>
        headIs("dev")(args) ?? remote({ branches: ["main"], head: "main" })(args),
    );

    const { branch } = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(CONVENTION),
    });

    expect(branch).toBe("main");
    expect(touchesDev(calls)).toBe(false);
  });

  it("nennt die devops.md einen Branch, den es noch nicht gibt, wird er angelegt", async () => {
    // Das Repo hat ihn selbst benannt — das ist seine Entscheidung, keine unsere.
    const { runImpl, calls } = fakeGit(remote({ branches: ["main"], head: "main" }));

    const { branch } = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(namesBranch("develop")),
    });

    expect(branch).toBe("develop");
    expect(sub(calls, "checkout")?.args).toEqual(["checkout", "-B", "develop"]);
    expect(calls.some((c) => c.args[0] === "reset")).toBe(false); // nichts zum Zurücksetzen
  });

  it("ohne devops.md: dev, wenn es ihn gibt — sonst KEIN Ausweichen auf den Default (bug-050)", async () => {
    const withDev = fakeGit(remote({ branches: ["dev", "main"], head: "main" }));
    const onDev = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl: withDev.runImpl,
      readFileImpl: reading(null),
    });
    expect(onDev.branch).toBe("dev");

    const noDev = fakeGit(remote({ branches: ["master"], head: "master" }));
    const err = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl: noDev.runImpl,
      readFileImpl: reading(null),
    }).catch((e) => e);
    expect(err).toBeInstanceOf(NoWorkBranchError);
    expect(noDev.calls.some((c) => c.args[0] === "checkout")).toBe(false);
    expect(touchesDev(noDev.calls)).toBe(false); // kein dev angelegt
  });

  it("eine devops.md ohne Environments-Angabe zählt wie keine", async () => {
    const { runImpl } = fakeGit(remote({ branches: ["dev", "main"], head: "main" }));

    const { branch } = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading("# DevOps\n\n## Deploy Trigger\n\n- Push auf dev\n"),
    });

    expect(branch).toBe("dev");
  });

  it("AC: ein fehlgeschlagener Checkout bricht sichtbar ab, statt woanders zu committen", async () => {
    const { runImpl } = fakeGit((args) =>
      args[0] === "checkout"
        ? { ok: false, code: 1, stderr: `pathspec 'origin/dev' did not match; token ${PAT}` }
        : remote({ branches: ["dev"], head: "main" })(args),
    );

    const err = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(namesBranch("dev")),
    }).catch((e) => e);

    expect(String(err)).toContain("checkout dev failed");
    expect(String(err)).not.toContain(PAT); // bug-003 gilt weiter
  });

  it("eine unlesbare devops.md ist keine Angabe, kein Abbruch", async () => {
    const { runImpl } = fakeGit(remote({ branches: ["dev", "main"], head: "main" }));

    const { branch } = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: async () => {
        throw new Error("Platte weg");
      },
    });

    expect(branch).toBe("dev");
  });

  it("räumt die Arbeitskopie auf, wie jeder andere Checkout auch (bug-002)", async () => {
    const { runImpl, calls } = fakeGit(remote({ branches: ["dev"], head: "main" }));

    await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(namesBranch("dev")),
    });

    expect(sub(calls, "clean")?.args).toEqual(["clean", "-fd"]);
  });

  it("kein git-Argument trägt den Token (bug-003)", async () => {
    const { runImpl, calls } = fakeGit(
      (args) =>
        headIs("feature/garten")(args) ??
        remote({ branches: ["feature/garten"], head: "main" })(args),
    );

    await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(CONVENTION),
    });

    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      for (const arg of call.args) expect(arg).not.toContain(PAT);
    }
  });
});

// req-036: Bricht ein Lauf ab, bleiben die fertigen Etappen als Commits stehen
// (`reset --hard` setzt auf HEAD zurück, nicht dahinter). Sie lägen dann aber
// nur im Container — beim nächsten Neuaufsetzen wären sie weg. Also werden sie
// gepusht, bevor der Lauf endet.
describe("Etappen eines abgebrochenen Laufs retten (req-036)", () => {
  /** Antwortet `rev-list --count` mit n. */
  const withCount = (n: number, pushOk = true) =>
    fakeGit((args) => {
      if (args[0] === "rev-list") return { stdout: `${n}\n` };
      if (args[0] === "push" && !pushOk)
        return { ok: false, code: 1, stderr: "remote hung up" };
      return undefined;
    });

  it("AC: fertige Etappen werden gepusht", async () => {
    const { runImpl, calls } = withCount(3);
    const res = await pushStages(repoDir(FRESH), "main", PAT, { runImpl });

    expect(res.pushed).toBe(3);
    expect(res.detail).toContain("3 Etappe(n) gesichert");
    expect(sub(calls, "push")?.args).toEqual(["push", "origin", "main"]);
  });

  it("AC: ohne Etappen wird nicht gepusht", async () => {
    const { runImpl, calls } = withCount(0);
    const res = await pushStages(repoDir(FRESH), "main", PAT, { runImpl });

    expect(res.pushed).toBe(0);
    expect(calls.some((c) => c.args[0] === "push")).toBe(false);
  });

  it("AC: es wird NICHTS committet — halbfertige Arbeit gehoert verworfen", async () => {
    const { runImpl, calls } = withCount(2);
    await pushStages(repoDir(FRESH), "main", PAT, { runImpl });

    expect(calls.some((c) => c.args[0] === "commit")).toBe(false);
    expect(calls.some((c) => c.args[0] === "add")).toBe(false);
  });

  it("ein fehlgeschlagener Push wirft nicht, sondern berichtet", async () => {
    // Die Arbeit liegt dann weiterhin lokal und wird beim nächsten
    // erfolgreichen Lauf mitgepusht. Ein Absturz hier würde einen bereits
    // gescheiterten Lauf ein zweites Mal scheitern lassen.
    const { runImpl } = withCount(2, false);
    const res = await pushStages(repoDir(FRESH), "main", PAT, { runImpl });

    expect(res.pushed).toBe(0);
    expect(res.detail).toContain("liegen lokal");
    expect(res.detail).not.toContain(PAT);
  });

  it("kennt git den Remote-Zweig nicht, gilt: nichts zu retten", async () => {
    const { runImpl, calls } = fakeGit((args) =>
      args[0] === "rev-list"
        ? { ok: false, code: 128, stderr: "unknown revision" }
        : undefined,
    );
    const res = await pushStages(repoDir(FRESH), "main", PAT, { runImpl });

    expect(res.pushed).toBe(0);
    expect(calls.some((c) => c.args[0] === "push")).toBe(false);
  });

  it("unpushedCommitCount zaehlt gegen den Remote-Zweig", async () => {
    const { runImpl, calls } = withCount(5);
    expect(await unpushedCommitCount(repoDir(FRESH), "dev", { runImpl })).toBe(5);
    expect(sub(calls, "rev-list")?.args).toEqual([
      "rev-list",
      "--count",
      "origin/dev..HEAD",
    ]);
  });
});

// Am 11.09. kostete eine Luecke sieben fertige Etappen: Die Zeitgrenze riss
// bei req-062 (Wegfara), req-036 sicherte die Commits — aber der Push
// scheiterte, weil dev inzwischen weitergezogen war. commitAndPush haette das
// per Rebase aufgeloest (bug-017); pushStages kannte diesen Retry nicht. Die
// Arbeit lag danach nur noch lokal, und der naechste Deploy ersetzte den
// Container samt Arbeitsverzeichnis.
//
// Die Retry-Logik liegt jetzt an EINER Stelle, die beide nutzen. Diese Tests
// halten fest, dass pushStages sie wirklich hat.
describe("pushStages mit Rebase-Retry (req-062-Verlust)", () => {
  const STALE = [
    " ! [rejected]        dev -> dev (fetch first)",
    "hint: Updates were rejected because the remote contains work that you do",
    "hint: not have locally.",
  ].join("\n");

  /** rev-list meldet n Etappen; der erste Push scheitert mit `stderr`. */
  function stagesPushFailsOnce(n: number, stderr: string) {
    let pushes = 0;
    return fakeGit((args) => {
      if (args[0] === "rev-list") return { stdout: `${n}\n` };
      if (args[0] !== "push") return undefined;
      pushes += 1;
      return pushes === 1 ? { ok: false, code: 1, stderr } : undefined;
    });
  }

  it("AC: ein veralteter Stand wird per Rebase aufgeloest, die Etappen gehen raus", async () => {
    const { runImpl, calls } = stagesPushFailsOnce(7, STALE);
    const res = await pushStages(repoDir(FRESH), "dev", PAT, { runImpl });

    expect(res.pushed).toBe(7);
    expect(res.detail).toContain("7 Etappe(n) gesichert");
    expect(res.detail).toContain(REBASED_DETAIL);
    expect(sub(calls, "rebase")?.args).toEqual(["rebase", "origin/dev"]);
    expect(calls.filter((c) => c.args[0] === "push")).toHaveLength(2);
  });

  it("AC: eine Ablehnung, die nicht am Stand liegt, wird NICHT wiederholt", async () => {
    // Ein fehlender Scope scheitert beim zweiten Mal genauso — ein Rebase
    // aendert daran nichts und kostet nur Zeit.
    const { runImpl, calls } = fakeGit((args) =>
      args[0] === "rev-list"
        ? { stdout: "3\n" }
        : args[0] === "push"
          ? { ok: false, code: 1, stderr: "protected branch hook declined" }
          : undefined,
    );
    const res = await pushStages(repoDir(FRESH), "dev", PAT, { runImpl });

    expect(res.pushed).toBe(0);
    expect(calls.filter((c) => c.args[0] === "push")).toHaveLength(1);
    expect(calls.some((c) => c.args[0] === "rebase")).toBe(false);
  });

  it("ein Konflikt beim Rebase bricht ab und meldet die Etappen als liegengeblieben", async () => {
    const { runImpl, calls } = fakeGit((args) =>
      args[0] === "rev-list"
        ? { stdout: "2\n" }
        : args[0] === "push"
          ? { ok: false, code: 1, stderr: STALE }
          : args[0] === "rebase"
            ? { ok: false, code: 1, stderr: "CONFLICT (content): src/x.ts" }
            : undefined,
    );
    const res = await pushStages(repoDir(FRESH), "dev", PAT, { runImpl });

    expect(res.pushed).toBe(0);
    expect(res.detail).toContain("2 Etappe(n) liegen lokal");
    expect(calls.some((c) => c.args[0] === "rebase" && c.args[1] === "--abort")).toBe(
      true,
    );
  });

  it("der Token steht in keiner Meldung und in keinem Argument", async () => {
    const { runImpl, calls } = stagesPushFailsOnce(4, STALE);
    const res = await pushStages(repoDir(FRESH), "dev", PAT, { runImpl });

    expect(res.detail).not.toContain(PAT);
    for (const call of calls) {
      for (const arg of call.args) expect(arg).not.toContain(PAT);
    }
  });
});

describe("commitLocal (req-060)", () => {
  it("commits what is there, and pushes nothing", async () => {
    const { runImpl, calls } = fakeGit(dirtyStatus);
    const res = await commitLocal("/work/x", "worker: Entwurf", { runImpl });
    expect(res.committed).toBe(true);
    expect(sub(calls, "commit")!.args).toEqual(["commit", "-m", "worker: Entwurf"]);
    expect(sub(calls, "push")).toBeUndefined();
  });

  it("commits nothing in a clean working copy", async () => {
    const { runImpl, calls } = fakeGit();
    const res = await commitLocal("/work/x", "worker: Entwurf", { runImpl });
    expect(res).toEqual({ committed: false, detail: "keine Aenderungen" });
    expect(sub(calls, "commit")).toBeUndefined();
  });
});

// bug-050: Bei Landhus fehlte `dev`. Der Worker wich auf `main` aus, committete
// dort seine Business-Requirements-Entwürfe, der Push ging nicht durch — und
// der nächste Lauf setzte per `reset --hard origin/main` alles weg. Der Reflog
// zeigt dasselbe später auch auf `dev`: drei Entwürfe committet, dann
// "Reset to origin/dev". 11 von 21 gemeldeten Entwürfen waren verloren.
describe("Kein Ausweichen auf den Default-Branch, kein Wegsetzen ungepushter Commits (bug-050)", () => {
  /** ls-remote: welche Branches das Remote hat, wohin sein HEAD zeigt. */
  const remote = (branches: string[], head = "main") => (args: string[]) => {
    if (args[0] !== "ls-remote") return undefined;
    if (args.includes("--symref")) return { stdout: `ref: refs/heads/${head}\tHEAD\n` };
    const wanted = args[args.length - 1].replace("refs/heads/", "");
    return branches.includes(wanted) ? undefined : { ok: false, code: 2 };
  };
  const namesDev = [
    "## Environments",
    "",
    "| Environment | Branch | URL |",
    "|---|---|---|",
    "| dev | dev | keine |",
  ].join("\n");
  const reading = (md: string | null) => async () => md;
  const isAhead = (args: string[]) =>
    args[0] === "rev-list" && args.includes("origin/dev..refs/heads/dev");
  const hardReset = (calls: GitCall[]) =>
    calls.some((c) => c.args[0] === "reset" && c.args.includes("origin/dev"));
  const now = () => new Date("2026-12-05T21:15:21Z");

  it("Repro: ohne dev und ohne Angabe beginnt der Lauf NICHT auf main, und der Fehler sagt, was fehlt", async () => {
    const { runImpl, calls } = fakeGit(remote(["main"]));

    const err = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(null),
    }).catch((e) => e);

    expect(err).toBeInstanceOf(NoWorkBranchError);
    expect(String(err)).toContain("`dev`");
    expect(String(err)).toContain("Default-Branch `main`");
    expect(String(err)).toContain("delivery/devops.md");
    // weder auf main gewechselt noch zurückgesetzt noch etwas angelegt
    expect(calls.some((c) => ["checkout", "reset", "push"].includes(c.args[0]))).toBe(false);
  });

  it("der Chat (Sitzung des Betreibers) darf weiterhin auf dem Default-Branch sitzen", async () => {
    const { runImpl } = fakeGit(remote(["main"]));

    const { branch } = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(null),
      keepLocalWork: true,
    });

    expect(branch).toBe("main");
  });

  it("Repro: ungepushte Commits auf dev werden nachgeschoben statt per Reset verworfen", async () => {
    const { runImpl, calls } = fakeGit(
      (args) => (isAhead(args) ? { stdout: "3\n" } : remote(["dev", "main"])(args)),
    );

    const prepared = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(namesDev),
      now,
    });

    expect(prepared.branch).toBe("dev");
    expect(hardReset(calls)).toBe(false);
    expect(calls.some((c) => c.args.join(" ") === "checkout -B dev origin/dev")).toBe(false);
    const order = calls.map((c) => c.args.join(" "));
    expect(order).toContain("checkout dev");
    expect(order.indexOf("rebase origin/dev")).toBeGreaterThan(order.indexOf("checkout dev"));
    expect(order.indexOf("push origin dev")).toBeGreaterThan(order.indexOf("rebase origin/dev"));
    expect(prepared.rescued).toEqual([
      { message: expect.stringContaining("3 ungepushte(r) Commit(s)"), onServer: true },
    ]);
    expect(prepared.rescued![0].message).toContain("nachgeschoben");
  });

  it("scheitert der Push dabei, bleiben die Commits trotzdem auf dem Branch", async () => {
    const { runImpl, calls } = fakeGit((args) => {
      if (isAhead(args)) return { stdout: "2\n" };
      if (args[0] === "push") return { ok: false, code: 1, stderr: "protected branch" };
      return remote(["dev"])(args);
    });

    const prepared = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(namesDev),
      now,
    });

    expect(hardReset(calls)).toBe(false);
    expect(prepared.rescued).toEqual([
      { message: expect.stringContaining("behalten, Push fehlgeschlagen"), onServer: false },
    ]);
  });

  it("passen sie nicht mehr auf den Server-Stand, werden sie auf einem eigenen Branch gesichert", async () => {
    const { runImpl, calls } = fakeGit((args) => {
      if (isAhead(args)) return { stdout: "4\n" };
      if (args[0] === "rebase" && args[1] !== "--abort")
        return { ok: false, code: 1, stderr: "CONFLICT" };
      return remote(["dev"])(args);
    });

    const prepared = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(namesDev),
      now,
    });

    const parked = `${RESCUE_BRANCH_PREFIX}/dev-20261205-211521`;
    const order = calls.map((c) => c.args.join(" "));
    expect(order).toContain("rebase --abort");
    expect(order).toContain(`branch -f ${parked} refs/heads/dev`);
    expect(order).toContain(`push origin ${parked}`);
    // erst gesichert, dann zurückgesetzt
    expect(order.indexOf(`push origin ${parked}`)).toBeLessThan(
      order.indexOf("reset --hard origin/dev"),
    );
    expect(prepared.rescued).toEqual([
      { message: expect.stringContaining(`gesichert auf dem Branch ${parked}`), onServer: false },
    ]);
  });

  it("ohne ungepushte Commits bleibt alles wie bisher", async () => {
    const { runImpl, calls } = fakeGit(remote(["dev"]));

    const prepared = await prepareRepoOnConvention(FRESH, PAT, {
      runImpl,
      readFileImpl: reading(namesDev),
    });

    expect(prepared.rescued).toEqual([]);
    expect(hardReset(calls)).toBe(true);
    expect(calls.some((c) => c.args[0] === "rebase")).toBe(false);
  });

  it("ein genannter, noch nicht gepushter Branch wird nicht per -B neu angelegt, wenn er lokal schon da ist", async () => {
    const { runImpl, calls } = fakeGit((args) =>
      args[0] === "rev-parse" && args.includes("refs/heads/dev")
        ? { stdout: "abc123\n" }
        : remote(["main"])(args),
    );

    await prepareRepoOnConvention(FRESH, PAT, { runImpl, readFileImpl: reading(namesDev) });

    expect(sub(calls, "checkout")?.args).toEqual(["checkout", "dev"]);
  });

  it("Repro: auf einem Branch, den der Server noch nicht hat, zählen alle ungepushten Commits", async () => {
    // Vorher: `origin/dev..HEAD` scheitert, die Antwort war 0 — und der Lauf
    // meldete "Push fehlgeschlagen: nichts gepusht".
    const { runImpl, calls } = fakeGit((args) => {
      if (args[0] !== "rev-list") return undefined;
      if (args.includes("origin/dev..HEAD")) return { ok: false, code: 128, stderr: "unknown revision" };
      return { stdout: "5\n" };
    });

    expect(await unpushedCommitCount(repoDir(FRESH), "dev", { runImpl })).toBe(5);
    expect(calls.map((c) => c.args.join(" "))).toContain(
      "rev-list --count HEAD --not --remotes=origin",
    );
  });
});

describe("locateMd (bug-052)", () => {
  let dir: string;
  const base = "delivery/bugs";
  const MD = "bug-014.md";
  const sh = (args: string[]) => run("git", args, { cwd: dir });

  beforeEach(async () => {
    const os = await import("node:os");
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "locate-md-"));
    await sh(["init", "-q"]);
    await sh(["config", "user.email", "t@t"]);
    await sh(["config", "user.name", "t"]);
    await fs.mkdir(path.join(dir, base, "ready"), { recursive: true });
    await fs.writeFile(path.join(dir, base, "ready", MD), "# x\n");
    await sh(["add", "-A"]);
    await sh(["commit", "-q", "-m", "init"]);
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("sagt, wo das Paket im Arbeitsverzeichnis liegt und wo im Commit", async () => {
    await fs.mkdir(path.join(dir, base, "done"), { recursive: true });
    await fs.rename(path.join(dir, base, "ready", MD), path.join(dir, base, "done", MD));
    expect(await locateMd(dir, base, MD)).toEqual(["done"]);
    // Noch nicht committet: im Commit liegt es weiter in ready/.
    expect(await locateMd(dir, base, MD, "HEAD")).toEqual(["ready"]);
    await sh(["add", "-A"]);
    await sh(["commit", "-q", "-m", "done"]);
    expect(await locateMd(dir, base, MD, "HEAD")).toEqual(["done"]);
  });

  it("nennt alle Ordner, wenn das Paket doppelt liegt", async () => {
    await fs.mkdir(path.join(dir, base, "in-progress"), { recursive: true });
    await fs.writeFile(path.join(dir, base, "in-progress", MD), "# x\n");
    expect(await locateMd(dir, base, MD)).toEqual(["ready", "in-progress"]);
  });

  it("null, wenn git den Commit nicht lesen kann", async () => {
    expect(await locateMd(dir, base, MD, "gibt-es-nicht")).toBeNull();
  });
});
