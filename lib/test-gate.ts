import { constants as fsConstants, promises as fs } from "node:fs";
import path from "node:path";
import { run, type RunResult } from "./workspace";

// The test gate a file-driven requirement has to pass before it may be called
// finished (req-019). Until now the worker filed a .md under done/ as soon as
// Claude said it was done — which once put a requirement into done/ while the
// suite was red (a dependency that existed only in the worker's container), and
// that only surfaced at promotion time.
//
// So "fertig" is no longer a sentence somebody wrote, it is a fact this module
// establishes: the repo's own test command, taken from its delivery/stack.md,
// runs and comes back green. The same reason the Ideen task reads its folder
// instead of Claude's answer (req-011) and the Doku task reads its screenshot
// results instead of the prose around them (req-017).
//
// Why the install command runs first, and why the dependency folder is thrown
// away before it: the requirement counts the state of a FRESH CHECKOUT, not the
// state of a long-lived worker working copy. A package that is only installed
// locally survives `git clean -fd` (node_modules is ignored, not untracked), so
// a suite that is green here can be red for everyone else. Installing from the
// declared manifest into an empty folder is what makes that difference visible.

/**
 * The repo file that names the commands. Its `## Commands` list is a machine
 * contract of the setup-stack skill (labels and backticked commands stay put in
 * every language), which is why the test command can be read out of it.
 */
export const STACK_FILE = "delivery/stack.md";

/**
 * The folder an install command fills. Removed before the install so the suite
 * runs against what the manifest declares and not against what some earlier run
 * happened to leave behind.
 */
export const DEPENDENCY_DIR = "node_modules";

/**
 * Environment for install AND test so both see a development environment, even
 * though the worker container sets NODE_ENV=production.
 *
 * Install needs it because the test runner lives in devDependencies and a
 * production install would leave it out (bug-010). The test run needs it for a
 * second, independent reason (bug-015): libraries ship separate production
 * builds selected by NODE_ENV, and those builds drop the hooks test tools rely
 * on — React's production build has no `act()`, so every React Testing Library
 * render throws "act(...) is not supported in production builds of React" and
 * the whole suite goes red in the container while it is green everywhere else.
 *
 * A test suite is a development activity; running it under NODE_ENV=production
 * tests a different build than the one the tests were written against. All
 * three keys say the same thing to npm across versions; harmless for non-npm
 * tooling, which simply ignores the two NPM_CONFIG_* keys.
 */
export const DEV_TEST_ENV: Record<string, string> = {
  NODE_ENV: "development",
  NPM_CONFIG_PRODUCTION: "false",
  NPM_CONFIG_INCLUDE: "dev",
};

/** @deprecated Kept as the old name of {@link DEV_TEST_ENV} (bug-010 → bug-015). */
export const DEV_INSTALL_ENV = DEV_TEST_ENV;

/** How long install and test may each take before they count as failed. */
export const TEST_TIMEOUT_MS = 30 * 60_000;

/** What the Verlauf says when the repo names no test command at all. */
export const NO_TEST_COMMAND_MESSAGE = `kein Test-Befehl in ${STACK_FILE} hinterlegt`;

/** What the Verlauf says when a declared command could not be run at all. */
export const NOT_RUNNABLE_MESSAGE = "Tests nicht ausführbar — ungeprüft";

/**
 * What the Verlauf leads with when the repo needs a tool the worker lacks
 * (req-052). The package is not touched, so it is not delivered either.
 */
export const TOOL_MISSING_MESSAGE = "Werkzeug fehlt";

/** What the Verlauf says when a repo has no check at all (req-052). */
export const NOTHING_TO_CHECK_MESSAGE = "nichts zu prüfen";

/** What the Verlauf says when the gate passed. */
export const GATE_GREEN_MESSAGE = "Test-Suite grün";

/** What the Verlauf leads with when the gate did not pass. */
export const GATE_RED_MESSAGE = "Test-Suite rot";

/**
 * green — the full suite ran and passed.
 * red   — install or suite RAN and failed; `reason` says how. Only this blocks.
 * no-command — the repo declares no test command, so there is no suite to run.
 * not-runnable — a command IS declared but could not be executed at all (shell
 *   syntax the worker won't spawn, or the tool is not installed / "command not
 *   found"). Distinct from red in the Verlauf (req-025) — but since req-052 it
 *   blocks just the same: what could not be checked is not delivered.
 */
export type GateStatus = "green" | "red" | "no-command" | "not-runnable";

export type TestGateResult = {
  status: GateStatus;
  /** The command whose outcome this is, or null when none could be run. */
  command: string | null;
  /** Short, loggable cause. Empty when the gate is green. */
  reason: string;
  /**
   * How many checks failed, read off the runner's summary (req-053) — the
   * measure a repair is judged by. Null/absent when no number could be read
   * (an install that broke, a runner whose summary names none).
   */
  failures?: number | null;
  /**
   * How long the suite itself took, in ms (req-067) — the install before it
   * not counted. Absent when the suite never ran (no command, failed install).
   */
  durationMs?: number;
  /**
   * req-074: Was geprüft wurde — die volle Suite oder nur die von der Änderung
   * betroffenen Tests. Fehlt, wenn gar nichts lief.
   */
  scope?: "full" | "related";
};

export type TestGateDeps = {
  /** Seam for the child processes, so the gate is testable without npm. */
  runImpl?: typeof run;
  /** Seam for emptying the dependency folder. */
  removeDir?: (dirPath: string) => Promise<void>;
  timeoutMs?: number;
  /** Seam for the clock the suite's duration is measured with (req-067). */
  now?: () => number;
  /** Seam for reading the repo's package.json (req-074). */
  readPackageJson?: (dir: string) => Promise<string | null>;
};

/**
 * req-074: Dateien, deren Änderung sich nicht über den Import-Graphen auf
 * einzelne Tests zurückführen lässt — Manifest, Lockfile, Konfiguration der
 * Werkzeuge, Test-Setup. Ändert sich eine davon, kann JEDER Test betroffen
 * sein, also läuft die volle Suite.
 */
const WHOLE_SUITE_FILES =
  /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|tsconfig[^/]*\.json|[^/]*\.config\.[cm]?[jt]s|vitest\.setup\.[cm]?[jt]sx?|\.env[^/]*)$/i;

/** Dateien, denen Vitest über den Import-Graphen folgen kann. */
const CODE_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte)$/i;

/**
 * req-074: Der Befehl, der nur die von `files` betroffenen Tests laufen lässt
 * — oder null, wenn er sich nicht sicher bestimmen lässt. Dann läuft die
 * volle Suite: im Zweifel mehr, nicht weniger (req-067).
 *
 * Abgeleitet, nicht geraten: `vitest related` folgt dem Import-Graphen der
 * geänderten Dateien, ein nur indirekt betroffener Test wird mitgenommen. Das
 * gibt es nur, wenn das Repo Vitest benutzt; für jeden anderen Runner null.
 */
export function relatedTestCommand(
  files: string[],
  packageJson: string | null,
): { cmd: string; args: string[] } | null {
  if (!packageJson) return null;
  let pkg: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  try {
    pkg = JSON.parse(packageJson);
  } catch {
    return null;
  }
  const hasVitest = Boolean(pkg.devDependencies?.vitest ?? pkg.dependencies?.vitest);
  if (!hasVitest) return null;
  if (files.some((f) => WHOLE_SUITE_FILES.test(f))) return null;
  const code = files.filter((f) => CODE_FILE.test(f));
  if (code.length === 0) return null;
  return {
    cmd: "npx",
    args: ["vitest", "related", "--run", "--passWithNoTests", ...code],
  };
}

/** The `## Commands` section of stack.md — a machine contract per the skill. */
const COMMANDS_HEADING = /^#{1,6}\s+.*(commands|befehle)/i;
const ANY_HEADING = /^#{1,6}\s/;
/** A list row: "- Test:    `npm test` (Vitest, …)". */
const COMMAND_ROW = /^[-*]\s*([^:]+):\s*(.*)$/;

/**
 * The command a labelled row of the `## Commands` list names, or null. Only a
 * backticked value counts: the template writes every real command in backticks,
 * so a row like "Format: Prettier noch nicht eingerichtet" says "no command"
 * instead of handing prose to a spawn.
 */
function commandFrom(
  stack: string | null | undefined,
  label: RegExp,
): string | null {
  if (!stack) return null;
  const lines = stack.split("\n");
  const start = lines.findIndex((l) => COMMANDS_HEADING.test(l.trim()));
  if (start < 0) return null;

  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (ANY_HEADING.test(line)) break; // next section: the list is over
    const row = line.match(COMMAND_ROW);
    if (!row) continue;
    if (!label.test(row[1].trim())) continue;
    const code = row[2].match(/`([^`]+)`/);
    const value = code ? code[1].trim() : "";
    if (value) return value;
  }
  return null;
}

/**
 * The repo's full-suite command, e.g. `npm test`. Matched on the exact label, so
 * neither the `E2E:` row next to it nor a `Test:watch` variant can stand in for
 * the one command that decides whether a requirement is finished.
 */
export function testCommandFrom(stack: string | null | undefined): string | null {
  return commandFrom(stack, /^test$/i);
}

/** The repo's install command, e.g. `npm install`. */
export function installCommandFrom(
  stack: string | null | undefined,
): string | null {
  return commandFrom(stack, /^install$/i);
}

/**
 * Program and arguments of a declared command, or null when it is nothing the
 * worker can spawn. Shell syntax lands in the null case on purpose: the worker
 * runs its children without a shell, so `a && b` would be handed to a program
 * called "a" — better to say "not runnable" than to run half of it.
 */
export function splitCommand(
  command: string,
): { cmd: string; args: string[] } | null {
  if (/[;&|<>$`\n]/.test(command)) return null;
  const parts = command.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  return { cmd: parts[0], args: parts.slice(1) };
}

/**
 * The commands the test gate runs, in the order it runs them: install (when
 * declared), then the suite. These are the commands whose tools a repo needs on
 * the worker (req-052) — the gate is what decides about delivery, so a tool it
 * cannot find is a tool that keeps the repo from being checked. Build, lint and
 * the rest stay out on purpose: they do not decide anything here, and a row like
 * a deploy command naming `docker` must not hold a repo up.
 */
export function gateCommandsFrom(stack: string | null | undefined): string[] {
  return [installCommandFrom(stack), testCommandFrom(stack)].filter(
    (c): c is string => Boolean(c),
  );
}

/**
 * Is `program` something the worker can start? A bare name is looked up on
 * PATH like a shell would; a name with a slash (`./gradlew`) is taken relative
 * to the repo, because that is where the repo means it.
 */
export async function hasTool(
  program: string,
  dir: string,
  envPath: string = process.env.PATH ?? "",
): Promise<boolean> {
  const candidates = program.includes("/")
    ? [path.resolve(dir, program)]
    : envPath
        .split(path.delimiter)
        .filter(Boolean)
        .map((p) => path.join(p, program));
  for (const candidate of candidates) {
    try {
      const st = await fs.stat(candidate);
      if (!st.isFile()) continue;
      await fs.access(candidate, fsConstants.X_OK);
      return true;
    } catch {
      /* not here */
    }
  }
  return false;
}

/**
 * The tools this repo's gate commands need and the worker does not have
 * (req-052) — derived from the commands the repo already declares, so no repo
 * has to maintain anything new for it. Empty when everything is there, and
 * also empty for a repo without a test command: that is "nothing to check",
 * not "cannot check", and keeps its old behaviour.
 *
 * A declared command the worker cannot spawn at all (shell syntax) lands in the
 * list as the command itself: it cannot be checked either, and the Verlauf has
 * to name what is in the way.
 */
export async function missingTools(
  dir: string,
  stack: string | null,
  lookup: (program: string, dir: string) => Promise<boolean> = (p, d) =>
    hasTool(p, d),
): Promise<string[]> {
  if (!testCommandFrom(stack)) return [];
  const missing: string[] = [];
  for (const command of gateCommandsFrom(stack)) {
    const parts = splitCommand(command);
    const name = parts ? parts.cmd : `${command} (kein ausführbarer Befehl)`;
    if (missing.includes(name)) continue;
    if (parts && (await lookup(parts.cmd, dir).catch(() => false))) continue;
    missing.push(name);
  }
  return missing;
}

/**
 * Why a run counts as failed, short enough for a run-log row. The tail is what
 * matters: a test runner prints its summary last, so the last few hundred
 * characters are the ones that name the failing test.
 */
export function failureTail(res: RunResult, max = 400): string {
  if (res.code === 124) return "Timeout";
  const text = [res.stdout, res.stderr]
    .join("\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim())
    .join("\n");
  const tail = text.slice(-max).trim();
  return tail || `Exit-Code ${res.code}`;
}

/**
 * The number of failing checks a test run reports, or null when its output
 * names none (req-053). Only the count matters, never the text: the same
 * message can have a different cause, a smaller number is progress.
 *
 * The LAST summary wins — Vitest prints "Test Files  1 failed" before
 * "Tests  12 failed", and Jest, pytest and Mocha ("12 failing") all end with
 * their total. Python's unittest says "FAILED (failures=2, errors=1)".
 */
export function countFailures(output: string): number | null {
  const unittest = [...output.matchAll(/FAILED \(([^)]*)\)/g)].pop();
  if (unittest) {
    const nums = [...unittest[1].matchAll(/(?:failures|errors)=(\d+)/g)];
    if (nums.length) return nums.reduce((n, m) => n + Number(m[1]), 0);
  }
  const summary = [...output.matchAll(/(\d+)\s+(?:failed|failing)\b/gi)].pop();
  return summary ? Number(summary[1]) : null;
}

async function exec(
  runImpl: typeof run,
  command: string,
  dir: string,
  timeoutMs: number,
  env?: Record<string, string>,
): Promise<TestGateResult | null> {
  const parts = splitCommand(command);
  if (!parts) {
    // Shell syntax the worker won't spawn: a declared-but-unrunnable command,
    // not a red suite (req-025).
    return {
      status: "not-runnable",
      command,
      reason: `${command}: kein ausführbarer Befehl`,
    };
  }
  return execParts(runImpl, parts, command, dir, timeoutMs, env);
}

async function execParts(
  runImpl: typeof run,
  parts: { cmd: string; args: string[] },
  command: string,
  dir: string,
  timeoutMs: number,
  env?: Record<string, string>,
): Promise<TestGateResult | null> {
  const res = await runImpl(parts.cmd, parts.args, {
    cwd: dir,
    timeoutMs,
    // Nothing is piped in; an open pipe makes some CLIs wait for input.
    stdin: "ignore",
    env,
  });
  if (res.ok) return null;
  // Exit 127 = the program itself was not found (tool not installed). That is
  // "could not run the suite", not "the suite failed" — so it does not block
  // like a red run (req-025).
  if (res.code === 127) {
    return {
      status: "not-runnable",
      command,
      reason: `${command}: ${failureTail(res)}`,
    };
  }
  return {
    status: "red",
    command,
    reason: `${command}: ${failureTail(res)}`,
    failures: countFailures(`${res.stdout}\n${res.stderr}`),
  };
}

/**
 * Run the repo's full test suite in `dir` and report whether it is green
 * (req-019).
 *
 * Never throws: a gate that cannot be established is a red gate with a reason,
 * because "we could not check" must not read like "it passed".
 */
export async function runTestGate(
  dir: string,
  stack: string | null,
  deps: TestGateDeps = {},
  /**
   * req-074: Nur die Tests prüfen, die diese geänderten Dateien betreffen.
   * Fehlt die Angabe — oder lassen sich die Tests nicht bestimmen —, läuft
   * die volle Suite.
   */
  related?: string[] | null,
): Promise<TestGateResult> {
  const test = testCommandFrom(stack);
  if (!test) {
    return { status: "no-command", command: null, reason: NO_TEST_COMMAND_MESSAGE };
  }

  const runImpl = deps.runImpl ?? run;
  const timeoutMs = deps.timeoutMs ?? TEST_TIMEOUT_MS;
  const removeDir =
    deps.removeDir ??
    ((p: string) => fs.rm(p, { recursive: true, force: true }));

  // Fresh-checkout semantics (req-019): install from the declared manifest into
  // an empty dependency folder, so a package that lives only in this container
  // cannot keep the suite green. Only done when there IS an install command —
  // without one, emptying the folder would just break the run.
  const install = installCommandFrom(stack);
  if (install) {
    await removeDir(path.join(dir, DEPENDENCY_DIR)).catch(() => {});
    // The worker container runs with NODE_ENV=production, which `run` inherits
    // into every child. A production install skips devDependencies — and the
    // test runner (vitest etc.) lives there, so the suite would fail with "not
    // found" (bug-010).
    const installFailed = await exec(runImpl, install, dir, timeoutMs, DEV_TEST_ENV);
    // An install says nothing about how many checks fail — its own output's
    // "failed" is not a test count (req-053).
    if (installFailed) return { ...installFailed, failures: null };
  }

  // Same environment for the suite itself (bug-015): under NODE_ENV=production
  // libraries load their production builds, which drop the test hooks — React's
  // has no `act()`, so every component render throws and the gate reports red
  // for a suite that is green outside the container.
  // req-067: the full suite now runs once per package, and how long it takes
  // is the number that shows whether that paid off — so it is measured here,
  // around the suite alone, and carried into the Verlauf.
  const now = deps.now ?? (() => Date.now());
  // req-074: nur die betroffenen Tests, wo sie sich ableiten lassen.
  let scoped: { cmd: string; args: string[] } | null = null;
  if (related) {
    const readPkg =
      deps.readPackageJson ??
      ((d: string) => fs.readFile(path.join(d, "package.json"), "utf8").catch(() => null));
    scoped = relatedTestCommand(related, await readPkg(dir).catch(() => null));
  }
  const command = scoped ? [scoped.cmd, ...scoped.args].join(" ") : test;
  const scope = scoped ? ("related" as const) : ("full" as const);
  const started = now();
  const testFailed = scoped
    ? await execParts(runImpl, scoped, command, dir, timeoutMs, DEV_TEST_ENV)
    : await exec(runImpl, test, dir, timeoutMs, DEV_TEST_ENV);
  const durationMs = Math.max(0, now() - started);
  if (testFailed) return { ...testFailed, durationMs, scope };
  return { status: "green", command, reason: "", durationMs, scope };
}

/**
 * Does this gate let the package be delivered? Green does, and so does a repo
 * that has no check at all (nothing to check is not the same as a check that
 * cannot run). Red and not-runnable do not — since req-052 "we could not
 * check" is no longer a reason to deliver anyway.
 */
export function gateLetsThrough(gate: TestGateResult): boolean {
  return gate.status === "green" || gate.status === "no-command";
}

/**
 * A duration as the Verlauf shows it (req-067): "24 min 3 s", "42 s", "1 h 5 min".
 */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const min = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0) return min > 0 ? `${h} h ${min} min` : `${h} h`;
  if (min > 0) return sec > 0 ? `${min} min ${sec} s` : `${min} min`;
  return `${sec} s`;
}

/**
 * What the Verlauf appends about a gate that let the run through — green, or
 * green-by-absence. A gate whose outcome is invisible would be no gate at all:
 * a repo that never declared a test command has to say so on every run it
 * finishes, not stay quiet about it.
 */
export function testGateNote(gate: TestGateResult): string {
  if (gate.status === "no-command") {
    return ` (${NOTHING_TO_CHECK_MESSAGE}: ${NO_TEST_COMMAND_MESSAGE})`;
  }
  if (gate.status === "not-runnable") {
    return ` (${NOT_RUNNABLE_MESSAGE}: ${gate.reason})`;
  }
  const what = gate.scope === "related" ? "nur betroffene Tests" : "volle Suite";
  const took =
    typeof gate.durationMs === "number"
      ? `, ${what} in ${formatDuration(gate.durationMs)}`
      : gate.scope === "related"
        ? `, ${what}`
        : "";
  return ` (${GATE_GREEN_MESSAGE}: ${gate.command}${took})`;
}
