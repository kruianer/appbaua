import path from "node:path";
import { describe, it, expect, vi } from "vitest";
import {
  PHASE_FILE_MOVE,
  PREPARE_FAILED_MESSAGE,
  PUSH_FAILED_MESSAGE,
  RELEASE_INFO_EXISTS_MESSAGE,
  STRANDED_MESSAGE,
  NO_WORK_BRANCH_MESSAGE,
  UNPUSHED_KEPT_MESSAGE,
  WORK_STRANDED_MESSAGE,
  executeStep,
  type ExecuteDeps,
  type StepDecision,
} from "./execute-step";
import { defaultTaskTypes } from "./task-types";
import type { Repo } from "./repos";
import { type RunLogEntry, RECURRING_MD } from "./run-log";
import {
  DOC_UNCHANGED_MESSAGE,
  NO_DESIGN_MESSAGE,
  USER_DOCS_DIR,
} from "./doc-site";
import {
  NO_DEV_URL_MESSAGE,
  SCREENSHOT_DIR,
  type ShotResult,
} from "./doc-screenshots";
import { NO_CHANGES_DETAIL, NoWorkBranchError } from "./workspace";
import {
  GATE_GREEN_MESSAGE,
  GATE_RED_MESSAGE,
  NO_TEST_COMMAND_MESSAGE,
  NOT_RUNNABLE_MESSAGE,
  NOTHING_TO_CHECK_MESSAGE,
  TOOL_MISSING_MESSAGE,
  STACK_FILE,
  missingTools,
  type TestGateResult,
} from "./test-gate";
import {
  NETWORK_ABORT_MAX_ATTEMPTS,
  NETWORK_ABORT_MESSAGE,
  NETWORK_ABORT_PAUSE_MS,
  networkAbortKey,
} from "./network-abort";
import type { NetworkAbortCounts } from "./network-abort-store";
import type { IdeaMentions } from "./idea-reminder-store";
import { NO_FEEDBACK_ACTION_MESSAGE, OOM_KILL_MESSAGE } from "./claude-runner";
import { RELEASE_INFO_MARKER } from "./release-info";
import {
  probeDev,
  devNeedsLogin,
  DEV_PROOF_SKIPPED_LABEL,
  DEV_STATE_UNCONFIRMED_MESSAGE,
  DEV_UNREACHABLE_MESSAGE,
  MISSING_PREREQUISITE_LABEL,
  NO_ACCESS_SECTION_REASON,
  NO_PROOF_KEY_REASON,
  OWN_STATE_NOT_DELIVERED_MESSAGE,
  WORKER_PROOF_DEFERRED_MESSAGE,
  type DevCommitState,
} from "./dev-proof";
import {
  GIVE_UP_LIMIT_MESSAGE,
  GIVE_UP_NO_PROGRESS_MESSAGE,
} from "./repair-loop";

const repo: Repo = { id: "r1", name: "appbaua", url: "github.com/kruianer/appbaua", active: true, model: "sonnet", monitored: false };
const bug = defaultTaskTypes().find((t) => t.id === "bug")!;
const requirement = defaultTaskTypes().find((t) => t.id === "requirement")!;
const review = defaultTaskTypes().find((t) => t.id === "code-review")!;
const ideen = defaultTaskTypes().find((t) => t.id === "ideen")!;
const security = defaultTaskTypes().find((t) => t.id === "security")!;
const doku = defaultTaskTypes().find((t) => t.id === "doku")!;
const feedback = defaultTaskTypes().find((t) => t.id === "feedback")!;
const selbstauftrag = defaultTaskTypes().find((t) => t.id === "selbstauftrag")!;
const ideeFreigabe = defaultTaskTypes().find((t) => t.id === "idee-freigabe")!;
const now = new Date(2026, 6, 24, 15, 0, 0);

/**
 * What prepareRepo hands back since req-020: the working copy AND the branch
 * the target repo's own devops.md put the worker on. `dev` here, because that
 * is what a standard repo says — the req-020 tests below say otherwise.
 */
const PREPARED = { dir: "/work/appbaua", branch: "dev" };

/** How every commit of a step is made since req-020: onto that branch. */
const ON = (branch = "dev") => ({ branch });

/**
 * A repo that HAS a design template (req-016): doc-site.md names one and the
 * folder is there. The default deps below use it, so a Doku test only says so
 * when it wants the other case.
 */
const DOC_SITE_MD = [
  "# Doku-Site-Vorgaben",
  "",
  "## Design-Vorlage",
  "",
  "- Ort: delivery/doc-design/",
].join("\n");

/** The repo's devops.md, which is where the Doku task reads the dev URL (req-017). */
const DEVOPS_MD = [
  "# DevOps Convention",
  "",
  "## Environments",
  "",
  "| Environment | Branch | URL                     |",
  "|-------------|--------|-------------------------|",
  "| dev         | dev    | https://dev.appbaua.com |",
  "| prod        | main   | https://app.appbaua.com |",
].join("\n");

/**
 * Default for the screenshot dep: a run that photographed nothing at all, so the
 * tests that predate req-017 keep seeing exactly the messages they asserted.
 * Every req-017 test says what it wants instead.
 */
const noShots = (): ShotResult => ({ shot: [], missing: [] });

/** Default for the test-gate dep (req-019): the suite ran and passed. */
const green = (): TestGateResult => ({
  status: "green",
  command: "npm test",
  reason: "",
});

/** A gate that came back red, with the cause the Verlauf has to carry. */
const red = (reason: string): TestGateResult => ({
  status: "red",
  command: "npm test",
  reason,
});

/**
 * Folder-aware fake for listReady: a step looks into in-progress/ (leftovers of
 * a crashed run, req-008) and ready/ (the actual work), so the fake has to tell
 * them apart.
 */
function folders(contents: { ready?: string[]; inProgress?: string[] } = {}) {
  return vi.fn(async (_dir: string, rel: string) => {
    if (rel.endsWith("/in-progress")) return contents.inProgress ?? [];
    if (rel.endsWith("/ready")) return contents.ready ?? [];
    return [];
  });
}

/** Typed fake for the report writer (req-010), so mock.calls stays inspectable. */
function writerFake() {
  return vi.fn(async (_dir: string, _rel: string, _content: string) => {});
}

/**
 * In-memory fake for the network-abort counter (req-038), so a test can drive
 * several executeStep() calls in a row and see the count actually persist
 * between them — the same thing the real store guarantees across a restart.
 */
function networkAbortCountsFake(initial: NetworkAbortCounts = {}) {
  let counts = { ...initial };
  return {
    get: vi.fn(async () => ({ ...counts })),
    set: vi.fn(async (next: NetworkAbortCounts) => {
      counts = { ...next };
    }),
  };
}

/**
 * In-memory fake for "when was this idea last named" (req-057), so a test can
 * run the Ideen task on several days in a row against the same memory.
 */
function ideaMentionsFake(initial: IdeaMentions = {}) {
  let mentions = { ...initial };
  return {
    get: vi.fn(async () => ({ ...mentions })),
    set: vi.fn(async (next: IdeaMentions) => {
      mentions = { ...next };
    }),
  };
}

function deps(over: Partial<ExecuteDeps> = {}): Partial<ExecuteDeps> {
  return {
    token: "tok",
    now: () => now,
    prepareRepo: vi.fn(async () => PREPARED),
    listReady: folders(),
    runClaude: vi.fn(async () => ({ ok: true, summary: "done", report: "" })),
    // Der Standard aus den Einstellungen (req-063); die req-063-Tests setzen ihn.
    getRunTimeoutMs: vi.fn(async () => 240 * 60_000),
    commitAndPush: vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" })),
    moveMd: vi.fn(async () => {}),
    discardChanges: vi.fn(async (_dir: string) => {}),
    headCommit: vi.fn(async (_dir: string) => "282a765"),
    writeRepoFile: writerFake(),
    readRepoFile: vi.fn(async (_dir: string, rel: string) => {
      if (rel === "delivery/doc-site.md") return DOC_SITE_MD;
      if (rel === "delivery/devops.md") return DEVOPS_MD;
      return null;
    }),
    repoPathExists: vi.fn(async (_dir: string, _rel: string) => true),
    captureScreenshots: vi.fn(async (_dir: string, _url: string | null) => noShots()),
    // Green by default (req-019), so every test that predates the gate keeps
    // asserting what it always asserted. The req-019 tests say what they want.
    runTestGate: vi.fn(async (_dir: string, _stack: string | null) => green()),
    // Every tool there by default (req-052); the req-052 tests take one away.
    findMissingTools: vi.fn(async (_dir: string, _stack: string | null) => [] as string[]),
    // dev answers by default (req-059); the req-059 tests take it away.
    probeDev: vi.fn(async (_url: string | null) => ({ ok: true }) as const),
    // dev meldet keinen Stand by default (bug-045); die bug-045-Tests sagen, was sie wollen.
    awaitDevCommit: vi.fn(
      async (_url: string, _commit: string | null): Promise<DevCommitState> => ({ state: "unbekannt" }),
    ),
    devProofKey: vi.fn(() => null as string | null),
    // dev verlangt keine Anmeldung by default (req-080); die req-080-Tests sagen, was sie wollen.
    devNeedsLogin: vi.fn(async (_url: string) => false),
    // Nothing waits on the default branch only by default (bug-044).
    findStranded: vi.fn(async (_dir: string, _branch: string, _base: string) => null),
    setCurrentMd: vi.fn(async (_md: string | null) => {}),
    setCurrentOutput: vi.fn(async (_text: string | null) => {}),
    ...(() => {
      const fake = networkAbortCountsFake();
      return { getNetworkAbortCounts: fake.get, setNetworkAbortCounts: fake.set };
    })(),
    ...(() => {
      const fake = ideaMentionsFake();
      return { getIdeaMentions: fake.get, setIdeaMentions: fake.set };
    })(),
    ...over,
  };
}

describe("executeStep (req-006)", () => {
  it("errors when no token is configured", async () => {
    const d = await executeStep(repo, bug, [], deps({ token: undefined }));
    expect(d.kind).toBe("error");
  });

  it("file-driven, empty ready/ -> skip (no work)", async () => {
    const d = await executeStep(repo, bug, [], deps({ listReady: folders() }));
    expect(d.kind).toBe("skip");
  });

  it("file-driven success -> md moved to done, pushed", async () => {
    const moveMd = vi.fn(async () => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-002.md", "bug-001.md"] }),
        moveMd,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("success");
    // oldest (bug-001) claimed into in-progress, then filed under done
    expect(moveMd).toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/bugs/in-progress/bug-001.md",
      "delivery/bugs/done/bug-001.md",
    );
    expect(commitAndPush).toHaveBeenCalled();
  });

  it("file-driven claude failure -> md moved to failed and pushed (bug-002)", async () => {
    const moveMd = vi.fn(async () => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: vi.fn(async () => ({ ok: false, summary: "Timeout", report: "" })),
        moveMd,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("error");
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
    expect(commitAndPush).toHaveBeenCalled();
    // req-026: the Verlauf names the phase that broke.
    if (d.kind !== "error") throw new Error("expected error");
    expect(d.message).toContain("Claude-Lauf");
  });

  it("req-029: a rate-limit claude failure -> rate-limited, .md stays in ready, no park", async () => {
    const moveMd = vi.fn(async () => {});
    const discardChanges = vi.fn(async (_dir: string) => {});
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: vi.fn(async () => ({
          ok: false,
          summary: "Claude-Lauf: usage limit reached, resets at 2026-07-26T21:00:00Z",
          report: "",
        })),
        moveMd,
        discardChanges,
        now: () => new Date(Date.UTC(2026, 6, 26, 20, 0, 0)),
      }),
    );
    expect(d.kind).toBe("rate-limited");
    if (d.kind !== "rate-limited") throw new Error("expected rate-limited");
    // The .md is NOT parked to failed/ — it stays in ready/ for a later retry.
    expect(moveMd).not.toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
    expect(discardChanges).toHaveBeenCalled(); // half-done work dropped
    expect(d.pauseUntil).toBe(Date.UTC(2026, 6, 26, 21, 0, 0)); // resets-at honoured
    expect(d.message).toContain("Rate-Limit");
  });

  it("bug-049: the CLI's 'hit your 5-hour limit' -> rate-limited, nothing parked or committed", async () => {
    // Wortgleich die Meldung, mit der Mitdenka am 05.12. 17 Pakete verlor.
    const moveMd = vi.fn(async () => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "" }));
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: vi.fn(async () => ({
          ok: false,
          summary: "Claude-Lauf fehlgeschlagen: You've hit your 5-hour limit · resets 10:50pm (UTC)",
          report: "",
        })),
        moveMd,
        commitAndPush,
        now: () => new Date(Date.UTC(2026, 11, 5, 21, 20, 0)),
      }),
    );
    expect(d.kind).toBe("rate-limited");
    if (d.kind !== "rate-limited") throw new Error("expected rate-limited");
    expect(moveMd).not.toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
    expect(commitAndPush).not.toHaveBeenCalled();
    expect(d.pauseUntil).toBe(Date.UTC(2026, 11, 5, 22, 50, 0));
  });

  it("bug-019: an expired-login claude failure -> auth-expired, .md stays in ready, no park", async () => {
    const moveMd = vi.fn(async () => {});
    const discardChanges = vi.fn(async (_dir: string) => {});
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: vi.fn(async () => ({
          ok: false,
          summary:
            "Claude-Lauf fehlgeschlagen: Failed to authenticate: OAuth session expired and could not be refreshed",
          report: "",
        })),
        moveMd,
        discardChanges,
        now: () => new Date(Date.UTC(2026, 7, 22, 9, 25, 0)),
      }),
    );
    expect(d.kind).toBe("auth-expired");
    if (d.kind !== "auth-expired") throw new Error("expected auth-expired");
    // The .md is NOT parked to failed/ — it stays in ready/ for a later retry.
    expect(moveMd).not.toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
    expect(discardChanges).toHaveBeenCalled(); // half-done work dropped
    // A clear, actionable Verlauf entry — not the raw OAuth error text.
    expect(d.message).toContain("claude login");
    expect(d.message).not.toContain("OAuth");
    // A long pause, well ahead of the usual empty/rate-limit pauses.
    expect(d.pauseUntil).toBeGreaterThan(Date.UTC(2026, 7, 22, 9, 25, 0) + 60 * 60_000);
  });

  it("req-038: a dropped connection to the KI provider -> network-abort, .md stays in ready, no park", async () => {
    const moveMd = vi.fn(async () => {});
    const discardChanges = vi.fn(async (_dir: string) => {});
    const counts = networkAbortCountsFake();
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: vi.fn(async () => ({
          ok: false,
          summary: "API Error: Connection closed mid-response",
          report: "",
        })),
        moveMd,
        discardChanges,
        getNetworkAbortCounts: counts.get,
        setNetworkAbortCounts: counts.set,
        now: () => new Date(Date.UTC(2026, 8, 7, 12, 0, 0)),
      }),
    );
    expect(d.kind).toBe("network-abort");
    if (d.kind !== "network-abort") throw new Error("expected network-abort");
    // The .md is NOT parked to failed/ — it stays in ready/ for a later retry.
    expect(moveMd).not.toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
    expect(discardChanges).toHaveBeenCalled(); // half-done work dropped
    // Recognisable as a network abort, not a generic error.
    expect(d.message).toContain(NETWORK_ABORT_MESSAGE);
    // Short pause — minutes, not hours (unlike rate-limit/auth-expired).
    expect(d.pauseUntil).toBe(Date.UTC(2026, 8, 7, 12, 0, 0) + NETWORK_ABORT_PAUSE_MS);
    // The attempt got counted for this package.
    expect(await counts.get()).toEqual({
      [networkAbortKey("appbaua", "bug-001.md")]: 1,
    });
  });

  it("bug-026: an OOM-killed run is a normal (parked) failure, NOT a network-abort", async () => {
    const moveMd = vi.fn(async () => {});
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: vi.fn(async () => ({
          ok: false,
          summary: OOM_KILL_MESSAGE,
          report: "",
        })),
        moveMd,
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") throw new Error("expected error");
    // Parked to failed/, like any other real failure — unlike a network abort,
    // a memory-exhausted run is not something a short retry would fix.
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
    expect(d.message).toContain(OOM_KILL_MESSAGE);
    expect(d.message).not.toContain(NETWORK_ABORT_MESSAGE);
  });

  it("req-038: a red test suite still fails normally — the new handling is network-abort-only", async () => {
    const moveMd = vi.fn(async () => {});
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runTestGate: vi.fn(async () => red("2 Tests rot")),
        moveMd,
      }),
    );
    expect(d.kind).toBe("error");
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
  });

  it("recurring type already ran today -> skip", async () => {
    const ranToday: RunLogEntry[] = [
      {
        id: 1,
        startedAt: new Date(2026, 6, 24, 9, 0).toISOString(),
        endedAt: new Date(2026, 6, 24, 9, 0).toISOString(),
        repo: "appbaua",
        taskType: "Code-Review",
        status: "success",
        message: "",
      },
    ];
    const prepareRepo = vi.fn(async () => PREPARED);
    const d = await executeStep(repo, review, ranToday, deps({ prepareRepo }));
    expect(d.kind).toBe("skip");
    expect(prepareRepo).not.toHaveBeenCalled(); // skipped before cloning
  });

  it("recurring type not run today -> runs and pushes", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "review done", report: "" }));
    const d = await executeStep(repo, review, [], deps({ runClaude }));
    expect(d.kind).toBe("success");
    expect(runClaude).toHaveBeenCalled();
  });
});

// req-015: the decision carries the .md out, so the loop can put it on the log
// entry and the Verlauf can name the file the run worked off.
describe("executeStep — .md für den Verlauf (req-015)", () => {
  /** The md of a decision that is not a skip. */
  const mdOf = (d: StepDecision) => (d.kind === "skip" ? undefined : d.md);

  it("AC: a file-driven step names the .md it worked off", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: folders({ ready: ["bug-002.md", "bug-001.md"] }) }),
    );
    expect(d.kind).toBe("success");
    expect(mdOf(d)).toBe("bug-001.md"); // the oldest one, the one it claimed
  });

  it("AC: a recurring step reports that it has no .md", async () => {
    const d = await executeStep(repo, review, [], deps());
    expect(d.kind).toBe("success");
    expect(mdOf(d)).toBe(RECURRING_MD);
  });

  it("the Ideen, Security and Doku tasks report it the same way", async () => {
    const idea = await executeStep(repo, ideen, [], deps());
    expect(mdOf(idea)).toBe(RECURRING_MD);

    const sec = await executeStep(repo, security, [], deps());
    expect(mdOf(sec)).toBe(RECURRING_MD);

    const doc = await executeStep(repo, doku, [], deps());
    expect(mdOf(doc)).toBe(RECURRING_MD);
  });

  it("a failed run still names the .md it tried", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: vi.fn(async () => ({ ok: false, summary: "Timeout", report: "" })),
      }),
    );
    expect(d.kind).toBe("error");
    expect(mdOf(d)).toBe("bug-001.md");
  });

  it("a file-driven step that broke off before claiming names no file", async () => {
    // Nothing was worked on, so the Verlauf must not claim otherwise.
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        prepareRepo: vi.fn(async () => {
          throw new Error("Repo weg");
        }),
      }),
    );
    expect(d.kind).toBe("error");
    expect(mdOf(d)).toBeNull();
  });
});

describe("executeStep — in-progress folder (req-008)", () => {
  it("AC: the .md is moved ready/ -> in-progress/ before Claude starts", async () => {
    const calls: string[] = [];
    const moveMd = vi.fn(async (_d: string, from: string, to: string) => {
      calls.push(`move ${from} -> ${to}`);
    });
    const runClaude = vi.fn(async () => {
      calls.push("claude");
      return { ok: true, summary: "done", report: "" };
    });
    await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: folders({ ready: ["bug-001.md"] }), moveMd, runClaude }),
    );
    expect(calls[0]).toBe(
      "move delivery/bugs/ready/bug-001.md -> delivery/bugs/in-progress/bug-001.md",
    );
    expect(calls[1]).toBe("claude");
  });

  it("hands Claude the in-progress path, because that is where the file is", async () => {
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: "done", report: "" };
    });
    await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: folders({ ready: ["bug-001.md"] }), runClaude }),
    );
    expect(seenPrompt).toContain("delivery/bugs/in-progress/bug-001.md");
  });

  it("AC: a .md left in in-progress/ by an interrupted run goes back to ready/", async () => {
    const moveMd = vi.fn(async () => {});
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: [], inProgress: ["req-abgestuerzt.md"] }),
        moveMd,
      }),
    );
    expect(moveMd).toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/bugs/in-progress/req-abgestuerzt.md",
      "delivery/bugs/ready/req-abgestuerzt.md",
    );
  });

  // req-073 AC2: Der Planer übergibt die Grundlage mit der kleineren Nummer.
  // Der Worker nimmt sie zuerst — und kommt, wenn ihr Lauf abbricht, zuerst
  // zu ihr zurück, bevor er das beginnt, was darauf aufbaut.
  it("req-073 AC2: die kleinere Nummer (die Grundlage) zuerst — auch nach einem abgebrochenen Lauf", async () => {
    const state = {
      ready: ["req-074-drink-exportieren.md"],
      inProgress: ["req-073-drink-anlegen.md"],
    };
    const listReady = vi.fn(async (_dir: string, rel: string) =>
      rel.endsWith("/in-progress") ? [...state.inProgress] : rel.endsWith("/ready") ? [...state.ready] : [],
    );
    const moveMd = vi.fn(async (_dir: string, from: string, to: string) => {
      const name = from.split("/").pop()!;
      if (from.includes("/in-progress/")) state.inProgress = state.inProgress.filter((n) => n !== name);
      if (from.includes("/ready/")) state.ready = state.ready.filter((n) => n !== name);
      if (to.includes("/in-progress/")) state.inProgress.push(name);
      if (to.includes("/ready/")) state.ready.push(name);
    });
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: "done", report: "" };
    });
    await executeStep(repo, requirement, [], deps({ listReady, moveMd, runClaude }));
    expect(moveMd).toHaveBeenNthCalledWith(
      2,
      "/work/appbaua",
      "delivery/requirements/ready/req-073-drink-anlegen.md",
      "delivery/requirements/in-progress/req-073-drink-anlegen.md",
    );
    expect(seenPrompt).toContain("req-073-drink-anlegen.md");
    expect(seenPrompt).not.toContain("req-074-drink-exportieren.md");
  });

  it("requeues leftovers but ignores non-md files", async () => {
    const moveMd = vi.fn(async () => {});
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ inProgress: ["notizen.txt", ".gitkeep"] }),
        moveMd,
      }),
    );
    expect(moveMd).not.toHaveBeenCalled();
  });

  it("a failing requeue does not stop the step", async () => {
    const moveMd = vi.fn(async (_d: string, from: string) => {
      if (from.includes("/in-progress/alt.md")) throw new Error("weg");
    });
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"], inProgress: ["alt.md"] }),
        moveMd,
      }),
    );
    expect(d.kind).toBe("success");
  });

  it("a failing claim (ready -> in-progress) becomes a logged error, no Claude run", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "done", report: "" }));
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        moveMd: vi.fn(async () => {
          throw new Error("kein Platz");
        }),
        runClaude,
      }),
    );
    expect(d.kind).toBe("error");
    expect(runClaude).not.toHaveBeenCalled();
  });

  it("recurring types touch no folders at all", async () => {
    const moveMd = vi.fn(async () => {});
    const listReady = folders();
    await executeStep(repo, review, [], deps({ moveMd, listReady }));
    expect(listReady).not.toHaveBeenCalled();
    expect(moveMd).not.toHaveBeenCalled();
  });
});

describe("executeStep — live status (req-008)", () => {
  it("AC: publishes the name of the .md being worked on", async () => {
    const setCurrentMd = vi.fn(async (_md: string | null) => {});
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["req-042-beispiel.md"] }),
        setCurrentMd,
      }),
    );
    expect(setCurrentMd).toHaveBeenCalledWith("req-042-beispiel.md");
  });

  it("AC: a recurring type publishes no .md name", async () => {
    const setCurrentMd = vi.fn(async (_md: string | null) => {});
    await executeStep(repo, review, [], deps({ setCurrentMd }));
    expect(setCurrentMd).not.toHaveBeenCalled();
  });

  it("AC: the running Claude output is published live", async () => {
    const setCurrentOutput = vi.fn(async (_text: string | null) => {});
    const runClaude = vi.fn(
      async (
        _dir: string,
        _prompt: string,
        o?: { onOutput?: (tail: string) => void },
      ) => {
        o?.onOutput?.("Zeile 1");
        o?.onOutput?.("Zeile 1\nZeile 2");
        return { ok: true, summary: "done", report: "" };
      },
    );
    await executeStep(repo, review, [], deps({ runClaude, setCurrentOutput }));
    expect(setCurrentOutput.mock.calls.map((c) => c[0])).toEqual([
      "Zeile 1",
      "Zeile 1\nZeile 2",
    ]);
  });

  it("all live-output writes are finished before the step returns", async () => {
    let inFlight = 0;
    let maxSeenAfterReturn = 0;
    const setCurrentOutput = vi.fn(async (_text: string | null) => {
      inFlight += 1;
      await Promise.resolve();
      inFlight -= 1;
    });
    const runClaude = vi.fn(
      async (
        _dir: string,
        _prompt: string,
        o?: { onOutput?: (tail: string) => void },
      ) => {
        o?.onOutput?.("a");
        o?.onOutput?.("b");
        return { ok: true, summary: "done", report: "" };
      },
    );
    await executeStep(repo, review, [], deps({ runClaude, setCurrentOutput }));
    maxSeenAfterReturn = inFlight;
    expect(maxSeenAfterReturn).toBe(0);
    expect(setCurrentOutput).toHaveBeenCalledTimes(2);
  });

  it("a failing status write never breaks the step", async () => {
    const d = await executeStep(
      repo,
      review,
      [],
      deps({
        setCurrentOutput: vi.fn(async (_text: string | null) => {
          throw new Error("DB weg");
        }),
        runClaude: vi.fn(
          async (
            _dir: string,
            _prompt: string,
            o?: { onOutput?: (tail: string) => void },
          ) => {
            o?.onOutput?.("etwas");
            return { ok: true, summary: "done", report: "" };
          },
        ),
      }),
    );
    expect(d.kind).toBe("success");
  });
});

// req-010: a recurring analysis task (Code-Review, Security-Review, Doku) has
// no work item to commit — its result is a report, which has to survive the
// throwaway Claude session as a file in the target repo.
describe("executeStep — Bericht ablegen (req-010)", () => {
  const REPORT = "# Code-Review\n\nBefund 1: sehr ausführlich …\nBefund 2: …";
  const REPORT_FILE =
    "delivery/reviews/2026-07-24-code-review-appbaua-282a765.md";

  function reviewDeps(over: Partial<ExecuteDeps> = {}): Partial<ExecuteDeps> {
    return deps({
      runClaude: vi.fn(async () => ({
        ok: true,
        summary: "Fazit: alles gut.",
        report: REPORT,
      })),
      ...over,
    });
  }

  it("AC: a successful recurring run writes the full report into the repo", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(repo, review, [], reviewDeps({ writeRepoFile }));
    expect(d.kind).toBe("success");
    expect(writeRepoFile).toHaveBeenCalledTimes(1);
    const [dir, rel, content] = writeRepoFile.mock.calls[0];
    expect(dir).toBe("/work/appbaua");
    expect(rel).toBe(REPORT_FILE);
    expect(content).toContain(REPORT); // the FULL report, not the short message
  });

  it("AC: the filename names type, date and reference (repo + commit)", async () => {
    const writeRepoFile = writerFake();
    await executeStep(repo, review, [], reviewDeps({ writeRepoFile }));
    const rel = writeRepoFile.mock.calls[0][1];
    expect(rel).toContain("code-review"); // Typ
    expect(rel).toContain("2026-07-24"); // Datum
    expect(rel).toContain("appbaua"); // Repo
    expect(rel).toContain("282a765"); // Commit
  });

  it("AC: the report is written first, then committed and pushed on dev", async () => {
    // Order matters: a report written after the commit would never be pushed.
    const order: string[] = [];
    const writeRepoFile = vi.fn(async (_d: string, _r: string, _c: string) => {
      order.push("write");
    });
    const commitAndPush = vi.fn(async () => {
      order.push("push");
      return { pushed: true, detail: "auf dev gepusht" };
    });
    const d = await executeStep(
      repo,
      review,
      [],
      reviewDeps({ commitAndPush, writeRepoFile }),
    );
    expect(order).toEqual(["write", "push"]);
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("auf dev gepusht");
  });

  it("AC: the log keeps the short message, not the full report", async () => {
    const long = `${"x".repeat(5000)}\nFazit: alles gut.`;
    const d = await executeStep(
      repo,
      review,
      [],
      reviewDeps({
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "Fazit: alles gut.",
          report: long,
        })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).not.toContain(long);
    expect(d.message).toContain("Fazit: alles gut.");
    expect(d.message.length).toBeLessThan(500);
  });

  it("the short message names the report file, so it stays findable", async () => {
    const d = await executeStep(repo, review, [], reviewDeps());
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(REPORT_FILE);
  });

  it("file-driven tasks file no report — they commit code (out of scope)", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      bug,
      [],
      reviewDeps({ listReady: folders({ ready: ["bug-001.md"] }), writeRepoFile }),
    );
    expect(d.kind).toBe("success");
    expect(writeRepoFile).not.toHaveBeenCalled();
  });

  it("a failed Claude run files no report", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      review,
      [],
      reviewDeps({
        runClaude: vi.fn(async () => ({
          ok: false,
          summary: "Timeout",
          report: "",
        })),
        writeRepoFile,
      }),
    );
    expect(d.kind).toBe("error");
    expect(writeRepoFile).not.toHaveBeenCalled();
  });

  it("an empty report writes no file", async () => {
    const writeRepoFile = writerFake();
    await executeStep(
      repo,
      review,
      [],
      reviewDeps({
        runClaude: vi.fn(async () => ({ ok: true, summary: "ok", report: "   " })),
        writeRepoFile,
      }),
    );
    expect(writeRepoFile).not.toHaveBeenCalled();
  });

  it("an undeterminable commit still produces a report file", async () => {
    const writeRepoFile = writerFake();
    await executeStep(
      repo,
      review,
      [],
      reviewDeps({ headCommit: vi.fn(async () => null), writeRepoFile }),
    );
    expect(writeRepoFile.mock.calls[0][1]).toBe(
      "delivery/reviews/2026-07-24-code-review-appbaua.md",
    );
  });

  it("a failing write never turns a successful review into an error", async () => {
    const d = await executeStep(
      repo,
      review,
      [],
      reviewDeps({
        writeRepoFile: vi.fn(async () => {
          throw new Error("Platte voll");
        }),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).not.toContain("Bericht:");
  });
});

// req-046: a finished Requirement/Bug tells the operator what changed for
// them, in a Release-Info filed in the target repo — written in THIS run,
// from Claude's own final answer, never reconstructed from the Verlauf.
describe("executeStep — Release-Info je Paket (req-046)", () => {
  const RELEASE_TEXT =
    "Du kannst jetzt je Repo ein Wochenbudget setzen, unter Repos.";

  function fileDeps(
    md: string,
    report: string,
    over: Partial<ExecuteDeps> = {},
  ): Partial<ExecuteDeps> {
    return deps({
      listReady: folders({ ready: [md] }),
      runClaude: vi.fn(async () => ({
        ok: true,
        summary: "done",
        report,
      })),
      ...over,
    });
  }

  const reportWithMarker = `Alles abgehakt und committet.\n\n${RELEASE_INFO_MARKER}\n${RELEASE_TEXT}`;

  it("AC1: a finished Requirement gets a Release-Info in the target repo", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      requirement,
      [],
      // Logic only (req-059), so this test stays about the Release-Info.
      fileDeps("req-001.md", `LAUFZEITVERHALTEN: nein\n${reportWithMarker}`, {
        writeRepoFile,
      }),
    );
    expect(d.kind).toBe("success");
    const call = writeRepoFile.mock.calls.find(([, rel]) =>
      rel.startsWith("delivery/release-info/"),
    );
    expect(call).toBeTruthy();
    const [dir, rel, content] = call!;
    expect(dir).toBe("/work/appbaua");
    expect(rel).toBe("delivery/release-info/2026-07-24-req-001.md");
    expect(content).toContain(RELEASE_TEXT);
  });

  it("AC2: a finished Bug gets a Release-Info in the target repo", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      bug,
      [],
      fileDeps("bug-001.md", reportWithMarker, { writeRepoFile }),
    );
    expect(d.kind).toBe("success");
    const call = writeRepoFile.mock.calls.find(([, rel]) =>
      rel.startsWith("delivery/release-info/"),
    );
    expect(call).toBeTruthy();
    expect(call![1]).toBe("delivery/release-info/2026-07-24-bug-001.md");
  });

  it("names repo and package so an entry can be told apart (AC8 groundwork)", async () => {
    const writeRepoFile = writerFake();
    await executeStep(
      repo,
      bug,
      [],
      fileDeps("bug-001.md", reportWithMarker, { writeRepoFile }),
    );
    const content = writeRepoFile.mock.calls.find(([, rel]) =>
      rel.startsWith("delivery/release-info/"),
    )![2];
    expect(content).toContain("repo: appbaua");
    expect(content).toContain("package: bug-001");
  });

  it("carries only the text AFTER the marker — nothing from before it", async () => {
    const writeRepoFile = writerFake();
    await executeStep(
      repo,
      bug,
      [],
      fileDeps("bug-001.md", reportWithMarker, { writeRepoFile }),
    );
    const content = writeRepoFile.mock.calls.find(([, rel]) =>
      rel.startsWith("delivery/release-info/"),
    )![2];
    expect(content).not.toContain("Alles abgehakt");
  });

  it("no marker in the final answer -> no Release-Info is filed", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      bug,
      [],
      fileDeps("bug-001.md", "Fertig, alles grün.", { writeRepoFile }),
    );
    expect(d.kind).toBe("success");
    expect(
      writeRepoFile.mock.calls.some(([, rel]) =>
        rel.startsWith("delivery/release-info/"),
      ),
    ).toBe(false);
  });

  // AC9: ein abgebrochenes oder fehlgeschlagenes Paket bekommt KEINE
  // Release-Info.
  it("AC9: a failed Claude run files no Release-Info", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      bug,
      [],
      fileDeps("bug-001.md", "", {
        writeRepoFile,
        runClaude: vi.fn(async () => ({
          ok: false,
          summary: "Timeout",
          report: "",
        })),
      }),
    );
    expect(d.kind).toBe("error");
    expect(
      writeRepoFile.mock.calls.some(([, rel]) =>
        rel.startsWith("delivery/release-info/"),
      ),
    ).toBe(false);
  });

  it("AC9: a red test gate (parked to failed/) files no Release-Info", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      bug,
      [],
      fileDeps("bug-001.md", reportWithMarker, {
        writeRepoFile,
        runTestGate: vi.fn(async () => red("npm test: 1 failing")),
      }),
    );
    expect(d.kind).toBe("error");
    expect(
      writeRepoFile.mock.calls.some(([, rel]) =>
        rel.startsWith("delivery/release-info/"),
      ),
    ).toBe(false);
  });

  it("recurring/idea/security/doc/feedback tasks never file a Release-Info", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      review,
      [],
      deps({
        writeRepoFile,
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "done",
          report: reportWithMarker,
        })),
      }),
    );
    expect(d.kind).toBe("success");
    expect(
      writeRepoFile.mock.calls.some(([, rel]) =>
        rel.startsWith("delivery/release-info/"),
      ),
    ).toBe(false);
  });

  it("a failing write never turns a finished package into an error", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      fileDeps("bug-001.md", reportWithMarker, {
        writeRepoFile: vi.fn(async (_d: string, rel: string) => {
          if (rel.startsWith("delivery/release-info/")) {
            throw new Error("Platte voll");
          }
        }),
      }),
    );
    expect(d.kind).toBe("success");
  });
});

// bug-002: a .md whose run failed used to be moved to failed/ locally only.
// The next prepareRepo reset ready/ back from origin, so the same task was
// retried forever while the untracked failed/ copy waited to be swept into an
// unrelated commit — leaving the file in ready/ AND failed/ at once.
describe("executeStep — fehlgeschlagene .md wird persistiert (bug-002)", () => {
  const timeout = () =>
    vi.fn(async () => ({ ok: false, summary: "Timeout", report: "" }));

  function failingDeps(over: Partial<ExecuteDeps> = {}): Partial<ExecuteDeps> {
    return deps({
      listReady: folders({ ready: ["bug-001.md"] }),
      runClaude: timeout(),
      ...over,
    });
  }

  it("AC: the failed .md is committed and pushed under failed/", async () => {
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf dev gepusht",
    }));
    const d = await executeStep(repo, bug, [], failingDeps({ commitAndPush }));
    expect(d.kind).toBe("error");
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: bug-001.md fehlgeschlagen",
      "tok", // the push needs the credential handed in now (bug-003)
      ON(), // …and the repo's own branch since req-020
    );
  });

  it("AC: the move starts in ready/, so the .md is not in ready/ AND failed/", async () => {
    // The commit has to record both halves of the move. Moving out of
    // in-progress/ would only ADD failed/bug-001.md while ready/bug-001.md
    // stayed untouched in the index.
    const order: string[] = [];
    const d = await executeStep(
      repo,
      bug,
      [],
      failingDeps({
        discardChanges: vi.fn(async (_dir: string) => {
          order.push("discard");
        }),
        moveMd: vi.fn(async (_dir: string, from: string, to: string) => {
          order.push(`move ${from} -> ${to}`);
        }),
        commitAndPush: vi.fn(async () => {
          order.push("push");
          return { pushed: true, detail: "auf dev gepusht" };
        }),
      }),
    );
    expect(d.kind).toBe("error");
    expect(order).toEqual([
      "move delivery/bugs/ready/bug-001.md -> delivery/bugs/in-progress/bug-001.md",
      // req-036: Erst die fertigen Etappen sichern — danach erst wird
      // verworfen. Der Push dieser Etappen laeuft ueber pushStages, nicht ueber
      // commitAndPush, und taucht deshalb hier nicht als "push" auf.
      "discard",
      // everything the failed attempt left behind goes first — the commit must
      // carry the move and nothing else
      "discard",
      "move delivery/bugs/ready/bug-001.md -> delivery/bugs/failed/bug-001.md",
      "push",
    ]);
  });

  it("the run log says where the .md went", async () => {
    const d = await executeStep(repo, bug, [], failingDeps());
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("Timeout"); // the original failure stays
    expect(d.message).toContain("bug-001.md nach failed/ verschoben");
    expect(d.message).toContain("auf dev gepusht");
  });

  it("a push that fails is reported, but stays one 'error' step", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      failingDeps({
        commitAndPush: vi.fn(async () => ({
          pushed: false,
          detail: "push failed: keine Rechte",
        })),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("push failed: keine Rechte");
  });

  it("a move that fails never hides the original error", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      failingDeps({
        moveMd: vi.fn(async (_dir: string, _from: string, to: string) => {
          if (to.includes("/failed/")) throw new Error("weg");
        }),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("Timeout");
    expect(d.message).toContain("konnte nicht nach failed/ verschoben werden");
  });

  it("a recurring type has no .md to park and pushes nothing", async () => {
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const discardChanges = vi.fn(async (_dir: string) => {});
    const d = await executeStep(
      repo,
      review,
      [],
      deps({ runClaude: timeout(), commitAndPush, discardChanges }),
    );
    expect(d.kind).toBe("error");
    expect(commitAndPush).not.toHaveBeenCalled();
    expect(discardChanges).not.toHaveBeenCalled();
  });

  it("a successful step discards nothing — its work is what gets committed", async () => {
    const discardChanges = vi.fn(async (_dir: string) => {});
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        discardChanges,
      }),
    );
    expect(d.kind).toBe("success");
    expect(discardChanges).not.toHaveBeenCalled();
  });
});

// req-038: a connection abort (to the KI provider or to GitHub) is not a
// failure of the package — same shape as a rate limit (req-029) or an expired
// login (bug-019), but the pause is short and the counter of consecutive
// aborts for the SAME package must survive a worker restart.
describe("executeStep — Netzabbruch (req-038)", () => {
  const networkAbort = () =>
    vi.fn(async () => ({
      ok: false,
      summary: "API Error: Connection closed mid-response",
      report: "",
    }));

  it("AC: three consecutive network aborts for the same package all stay network-abort, none parked", async () => {
    const moveMd = vi.fn(async () => {});
    const counts = networkAbortCountsFake();
    for (let i = 1; i <= 3; i++) {
      const d = await executeStep(
        repo,
        bug,
        [],
        deps({
          listReady: folders({ ready: ["bug-001.md"] }),
          runClaude: networkAbort(),
          moveMd,
          getNetworkAbortCounts: counts.get,
          setNetworkAbortCounts: counts.set,
        }),
      );
      expect(d.kind).toBe("network-abort");
      expect(await counts.get()).toEqual({
        [networkAbortKey("appbaua", "bug-001.md")]: i,
      });
    }
    expect(moveMd).not.toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
  });

  it("AC: the 4th consecutive network abort for the same package parks it and names the attempt count", async () => {
    const moveMd = vi.fn(async () => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const counts = networkAbortCountsFake({
      [networkAbortKey("appbaua", "bug-001.md")]: NETWORK_ABORT_MAX_ATTEMPTS,
    });
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: networkAbort(),
        moveMd,
        commitAndPush,
        getNetworkAbortCounts: counts.get,
        setNetworkAbortCounts: counts.set,
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
    expect(commitAndPush).toHaveBeenCalled();
    expect(d.message).toContain(NETWORK_ABORT_MESSAGE);
    expect(d.message).toContain(String(NETWORK_ABORT_MAX_ATTEMPTS + 1));
    // The counter is cleared once the package is parked — a later resubmission
    // starts fresh instead of inheriting this run's count.
    expect(await counts.get()).toEqual({});
  });

  it("AC: the counter is per package — a different .md starts fresh", async () => {
    const counts = networkAbortCountsFake({
      [networkAbortKey("appbaua", "bug-001.md")]: NETWORK_ABORT_MAX_ATTEMPTS,
    });
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-002.md"] }),
        runClaude: networkAbort(),
        getNetworkAbortCounts: counts.get,
        setNetworkAbortCounts: counts.set,
      }),
    );
    expect(d.kind).toBe("network-abort"); // not parked — bug-002 never aborted before
    expect(await counts.get()).toEqual({
      [networkAbortKey("appbaua", "bug-001.md")]: NETWORK_ABORT_MAX_ATTEMPTS,
      [networkAbortKey("appbaua", "bug-002.md")]: 1,
    });
  });

  it("AC: a package that later succeeds lands in done/ with its attempt counter reset", async () => {
    const moveMd = vi.fn(async () => {});
    const counts = networkAbortCountsFake({
      [networkAbortKey("appbaua", "bug-001.md")]: 2,
    });
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: vi.fn(async () => ({ ok: true, summary: "erledigt", report: "" })),
        moveMd,
        getNetworkAbortCounts: counts.get,
        setNetworkAbortCounts: counts.set,
      }),
    );
    expect(d.kind).toBe("success");
    expect(moveMd).toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/bugs/in-progress/bug-001.md",
      "delivery/bugs/done/bug-001.md",
    );
    expect(await counts.get()).toEqual({});
  });

  it("a network abort on a recurring task pauses without touching any package counter", async () => {
    const counts = networkAbortCountsFake();
    const d = await executeStep(
      repo,
      review,
      [],
      deps({
        runClaude: networkAbort(),
        getNetworkAbortCounts: counts.get,
        setNetworkAbortCounts: counts.set,
      }),
    );
    expect(d.kind).toBe("network-abort");
    expect(counts.set).not.toHaveBeenCalled();
  });
});

// req-011: the Ideen task. Once per repo and calendar day, Claude proposes
// exactly one new idea as a file in delivery/idea/. Whether it did is read off
// the folder, not off its answer.
describe("executeStep — Ideen-Task (req-011)", () => {
  /**
   * Fake for the idea folder: the listing before the Claude run and the one
   * after it. The step reads that difference to decide what happened.
   */
  function ideaFolder(before: string[], after: string[]) {
    let calls = 0;
    return vi.fn(async (_dir: string, rel: string) => {
      if (rel !== "delivery/idea") return [];
      calls += 1;
      return calls === 1 ? before : after;
    });
  }

  /** Claude run that writes one new idea file into the working copy. */
  function proposes(before: string[], name: string) {
    return ideaFolder(before, [...before, name]);
  }

  it("AC: a new idea file is created and pushed on dev", async () => {
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf dev gepusht",
    }));
    const d = await executeStep(
      repo,
      ideen,
      [],
      deps({ listReady: proposes([], "dark-mode.md"), commitAndPush }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("dark-mode.md");
    expect(d.message).toContain("auf dev gepusht");
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: neue Idee dark-mode.md",
      "tok",
      ON(),
    );
  });

  it("AC: a second run on the same calendar day is skipped", async () => {
    const ranToday: RunLogEntry[] = [
      {
        id: 1,
        startedAt: new Date(2026, 6, 24, 9, 0).toISOString(),
        endedAt: new Date(2026, 6, 24, 9, 5).toISOString(),
        repo: "appbaua",
        taskType: "Ideen",
        status: "success",
        message: "Neue Idee: dark-mode.md — auf dev gepusht",
      },
    ];
    const prepareRepo = vi.fn(async () => PREPARED);
    const d = await executeStep(repo, ideen, ranToday, deps({ prepareRepo }));
    expect(d.kind).toBe("skip");
    expect(prepareRepo).not.toHaveBeenCalled(); // skipped before cloning
  });

  it("a run for another repo does not use up this repo's day", async () => {
    const ranElsewhere: RunLogEntry[] = [
      {
        id: 1,
        startedAt: new Date(2026, 6, 24, 9, 0).toISOString(),
        endedAt: new Date(2026, 6, 24, 9, 5).toISOString(),
        repo: "anderes-repo",
        taskType: "Ideen",
        status: "success",
        message: "",
      },
    ];
    const d = await executeStep(
      repo,
      ideen,
      ranElsewhere,
      deps({ listReady: proposes([], "dark-mode.md") }),
    );
    expect(d.kind).toBe("success");
  });

  it("AC: the existing and the implemented ideas plus the direction reach Claude", async () => {
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: "vorgeschlagen", report: "" };
    });
    await executeStep(
      repo,
      ideen,
      [],
      deps({ listReady: proposes(["csv-export.md"], "dark-mode.md"), runClaude }),
    );
    expect(seenPrompt).toContain("delivery/idea/");
    expect(seenPrompt).toContain("delivery/idea/done/");
    expect(seenPrompt).toContain("delivery/idea-direction.md");
    expect(seenPrompt).toContain("Dublette");
  });

  it("AC: no new idea -> nothing is committed and the log says so", async () => {
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const discardChanges = vi.fn(async (_dir: string) => {});
    const d = await executeStep(
      repo,
      ideen,
      [],
      deps({
        listReady: ideaFolder(["csv-export.md"], ["csv-export.md"]),
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "keine neue Idee gefunden",
          report: "",
        })),
        commitAndPush,
        discardChanges,
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe("keine neue Idee gefunden");
    expect(commitAndPush).not.toHaveBeenCalled();
    expect(discardChanges).toHaveBeenCalledWith("/work/appbaua"); // nothing half-done reaches dev
  });

  it("AC: an empty-handed run still uses up the day", async () => {
    // "keine neue Idee gefunden" is a success, so ranTodayForRepo sees it and
    // the next pass of the same day skips.
    const empty = await executeStep(
      repo,
      ideen,
      [],
      deps({ listReady: ideaFolder([], []) }),
    );
    expect(empty.kind).toBe("success");
    if (empty.kind !== "success") return;
    const log: RunLogEntry[] = [
      {
        id: 1,
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
        repo: "appbaua",
        taskType: "Ideen",
        status: "success",
        message: empty.message,
      },
    ];
    expect((await executeStep(repo, ideen, log, deps())).kind).toBe("skip");
  });

  it("an overwritten existing idea does not count as a new one", async () => {
    // Rewriting csv-export.md leaves the folder unchanged — no proposal.
    const d = await executeStep(
      repo,
      ideen,
      [],
      deps({ listReady: ideaFolder(["csv-export.md"], ["csv-export.md"]) }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe("keine neue Idee gefunden");
  });

  it("files no review report — the idea file is the result (req-010 stays untouched)", async () => {
    const writeRepoFile = writerFake();
    await executeStep(
      repo,
      ideen,
      [],
      deps({
        listReady: proposes([], "dark-mode.md"),
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "vorgeschlagen",
          report: "# Ein langer Bericht",
        })),
        writeRepoFile,
      }),
    );
    expect(writeRepoFile).not.toHaveBeenCalled();
  });

  it("claims no .md — the Ideen task has no work-item queue", async () => {
    const moveMd = vi.fn(async () => {});
    const setCurrentMd = vi.fn(async (_md: string | null) => {});
    await executeStep(
      repo,
      ideen,
      [],
      deps({ listReady: proposes([], "dark-mode.md"), moveMd, setCurrentMd }),
    );
    expect(moveMd).not.toHaveBeenCalled();
    expect(setCurrentMd).not.toHaveBeenCalled();
  });

  it("a failed Claude run stays an error and commits nothing", async () => {
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const d = await executeStep(
      repo,
      ideen,
      [],
      deps({
        listReady: proposes([], "dark-mode.md"),
        runClaude: vi.fn(async () => ({ ok: false, summary: "Timeout", report: "" })),
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("Timeout");
    expect(commitAndPush).not.toHaveBeenCalled();
  });

  it("a push that fails is an error since req-020, not a quiet success", async () => {
    const d = await executeStep(
      repo,
      ideen,
      [],
      deps({
        listReady: proposes([], "dark-mode.md"),
        commitAndPush: vi.fn(async () => ({
          pushed: false,
          detail: "push failed: keine Rechte",
        })),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("push failed: keine Rechte");
  });
});

// req-057: whenever the Ideen task proposes a new idea, the same Verlauf entry
// reminds of the repo's open ideas older than 30 days. `now` is 2026-07-24.
describe("executeStep — Erinnerung an alte Ideen (req-057)", () => {
  /** Idea markdown as the Ideen prompt asks for it: frontmatter with titel + datum. */
  const ideaMd = (titel: string, datum: string) =>
    ["---", `titel: "${titel}"`, `datum: ${datum}`, "---", "", "## Problem/Nutzen"].join("\n");

  /**
   * A repo whose idea folder holds `open` (file -> markdown) before the run and
   * additionally `new-idea.md` (dated today) after it.
   */
  function repoWithIdeas(open: Record<string, string>) {
    const files = { ...open, "new-idea.md": ideaMd("Neu", "2026-07-24") };
    let calls = 0;
    const listReady = vi.fn(async (_dir: string, rel: string) => {
      if (rel !== "delivery/idea") return [];
      calls += 1;
      const before = ["done", ...Object.keys(open)];
      return calls === 1 ? before : [...before, "new-idea.md"];
    });
    const readRepoFile = vi.fn(async (_dir: string, rel: string) => {
      const name = rel.replace(/^delivery\/idea\//, "");
      return rel.startsWith("delivery/idea/") && name in files
        ? files[name as keyof typeof files]
        : null;
    });
    return { listReady, readRepoFile };
  }

  const OLD = {
    "csv-export.md": ideaMd("CSV-Export", "2026-05-01"), // 84 Tage
    "dark-mode.md": ideaMd("Dark Mode", "2026-06-01"), // 53 Tage
    "suche.md": ideaMd("Volltextsuche", "2026-06-20"), // 34 Tage
    "jung.md": ideaMd("Jung", "2026-07-10"), // 14 Tage
  };

  it("AC: names the three oldest ideas older than 30 days, by name", async () => {
    const d = await executeStep(repo, ideen, [], deps(repoWithIdeas(OLD)));
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("Neue Idee: new-idea.md — auf dev gepusht — Erinnerung:");
    expect(d.message).toContain("„CSV-Export“");
    expect(d.message).toContain("„Dark Mode“");
    expect(d.message).toContain("„Volltextsuche“");
    expect(d.message).not.toContain("Jung");
    expect(d.message).not.toContain("„Neu“");
  });

  it("AC: every named idea says how old it is", async () => {
    const d = await executeStep(repo, ideen, [], deps(repoWithIdeas(OLD)));
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("csv-export.md, 84 Tage alt");
    expect(d.message).toContain("dark-mode.md, 53 Tage alt");
    expect(d.message).toContain("suche.md, 34 Tage alt");
  });

  it("AC: 12 ideas older than 30 days -> three by name and the number 12", async () => {
    const open: Record<string, string> = {};
    for (let n = 1; n <= 12; n++) {
      open[`idee-${String(n).padStart(2, "0")}.md`] = ideaMd(
        `Idee ${n}`,
        `2026-05-${String(n).padStart(2, "0")}`,
      );
    }
    const d = await executeStep(repo, ideen, [], deps(repoWithIdeas(open)));
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("12 offene Ideen liegen länger als 30 Tage");
    const named = d.message.match(/„[^“]+“/g) ?? [];
    expect(named).toEqual(["„Idee 1“", "„Idee 2“", "„Idee 3“"]);
  });

  it("AC: all open ideas younger than 30 days -> no reminder at all", async () => {
    const d = await executeStep(
      repo,
      ideen,
      [],
      deps(repoWithIdeas({ "jung.md": ideaMd("Jung", "2026-07-10") })),
    );
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toBe("Neue Idee: new-idea.md — auf dev gepusht");
  });

  it("the age comes from the idea's datum, not from the file", async () => {
    // A freshly cloned file without datum has no age to remind of.
    const d = await executeStep(
      repo,
      ideen,
      [],
      deps(repoWithIdeas({ "ohne-datum.md": "# Alte Idee ohne Frontmatter" })),
    );
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).not.toContain("Erinnerung");
  });

  /** The same repo on another day, sharing one memory of what was named. */
  function onDay(day: Date, mentions: ReturnType<typeof ideaMentionsFake>) {
    return deps({
      ...repoWithIdeas(OLD),
      now: () => day,
      getIdeaMentions: mentions.get,
      setIdeaMentions: mentions.set,
    });
  }

  it("AC: an idea named today is NOT named again tomorrow", async () => {
    const mentions = ideaMentionsFake();
    const today = await executeStep(repo, ideen, [], onDay(now, mentions));
    if (today.kind !== "success") throw new Error(today.kind);
    expect(today.message).toContain("„CSV-Export“");

    const tomorrow = new Date(2026, 6, 25, 15, 0);
    const next = await executeStep(repo, ideen, [], onDay(tomorrow, mentions));
    if (next.kind !== "success") throw new Error(next.kind);
    expect(next.message).not.toContain("Erinnerung");
    expect(next.message).not.toContain("CSV-Export");
  });

  it("AC: an idea named 31 days ago and still open is named again", async () => {
    const mentions = ideaMentionsFake({
      "appbaua::csv-export.md": new Date(2026, 5, 23, 15, 0).toISOString(), // 31 Tage
      "appbaua::dark-mode.md": new Date(2026, 6, 20, 15, 0).toISOString(), // 4 Tage
    });
    const d = await executeStep(repo, ideen, [], onDay(now, mentions));
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("„CSV-Export“ (csv-export.md, 84 Tage alt)");
    expect(d.message).not.toContain("Dark Mode");
    expect(d.message).toContain("„Volltextsuche“");
    // The count still says how many are due, resting ones included.
    expect(d.message).toContain("3 offene Ideen liegen länger als 30 Tage");
  });

  it("remembers what it named, per repo, with today's date", async () => {
    const mentions = ideaMentionsFake();
    await executeStep(repo, ideen, [], onDay(now, mentions));
    const saved = mentions.set.mock.calls.at(-1)![0];
    expect(Object.keys(saved).sort()).toEqual([
      "appbaua::csv-export.md",
      "appbaua::dark-mode.md",
      "appbaua::suche.md",
    ]);
    expect(saved["appbaua::csv-export.md"]).toBe(now.toISOString());
  });

  it("a memory that cannot be read or written costs no proposal", async () => {
    const d = await executeStep(
      repo,
      ideen,
      [],
      deps({
        ...repoWithIdeas(OLD),
        getIdeaMentions: vi.fn(async () => {
          throw new Error("db weg");
        }),
        setIdeaMentions: vi.fn(async () => {
          throw new Error("db weg");
        }),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("„CSV-Export“");
  });

  it("AC: after reminding, no idea in the repo was moved, changed or deleted", async () => {
    const moveMd = vi.fn(async () => {});
    const writeRepoFile = writerFake();
    const discardChanges = vi.fn(async (_dir: string) => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const folder = repoWithIdeas(OLD);
    const d = await executeStep(
      repo,
      ideen,
      [],
      deps({ ...folder, moveMd, writeRepoFile, discardChanges, commitAndPush }),
    );
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("Erinnerung");
    expect(moveMd).not.toHaveBeenCalled();
    expect(writeRepoFile).not.toHaveBeenCalled();
    expect(discardChanges).not.toHaveBeenCalled();
    // The only commit is the proposal itself, made before the reminder reads.
    expect(commitAndPush).toHaveBeenCalledTimes(1);
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: neue Idee new-idea.md",
      "tok",
      ON(),
    );
    // The old ideas were only read.
    const read = folder.readRepoFile.mock.calls.map((c) => c[1]);
    expect(read).toEqual(
      expect.arrayContaining(Object.keys(OLD).map((f) => `delivery/idea/${f}`)),
    );
  });

  it("no reminder when no new idea was proposed", async () => {
    const { readRepoFile } = repoWithIdeas(OLD);
    const listReady = vi.fn(async (_dir: string, rel: string) =>
      rel === "delivery/idea" ? Object.keys(OLD) : [],
    );
    const d = await executeStep(repo, ideen, [], deps({ listReady, readRepoFile }));
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toBe("keine neue Idee gefunden");
  });
});

// req-047: the Selbstauftrag task. Once per repo and calendar day, Claude
// proposes exactly one new Requirement straight into
// delivery/requirements/ready/ — same mechanics as the Ideen task (req-011):
// whether it happened is read off the folder, not off Claude's answer.
describe("executeStep — Selbstauftrag-Task (req-047)", () => {
  const SELF_ASSIGN_READY = "delivery/requirements/ready";

  /**
   * Fake for the ready/ folder: the listing before the Claude run and the
   * one after it, same trick as the Ideen task's fake.
   */
  function readyFolder(before: string[], after: string[]) {
    let calls = 0;
    return vi.fn(async (_dir: string, rel: string) => {
      if (rel !== SELF_ASSIGN_READY) return [];
      calls += 1;
      return calls === 1 ? before : after;
    });
  }

  /** Claude run that writes one new requirement file into the working copy. */
  function proposes(before: string[], name: string) {
    return readyFolder(before, [...before, name]);
  }

  it("AC: a new requirement file is created and pushed on dev", async () => {
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf dev gepusht",
    }));
    const d = await executeStep(
      repo,
      selbstauftrag,
      [],
      deps({
        listReady: proposes([], "req-050-dunkelmodus.md"),
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("req-050-dunkelmodus.md");
    expect(d.message).toContain("auf dev gepusht");
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: Selbstauftrag req-050-dunkelmodus.md",
      "tok",
      ON(),
    );
  });

  it("AC: a second run on the same calendar day is skipped", async () => {
    const ranToday: RunLogEntry[] = [
      {
        id: 1,
        startedAt: new Date(2026, 6, 24, 9, 0).toISOString(),
        endedAt: new Date(2026, 6, 24, 9, 5).toISOString(),
        repo: "appbaua",
        taskType: "Selbstauftrag",
        status: "success",
        message: "Selbstauftrag: req-050-dunkelmodus.md — auf dev gepusht",
      },
    ];
    const prepareRepo = vi.fn(async () => PREPARED);
    const d = await executeStep(repo, selbstauftrag, ranToday, deps({ prepareRepo }));
    expect(d.kind).toBe("skip");
    expect(prepareRepo).not.toHaveBeenCalled(); // skipped before cloning
  });

  it("AC: no new requirement -> nothing is committed and the log says so", async () => {
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const discardChanges = vi.fn(async (_dir: string) => {});
    const d = await executeStep(
      repo,
      selbstauftrag,
      [],
      deps({
        listReady: readyFolder(["req-049-bestand.md"], ["req-049-bestand.md"]),
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "kein sinnvoller Selbstauftrag gefunden",
          report: "",
        })),
        commitAndPush,
        discardChanges,
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe("kein sinnvoller Selbstauftrag gefunden");
    expect(commitAndPush).not.toHaveBeenCalled();
    expect(discardChanges).toHaveBeenCalledWith("/work/appbaua"); // nothing half-done reaches dev
  });

  it("an empty-handed run still uses up the day", async () => {
    const empty = await executeStep(
      repo,
      selbstauftrag,
      [],
      deps({ listReady: readyFolder([], []) }),
    );
    expect(empty.kind).toBe("success");
    if (empty.kind !== "success") return;
    const log: RunLogEntry[] = [
      {
        id: 1,
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
        repo: "appbaua",
        taskType: "Selbstauftrag",
        status: "success",
        message: empty.message,
      },
    ];
    expect((await executeStep(repo, selbstauftrag, log, deps())).kind).toBe("skip");
  });

  it("AC: the vision, shipped work, feedback and open ideas reach Claude as sources", async () => {
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: "vorgeschlagen", report: "" };
    });
    await executeStep(
      repo,
      selbstauftrag,
      [],
      deps({ listReady: proposes([], "req-050-dunkelmodus.md"), runClaude }),
    );
    expect(seenPrompt).toContain("delivery/vision.md");
    expect(seenPrompt).toContain("delivery/requirements/done/");
    expect(seenPrompt).toContain("delivery/feedback/done/");
    expect(seenPrompt).toContain("delivery/idea/");
    expect(seenPrompt).toContain("Nicht-Ziele");
  });

  it("claims no .md — the Selbstauftrag task has no work-item queue", async () => {
    const moveMd = vi.fn(async () => {});
    const setCurrentMd = vi.fn(async (_md: string | null) => {});
    await executeStep(
      repo,
      selbstauftrag,
      [],
      deps({
        listReady: proposes([], "req-050-dunkelmodus.md"),
        moveMd,
        setCurrentMd,
      }),
    );
    expect(moveMd).not.toHaveBeenCalled();
    expect(setCurrentMd).not.toHaveBeenCalled();
  });

  it("files no review report — the requirement file is the result (req-010 stays untouched)", async () => {
    const writeRepoFile = writerFake();
    await executeStep(
      repo,
      selbstauftrag,
      [],
      deps({
        listReady: proposes([], "req-050-dunkelmodus.md"),
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "vorgeschlagen",
          report: "# Ein langer Bericht",
        })),
        writeRepoFile,
      }),
    );
    expect(writeRepoFile).not.toHaveBeenCalled();
  });
});

// req-014: the Security task. Once per repo and calendar day it checks the repo
// against delivery/security.md, changes nothing, and files a report in
// delivery/security/ — but only when it found something.
describe("executeStep — Security-Task (req-014)", () => {
  const FINDINGS = [
    "## Zusammenfassung",
    "",
    "Zwei Abweichungen von den Vorgaben.",
    "",
    "### 1. Port 3000 von außen erreichbar (Schweregrad: hoch)",
    "",
    "Empfehlung: Firewall-Regel auf das WLAN begrenzen. Live verifiziert.",
  ].join("\n");
  const REPORT_FILE = "delivery/security/2026-07-24-security-appbaua-282a765.md";

  /** A check that came back with findings. */
  function found(over: Partial<ExecuteDeps> = {}): Partial<ExecuteDeps> {
    return deps({
      runClaude: vi.fn(async () => ({
        ok: true,
        summary: "2 Findings",
        report: FINDINGS,
      })),
      ...over,
    });
  }

  it("AC: a finding lands as a new file in delivery/security/ and is pushed on dev", async () => {
    const writeRepoFile = writerFake();
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf dev gepusht",
    }));
    const d = await executeStep(
      repo,
      security,
      [],
      found({ writeRepoFile, commitAndPush }),
    );
    expect(d.kind).toBe("success");
    expect(writeRepoFile).toHaveBeenCalledTimes(1);
    const [dir, rel, content] = writeRepoFile.mock.calls[0];
    expect(dir).toBe("/work/appbaua");
    expect(rel).toBe(REPORT_FILE);
    expect(content).toContain(FINDINGS); // summary + findings verbatim
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: Security-Bericht abgelegt",
      "tok",
      ON(),
    );
    if (d.kind !== "success") return;
    expect(d.message).toContain("auf dev gepusht");
    expect(d.message).toContain(REPORT_FILE); // findable from the Verlauf
  });

  it("AC: the filename names type, date and repo", async () => {
    const writeRepoFile = writerFake();
    await executeStep(repo, security, [], found({ writeRepoFile }));
    const rel = writeRepoFile.mock.calls[0][1];
    expect(rel).toContain("security"); // Typ
    expect(rel).toContain("2026-07-24"); // Datum
    expect(rel).toContain("appbaua"); // Repo
  });

  it("AC: a second run on the same calendar day is skipped", async () => {
    const ranToday: RunLogEntry[] = [
      {
        id: 1,
        startedAt: new Date(2026, 6, 24, 9, 0).toISOString(),
        endedAt: new Date(2026, 6, 24, 9, 20).toISOString(),
        repo: "appbaua",
        taskType: "Security",
        status: "success",
        message: "Security-Check ok",
      },
    ];
    const prepareRepo = vi.fn(async () => PREPARED);
    const d = await executeStep(repo, security, ranToday, deps({ prepareRepo }));
    expect(d.kind).toBe("skip");
    expect(prepareRepo).not.toHaveBeenCalled(); // skipped before cloning
  });

  it("AC: no finding -> no report file, and the log says 'Security-Check ok'", async () => {
    const writeRepoFile = writerFake();
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const d = await executeStep(
      repo,
      security,
      [],
      deps({
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "Security-Check ok",
          report: "Security-Check ok",
        })),
        writeRepoFile,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe("Security-Check ok");
    expect(writeRepoFile).not.toHaveBeenCalled();
    expect(commitAndPush).not.toHaveBeenCalled();
  });

  it("AC: the security policy of the repo reaches the check", async () => {
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: "ok", report: "Security-Check ok" };
    });
    await executeStep(repo, security, [], deps({ runClaude }));
    expect(seenPrompt).toContain("delivery/security.md");
    expect(seenPrompt).toContain("Zugriff & Erreichbarkeit");
    expect(seenPrompt).toContain("keine repo-spezifische Vorgabe vorlag");
  });

  it("changes no code: everything the run touched is dropped before the report", async () => {
    const order: string[] = [];
    await executeStep(
      repo,
      security,
      [],
      found({
        discardChanges: vi.fn(async (_dir: string) => {
          order.push("discard");
        }),
        writeRepoFile: vi.fn(async (_d: string, _r: string, _c: string) => {
          order.push("write");
        }),
        commitAndPush: vi.fn(async () => {
          order.push("push");
          return { pushed: true, detail: "auf dev gepusht" };
        }),
      }),
    );
    expect(order).toEqual(["discard", "write", "push"]);
  });

  it("an empty-handed check still uses up the day", async () => {
    const clean = await executeStep(repo, security, [], deps());
    expect(clean.kind).toBe("success");
    if (clean.kind !== "success") return;
    const log: RunLogEntry[] = [
      {
        id: 1,
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
        repo: "appbaua",
        taskType: "Security",
        status: "success",
        message: clean.message,
      },
    ];
    expect((await executeStep(repo, security, log, deps())).kind).toBe("skip");
  });

  it("files nothing under delivery/reviews/ — Security has its own folder", async () => {
    const writeRepoFile = writerFake();
    await executeStep(repo, security, [], found({ writeRepoFile }));
    expect(writeRepoFile.mock.calls[0][1]).not.toContain("delivery/reviews");
  });

  it("claims no .md — the Security task has no work-item queue", async () => {
    const listReady = folders();
    const moveMd = vi.fn(async () => {});
    const setCurrentMd = vi.fn(async (_md: string | null) => {});
    await executeStep(
      repo,
      security,
      [],
      found({ listReady, moveMd, setCurrentMd }),
    );
    expect(listReady).not.toHaveBeenCalled();
    expect(moveMd).not.toHaveBeenCalled();
    expect(setCurrentMd).not.toHaveBeenCalled();
  });

  it("a failed Claude run stays an error and files nothing", async () => {
    const writeRepoFile = writerFake();
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const d = await executeStep(
      repo,
      security,
      [],
      deps({
        runClaude: vi.fn(async () => ({
          ok: false,
          summary: "Timeout",
          report: "",
        })),
        writeRepoFile,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("Timeout");
    expect(writeRepoFile).not.toHaveBeenCalled();
    expect(commitAndPush).not.toHaveBeenCalled();
  });

  it("a failing write never turns a clean run into an error", async () => {
    const d = await executeStep(
      repo,
      security,
      [],
      found({
        writeRepoFile: vi.fn(async () => {
          throw new Error("Platte voll");
        }),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).not.toContain("Bericht:");
  });

  it("the log keeps the short message, not the whole report", async () => {
    const long = `${"x".repeat(5000)}\nFazit: 2 Findings.`;
    const d = await executeStep(
      repo,
      security,
      [],
      found({
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "Fazit: 2 Findings.",
          report: long,
        })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).not.toContain(long);
    expect(d.message.length).toBeLessThan(500);
  });
});

// req-043: the Feedback task. A ready/in-progress/done/failed queue like
// Bug/Requirement, but the .md is freeform text that names no task — Claude
// decides on its own what, if anything, it becomes, and it never changes
// application code.
describe("executeStep — Feedback-Task (req-043)", () => {
  it("AC: empty ready/ -> skip (no Verlauf entry)", async () => {
    const d = await executeStep(repo, feedback, [], deps({ listReady: folders() }));
    expect(d.kind).toBe("skip");
  });

  it("AC: claims the oldest feedback into in-progress/", async () => {
    const moveMd = vi.fn(async () => {});
    const setCurrentMd = vi.fn(async (_md: string | null) => {});
    await executeStep(
      repo,
      feedback,
      [],
      deps({
        listReady: folders({ ready: ["fb-002-b.md", "fb-001-farben.md"] }),
        moveMd,
        setCurrentMd,
      }),
    );
    expect(moveMd).toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/feedback/ready/fb-001-farben.md",
      "delivery/feedback/in-progress/fb-001-farben.md",
    );
    expect(setCurrentMd).toHaveBeenCalledWith("fb-001-farben.md");
  });

  it("AC: a processed feedback is moved to done/ and pushed", async () => {
    const moveMd = vi.fn(async () => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const d = await executeStep(
      repo,
      feedback,
      [],
      deps({
        listReady: folders({ ready: ["fb-001-farben.md"] }),
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "Requirement req-050-dunkelmodus.md angelegt",
          report: "",
        })),
        moveMd,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("success");
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/feedback/in-progress/fb-001-farben.md",
      "delivery/feedback/done/fb-001-farben.md",
    );
    expect(commitAndPush).toHaveBeenCalled();
  });

  it("AC: the Verlauf names the feedback file and what became of it", async () => {
    const d = await executeStep(
      repo,
      feedback,
      [],
      deps({
        listReady: folders({ ready: ["fb-001-farben.md"] }),
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "Bug bug-030-startseite-unruhig.md angelegt",
          report: "",
        })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.md).toBe("fb-001-farben.md"); // req-015: names the file
    expect(d.message).toContain("Bug bug-030-startseite-unruhig.md angelegt");
  });

  it("AC: a feedback without consequence still files normally", async () => {
    const d = await executeStep(
      repo,
      feedback,
      [],
      deps({
        listReady: folders({ ready: ["fb-001-farben.md"] }),
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: NO_FEEDBACK_ACTION_MESSAGE,
          report: "",
        })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(NO_FEEDBACK_ACTION_MESSAGE);
  });

  it("AC: changes no code — skips the test gate entirely, even when it would be red", async () => {
    const runTestGate = vi.fn(async () => red("2 Tests rot"));
    const d = await executeStep(
      repo,
      feedback,
      [],
      deps({
        listReady: folders({ ready: ["fb-001-farben.md"] }),
        runTestGate,
      }),
    );
    expect(d.kind).toBe("success"); // a red suite elsewhere must not block Feedback
    expect(runTestGate).not.toHaveBeenCalled();
  });

  it("AC: the prompt forbids code changes and names the destinations Claude may use", async () => {
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: NO_FEEDBACK_ACTION_MESSAGE, report: "" };
    });
    await executeStep(
      repo,
      feedback,
      [],
      deps({ listReady: folders({ ready: ["fb-001-farben.md"] }), runClaude }),
    );
    expect(seenPrompt).toContain("delivery/feedback/in-progress/fb-001-farben.md");
    expect(seenPrompt).toContain("delivery/requirements/ready/");
    expect(seenPrompt).toContain("delivery/bugs/ready/");
    expect(seenPrompt).toContain("KEINEN Code");
  });

  it("a failed Claude run parks the feedback under failed/, like a bug", async () => {
    const moveMd = vi.fn(async () => {});
    const d = await executeStep(
      repo,
      feedback,
      [],
      deps({
        listReady: folders({ ready: ["fb-001-farben.md"] }),
        runClaude: vi.fn(async () => ({ ok: false, summary: "Timeout", report: "" })),
        moveMd,
      }),
    );
    expect(d.kind).toBe("error");
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/feedback/ready/fb-001-farben.md",
      "delivery/feedback/failed/fb-001-farben.md",
    );
  });

  it("a queue with files waiting is never skipped as 'already ran today'", async () => {
    const ranToday: RunLogEntry[] = [
      {
        id: 1,
        startedAt: new Date(2026, 6, 24, 9, 0).toISOString(),
        endedAt: new Date(2026, 6, 24, 9, 0).toISOString(),
        repo: "appbaua",
        taskType: "Feedback",
        status: "success",
        message: "ok",
      },
    ];
    const d = await executeStep(
      repo,
      feedback,
      ranToday,
      deps({ listReady: folders({ ready: ["fb-001-farben.md"] }) }),
    );
    expect(d.kind).not.toBe("skip");
  });
});

// req-016: the Doku task. Once per repo and calendar day it updates the
// multi-page user documentation under site/user-docs/ and pushes it on dev —
// but only when the repo points it at a design template that is really there.
describe("executeStep — Doku-Task (req-016)", () => {
  /** A doc-site.md whose Design-Vorlage section names no usable location. */
  const NO_DESIGN_MD = "# Doku-Site-Vorgaben\n\n## Deploy-Ziele\n\n- dev: beelink\n";

  it("AC: the docs are written under site/user-docs/ and pushed on dev", async () => {
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf dev gepusht",
    }));
    const d = await executeStep(repo, doku, [], deps({ commitAndPush }));
    expect(d.kind).toBe("success");
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: Doku aktualisiert",
      "tok",
      ON(),
    );
    if (d.kind !== "success") return;
    expect(d.message).toContain("auf dev gepusht");
    expect(d.message).toContain(USER_DOCS_DIR);
  });

  it("AC: no design template -> nothing happens and the Verlauf says why", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        readRepoFile: vi.fn(async () => null), // no delivery/doc-site.md at all
        runClaude,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe(NO_DESIGN_MESSAGE);
    expect(runClaude).not.toHaveBeenCalled(); // not even an hour of Claude
    expect(commitAndPush).not.toHaveBeenCalled();
  });

  it("a doc-site.md that names no location is no design template either", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({ readRepoFile: vi.fn(async () => NO_DESIGN_MD), runClaude }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe(NO_DESIGN_MESSAGE);
    expect(runClaude).not.toHaveBeenCalled();
  });

  it("a location that is not in the repo is no design template either", async () => {
    // doc-site.md points at delivery/doc-design/, but nobody uploaded it.
    const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
    const repoPathExists = vi.fn(async (_dir: string, _rel: string) => false);
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({ repoPathExists, runClaude }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe(NO_DESIGN_MESSAGE);
    expect(repoPathExists).toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/doc-design",
    );
    expect(runClaude).not.toHaveBeenCalled();
  });

  it("AC: a second run on the same calendar day is skipped", async () => {
    const ranToday: RunLogEntry[] = [
      {
        id: 1,
        startedAt: new Date(2026, 6, 24, 9, 0).toISOString(),
        endedAt: new Date(2026, 6, 24, 10, 0).toISOString(),
        repo: "appbaua",
        taskType: "Doku",
        status: "success",
        message: "Doku aktualisiert",
      },
    ];
    const prepareRepo = vi.fn(async () => PREPARED);
    const d = await executeStep(repo, doku, ranToday, deps({ prepareRepo }));
    expect(d.kind).toBe("skip");
    expect(prepareRepo).not.toHaveBeenCalled(); // skipped before cloning
  });

  it("a run without a template still uses up the day", async () => {
    // Otherwise every pass of the day would clone the repo again just to find
    // out that there is still no design template.
    const none = await executeStep(
      repo,
      doku,
      [],
      deps({ readRepoFile: vi.fn(async () => null) }),
    );
    expect(none.kind).toBe("success");
    if (none.kind !== "success") return;
    const log: RunLogEntry[] = [
      {
        id: 1,
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
        repo: "appbaua",
        taskType: "Doku",
        status: "success",
        message: none.message,
      },
    ];
    expect((await executeStep(repo, doku, log, deps())).kind).toBe("skip");
  });

  it("AC: the design template, the docs folder and the done requirements reach Claude", async () => {
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: "Doku aktualisiert", report: "" };
    });
    await executeStep(repo, doku, [], deps({ runClaude }));
    expect(seenPrompt).toContain("delivery/doc-design/"); // from doc-site.md
    expect(seenPrompt).toContain("delivery/doc-site.md");
    expect(seenPrompt).toContain("site/user-docs/");
    expect(seenPrompt).toContain("delivery/requirements/done/");
  });

  it("AC: the update is incremental — unchanged pages stay as they are", async () => {
    // Nothing in the worker can rebuild-proof the pages; the prompt is the only
    // place that can rule a full rebuild out, so that is what is checked.
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: "ergänzt", report: "" };
    });
    await executeStep(repo, doku, [], deps({ runClaude }));
    expect(seenPrompt).toContain("INKREMENTELL");
    expect(seenPrompt).toContain("NICHT bei jedem Lauf neu");
  });

  it("a run that changed nothing is a normal day, not a failure", async () => {
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        commitAndPush: vi.fn(async () => ({
          pushed: false,
          detail: NO_CHANGES_DETAIL,
        })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe(DOC_UNCHANGED_MESSAGE);
  });

  it("a push that fails is an error since req-020, not a quiet success", async () => {
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        commitAndPush: vi.fn(async () => ({
          pushed: false,
          detail: "push failed: keine Rechte",
        })),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("push failed: keine Rechte");
    expect(d.message).not.toBe(DOC_UNCHANGED_MESSAGE);
  });

  it("files no report — the pages are the result (delivery/reviews stays empty)", async () => {
    const writeRepoFile = writerFake();
    await executeStep(
      repo,
      doku,
      [],
      deps({
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "Doku aktualisiert",
          report: "# Ein langer Bericht",
        })),
        writeRepoFile,
      }),
    );
    expect(writeRepoFile).not.toHaveBeenCalled();
  });

  it("claims no .md — the Doku task has no work-item queue", async () => {
    const listReady = folders();
    const moveMd = vi.fn(async () => {});
    const setCurrentMd = vi.fn(async (_md: string | null) => {});
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({ listReady, moveMd, setCurrentMd }),
    );
    expect(d.kind).toBe("success");
    expect(listReady).not.toHaveBeenCalled();
    expect(moveMd).not.toHaveBeenCalled();
    expect(setCurrentMd).not.toHaveBeenCalled();
  });

  it("a failed Claude run stays an error and pushes nothing", async () => {
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        runClaude: vi.fn(async () => ({ ok: false, summary: "Timeout", report: "" })),
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("Timeout");
    expect(commitAndPush).not.toHaveBeenCalled();
  });

  it("an unreadable doc-site.md is treated as 'no template', not as a crash", async () => {
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        readRepoFile: vi.fn(async () => {
          throw new Error("Platte weg");
        }),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe(NO_DESIGN_MESSAGE);
  });

  it("the log keeps the short message, not Claude's whole answer", async () => {
    const long = `${"x".repeat(5000)}\nFazit: 3 Seiten ergänzt.`;
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "Fazit: 3 Seiten ergänzt.",
          report: long,
        })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).not.toContain(long);
    expect(d.message.length).toBeLessThan(500);
  });
});

// req-017: the Doku task bebildert its pages. Before Claude starts, the worker
// photographs the app's running dev environment into site/user-docs/ and hands
// the list over in the prompt. A picture that could not be taken must cost its
// illustration and NOTHING else — the docs get built either way.
describe("executeStep — Doku-Screenshots (req-017)", () => {
  const START = {
    page: "/",
    file: "start.png",
    rel: `${SCREENSHOT_DIR}/start.png`,
  };
  const VERLAUF = {
    page: "/verlauf",
    file: "verlauf.png",
    rel: `${SCREENSHOT_DIR}/verlauf.png`,
  };

  /** A capture that came back with `shot` pictures and `missing` gaps. */
  function shots(result: ShotResult) {
    return vi.fn(async (_dir: string, _url: string | null) => result);
  }

  it("AC: the screenshots are taken against the repo's dev environment", async () => {
    const captureScreenshots = shots({ shot: [START], missing: [] });
    await executeStep(repo, doku, [], deps({ captureScreenshots }));
    expect(captureScreenshots).toHaveBeenCalledWith(
      "/work/appbaua",
      "https://dev.appbaua.com", // from delivery/devops.md, never the prod URL
    );
  });

  it("AC: the pictures reach Claude, so a doc page can show them", async () => {
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: "Doku aktualisiert", report: "" };
    });
    await executeStep(
      repo,
      doku,
      [],
      deps({
        runClaude,
        captureScreenshots: shots({ shot: [START, VERLAUF], missing: [] }),
      }),
    );
    expect(seenPrompt).toContain(START.rel);
    expect(seenPrompt).toContain(VERLAUF.rel);
    expect(seenPrompt).toContain("Binde jeden davon dort ein");
  });

  it("AC: the pictures are there before Claude runs — it can only place existing files", async () => {
    const order: string[] = [];
    await executeStep(
      repo,
      doku,
      [],
      deps({
        captureScreenshots: vi.fn(async (_dir: string, _url: string | null) => {
          order.push("screenshots");
          return { shot: [START], missing: [] };
        }),
        runClaude: vi.fn(async () => {
          order.push("claude");
          return { ok: true, summary: "Doku aktualisiert", report: "" };
        }),
      }),
    );
    expect(order).toEqual(["screenshots", "claude"]);
  });

  it("AC: the pictures are pushed with the docs", async () => {
    // They lie inside site/user-docs/, so the same commit carries them.
    expect(START.rel.startsWith(`${USER_DOCS_DIR}/`)).toBe(true);
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf dev gepusht",
    }));
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({ commitAndPush, captureScreenshots: shots({ shot: [START], missing: [] }) }),
    );
    expect(d.kind).toBe("success");
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: Doku aktualisiert",
      "tok",
      ON(),
    );
    if (d.kind !== "success") return;
    expect(d.message).toContain("Screenshots: 1");
  });

  it("AC: a failed screenshot is noted in the Verlauf and the doc is built anyway", async () => {
    const runClaude = vi.fn(async () => ({
      ok: true,
      summary: "Doku aktualisiert",
      report: "",
    }));
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf dev gepusht",
    }));
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        runClaude,
        commitAndPush,
        captureScreenshots: shots({
          shot: [START],
          missing: [{ page: "/verlauf", reason: "nicht erreichbar" }],
        }),
      }),
    );
    expect(d.kind).toBe("success");
    expect(runClaude).toHaveBeenCalled(); // the doc is built regardless
    expect(commitAndPush).toHaveBeenCalled();
    if (d.kind !== "success") return;
    expect(d.message).toContain("ohne Bild: /verlauf (nicht erreichbar)");
  });

  it("AC: the dev environment being down does not stop the Doku run", async () => {
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        captureScreenshots: shots({
          shot: [],
          missing: [{ page: "/", reason: "nicht erreichbar" }],
        }),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("keine Screenshots");
    expect(d.message).toContain("ohne Bild: /");
  });

  it("AC: without pictures Claude is told to reference no image at all", async () => {
    // That is what keeps a failed screenshot from leaving a broken image behind.
    let seenPrompt = "";
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      seenPrompt = prompt;
      return { ok: true, summary: "Doku aktualisiert", report: "" };
    });
    await executeStep(
      repo,
      doku,
      [],
      deps({
        runClaude,
        captureScreenshots: shots({
          shot: [],
          missing: [{ page: "/", reason: "nicht erreichbar" }],
        }),
      }),
    );
    expect(seenPrompt).toContain("KEINE neuen Screenshots");
    expect(seenPrompt).toContain("KEINE Bild-Datei, die");
  });

  it("a run that changed nothing still reports its pictures", async () => {
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        commitAndPush: vi.fn(async () => ({
          pushed: false,
          detail: NO_CHANGES_DETAIL,
        })),
        captureScreenshots: shots({
          shot: [START],
          missing: [{ page: "/verlauf", reason: "nicht erreichbar" }],
        }),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(DOC_UNCHANGED_MESSAGE);
    expect(d.message).toContain("ohne Bild: /verlauf");
  });

  it("a repo without a dev environment gets no pictures, and the Verlauf says so", async () => {
    const captureScreenshots = shots({
      shot: [],
      missing: [{ page: "/", reason: NO_DEV_URL_MESSAGE }],
    });
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        // doc-site.md is there, devops.md is not
        readRepoFile: vi.fn(async (_dir: string, rel: string) =>
          rel === "delivery/doc-site.md" ? DOC_SITE_MD : null,
        ),
        captureScreenshots,
      }),
    );
    expect(captureScreenshots).toHaveBeenCalledWith("/work/appbaua", null);
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(NO_DEV_URL_MESSAGE);
  });

  it("a crashing screenshot run never fails the Doku step", async () => {
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        captureScreenshots: vi.fn(async () => {
          throw new Error("Browser weg");
        }),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("Screenshot-Lauf abgebrochen");
    expect(d.message).toContain("Browser weg");
  });

  it("no design template -> not even a browser is started", async () => {
    // The Doku task does NOTHING without one (req-016); shooting screenshots for
    // a doc that is never written would be an hour of browser for nothing.
    const captureScreenshots = shots({ shot: [START], missing: [] });
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({ readRepoFile: vi.fn(async () => null), captureScreenshots }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toBe(NO_DESIGN_MESSAGE);
    expect(captureScreenshots).not.toHaveBeenCalled();
  });

  it("no other task type photographs anything", async () => {
    const captureScreenshots = shots({ shot: [START], missing: [] });
    await executeStep(repo, review, [], deps({ captureScreenshots }));
    await executeStep(repo, security, [], deps({ captureScreenshots }));
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        captureScreenshots,
      }),
    );
    expect(captureScreenshots).not.toHaveBeenCalled();
  });
});

describe("req-028: the repo's own model is passed to Claude", () => {
  it("calls runClaude with this repo's model, not the project default", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "ok", report: "" }));
    const opusRepo: Repo = { ...repo, model: "opus" };
    await executeStep(
      opusRepo,
      bug,
      [],
      deps({ listReady: folders({ ready: ["bug-001.md"] }), runClaude }),
    );
    expect(runClaude).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ model: "opus" }),
    );
  });
});

// req-019: nothing reaches done/ on a red suite. A file-driven .md is only
// filed as finished after the repo's FULL test suite has run and come back
// green — one repair attempt in the same run, and what stays red goes to
// failed/ with its cause in the Verlauf.
describe("executeStep — Test-Gate vor done/ (req-019)", () => {
  /** The one .md this repo has waiting. */
  const ready = () => folders({ ready: ["req-001.md"] });
  const DONE = "delivery/bugs/done/req-001.md";
  const FAILED = "delivery/bugs/failed/req-001.md";

  /** A gate that is red on the first ask and green on every one after it. */
  function redThenGreen() {
    let asked = 0;
    return vi.fn(async (_dir: string, _stack: string | null) => {
      asked += 1;
      return asked === 1 ? red("npm test: FAIL lib/foo.test.ts") : green();
    });
  }

  it("AC: green suite -> the .md lands in done/", async () => {
    const moveMd = vi.fn(async () => {});
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => green());
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), moveMd, runTestGate }),
    );
    expect(d.kind).toBe("success");
    expect(runTestGate).toHaveBeenCalledTimes(1);
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/in-progress/req-001.md",
      DONE,
    );
  });

  // req-067: Die volle Suite läuft genau einmal je Paket — im Gate, nach dem
  // Arbeitslauf. Der Arbeitslauf selbst prüft je Etappe nur das Betroffene.
  it("req-067 AC1: Paket mit drei Kriterien -> die volle Suite läuft genau einmal", async () => {
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => green());
    const prompts: string[] = [];
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      prompts.push(prompt);
      return { ok: true, summary: "3 Etappen fertig", report: "" };
    });
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), runTestGate, runClaude }),
    );
    expect(d.kind).toBe("success");
    expect(runTestGate).toHaveBeenCalledTimes(1);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("Prüfe NUR, was diese Etappe berührt");
    expect(prompts[0]).toContain("NICHT nach jeder Etappe");
  });

  it("req-067 AC3: alle Kriterien abgehakt, volle Suite am Ende rot -> nicht fertig, der Lauf repariert weiter", async () => {
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    // Rot, rot (weniger Fehler), dann grün: jeder Schritt bringt etwas, also
    // wird weiter repariert, bis die Suite grün ist.
    const results: TestGateResult[] = [
      { ...red("npm test: 3 failed"), failures: 3 },
      { ...red("npm test: 1 failed"), failures: 1 },
      green(),
    ];
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => results.shift()!);
    const prompts: string[] = [];
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      prompts.push(prompt);
      return { ok: true, summary: "erledigt", report: "" };
    });
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), moveMd, runTestGate, runClaude }),
    );
    expect(d.kind).toBe("success");
    expect(runTestGate).toHaveBeenCalledTimes(3);
    expect(prompts).toHaveLength(3); // Arbeitslauf + zwei Reparaturen
    // Solange die Suite rot war, lag das Paket nicht in done/.
    const doneMoves = moveMd.mock.calls.filter((c) => c[2] === DONE);
    expect(doneMoves).toHaveLength(1);
    expect(moveMd.mock.invocationCallOrder.at(-1)!).toBeGreaterThan(
      runTestGate.mock.invocationCallOrder.at(-1)!,
    );
  });

  it("req-067 AC4: grüne Suite am Ende -> der Verlauf nennt ihre Dauer", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: ready(),
        runTestGate: vi.fn(async () => ({ ...green(), durationMs: 1_430_000 })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("volle Suite in 23 min 50 s");
  });

  it("req-052 (changes req-025): not-runnable gate -> NOT delivered, no repair, .md back to ready/", async () => {
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const pushStages = vi.fn(async () => ({ pushed: 1, detail: "1 Etappe(n) gesichert" }));
    const discardChanges = vi.fn(async (_dir: string) => {});
    const runClaude = vi.fn(async () => ({ ok: true, summary: "done", report: "" }));
    const runTestGate = vi.fn(
      async (_dir: string, _stack: string | null): Promise<TestGateResult> => ({
        status: "not-runnable",
        command: "colcon test",
        reason: "colcon test: colcon: command not found",
      }),
    );
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: ready(),
        moveMd,
        commitAndPush,
        pushStages,
        discardChanges,
        runTestGate,
        runClaude,
      }),
    );
    expect(d.kind).toBe("error"); // could not check = not a success
    if (d.kind !== "error") return;
    expect(d.message).toContain(NOT_RUNNABLE_MESSAGE);
    expect(d.message).toContain("colcon: command not found");
    expect(d.md).toBe("req-001.md");
    expect(runTestGate).toHaveBeenCalledTimes(1); // no re-check, no repair attempt
    expect(runClaude).toHaveBeenCalledTimes(1); // only the work run, not a repair
    // nothing delivered: no commit, no push of stages, never done/ or failed/
    expect(commitAndPush).not.toHaveBeenCalled();
    expect(pushStages).not.toHaveBeenCalled();
    expect(discardChanges).toHaveBeenCalled();
    const targets = moveMd.mock.calls.map((c) => c[2]);
    expect(targets).not.toContain(DONE);
    expect(targets).not.toContain(FAILED);
  });

  it("AC: red, then repaired in the same run -> the .md still lands in done/", async () => {
    const moveMd = vi.fn(async () => {});
    const runTestGate = redThenGreen();
    const prompts: string[] = [];
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      prompts.push(prompt);
      return { ok: true, summary: "erledigt", report: "" };
    });
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), moveMd, runTestGate, runClaude }),
    );
    expect(d.kind).toBe("success");
    expect(runTestGate).toHaveBeenCalledTimes(2); // checked again after the repair
    expect(prompts).toHaveLength(2); // work run + repair run
    expect(prompts[1]).toContain("FAIL lib/foo.test.ts"); // the cause reaches Claude
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/in-progress/req-001.md",
      DONE,
    );
  });

  it("AC: still red after the repair -> failed/, NOT done/, and the Verlauf names the cause", async () => {
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf dev gepusht",
    }));
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: ready(),
        runTestGate: vi.fn(async () => red("npm test: FAIL lib/foo.test.ts > kaputt")),
        moveMd,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain(GATE_RED_MESSAGE);
    expect(d.message).toContain("FAIL lib/foo.test.ts > kaputt");
    expect(d.message).toContain("req-001.md nach failed/ verschoben");
    expect(d.md).toBe("req-001.md");
    // parked exactly like a failed Claude run (bug-002): out of ready/, so the
    // commit carries both halves of the move
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/req-001.md",
      FAILED,
    );
    expect(moveMd.mock.calls.map((c) => c[2])).not.toContain(DONE);
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: req-001.md fehlgeschlagen",
      "tok",
      ON(),
    );
  });

  it("AC: the gate runs before anything is moved to done/ or committed", async () => {
    // A gate after the commit would report on a state that is already on dev.
    const order: string[] = [];
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: ready(),
        runTestGate: vi.fn(async () => {
          order.push("gate");
          return green();
        }),
        moveMd: vi.fn(async (_dir: string, _from: string, to: string) => {
          if (to === DONE) order.push("done");
        }),
        commitAndPush: vi.fn(async () => {
          order.push("push");
          return { pushed: true, detail: "auf dev gepusht" };
        }),
      }),
    );
    expect(order).toEqual(["gate", "done", "push"]);
  });

  it("AC: no exception for a change the run considers pure text or docs", async () => {
    // Nothing in the step may look at WHAT was changed — the gate is
    // unconditional for every file-driven run.
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => green());
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: ready(),
        runTestGate,
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "nur ein Tippfehler in der README, keine Tests nötig",
          report: "",
        })),
      }),
    );
    expect(runTestGate).toHaveBeenCalledTimes(1);
  });

  it("AC: a missing runtime dependency has to reach the package.json, not just this container", async () => {
    // The repair prompt is the only place that can rule out "installed here, so
    // it is green here" — the gate itself only sees red.
    const prompts: string[] = [];
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      prompts.push(prompt);
      return { ok: true, summary: "erledigt", report: "" };
    });
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: ready(),
        runTestGate: redThenGreen(),
        runClaude,
      }),
    );
    expect(prompts[1]).toContain("package.json");
    expect(prompts[1]).toContain("frischer Checkout");
    expect(prompts[1]).toContain("Lockfile");
    expect(prompts[1]).toContain("KEINEN Test"); // no green by deleting tests
  });

  it("the test command is looked up in the repo's own delivery/stack.md", async () => {
    const STACK = "## Commands\n\n- Test: `npm test`";
    const readRepoFile = vi.fn(async (_dir: string, rel: string) =>
      rel === STACK_FILE ? STACK : null,
    );
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => green());
    await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), readRepoFile, runTestGate }),
    );
    expect(runTestGate).toHaveBeenCalledWith("/work/appbaua", STACK);
  });

  it("a repair run that itself fails leaves the gate red", async () => {
    const runTestGate = vi.fn(async () => red("npm test: FAIL"));
    let call = 0;
    const runClaude = vi.fn(async () => {
      call += 1;
      return call === 1
        ? { ok: true, summary: "erledigt", report: "" }
        : { ok: false, summary: "Timeout", report: "" };
    });
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), runTestGate, runClaude }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("Reparaturversuch fehlgeschlagen");
    expect(d.message).toContain("Timeout");
    expect(runTestGate).toHaveBeenCalledTimes(1); // no second check to be had
  });

  it("a gate that crashes is red, not green", async () => {
    // "Could not check" must never pass for "checked and fine".
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: ready(),
        runTestGate: vi.fn(async () => {
          throw new Error("npm weg");
        }),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("Test-Lauf abgebrochen");
    expect(d.message).toContain("npm weg");
  });

  it("a repo that declares no test command still finishes, and the Verlauf says so", async () => {
    const moveMd = vi.fn(async () => {});
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: ready(),
        moveMd,
        runTestGate: vi.fn(async () => ({
          status: "no-command" as const,
          command: null,
          reason: NO_TEST_COMMAND_MESSAGE,
        })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(NO_TEST_COMMAND_MESSAGE);
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/in-progress/req-001.md",
      DONE,
    );
  });

  it("a green gate is visible in the Verlauf", async () => {
    const d = await executeStep(repo, bug, [], deps({ listReady: ready() }));
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(GATE_GREEN_MESSAGE);
    expect(d.message).toContain("npm test");
  });

  it("a failed Claude run is parked without ever asking the gate", async () => {
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => green());
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: ready(),
        runTestGate,
        runClaude: vi.fn(async () => ({ ok: false, summary: "Timeout", report: "" })),
      }),
    );
    expect(d.kind).toBe("error");
    expect(runTestGate).not.toHaveBeenCalled();
  });

  it("the recurring types keep their behaviour — no gate, no done/ (out of scope)", async () => {
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => green());
    for (const type of [review, ideen, security, doku]) {
      await executeStep(repo, type, [], deps({ runTestGate }));
    }
    expect(runTestGate).not.toHaveBeenCalled();
  });
});

// req-020: der Worker committet auf dem Branch, den das ZIELREPO nennt — und
// was beim Vorbereiten oder beim Pushen scheitert, steht als Fehler im Verlauf
// statt nur auf der Konsole. Beides zusammen ist der Grund, warum ein Repo mit
// abweichender Branch-Konvention bisher unbearbeitet blieb und der Worker ohne
// erkennbaren Grund pausierte.
describe("executeStep — Branch des Zielrepos und sichtbare Fehler (req-020)", () => {
  /** A repo prepared on `branch` instead of the standard dev. */
  const preparedOn = (branch: string) =>
    vi.fn(async () => ({ dir: "/work/appbaua", branch }));

  /** A push that did not happen although there was something to push. */
  const refused = () =>
    vi.fn(async () => ({ pushed: false, detail: "push failed: keine Rechte" }));

  /** An idea folder that gained one file during the run (req-011 mechanics). */
  function proposedIdea(): ExecuteDeps["listReady"] {
    let asked = 0;
    return vi.fn(async (_dir: string, rel: string) => {
      if (rel !== "delivery/idea") return [];
      asked += 1;
      return asked === 1 ? [] : ["dark-mode.md"];
    });
  }

  it("AC: ein Standard-Repo wird unverändert auf dev committet", async () => {
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf dev gepusht",
    }));
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: folders({ ready: ["req-001.md"] }), commitAndPush }),
    );
    expect(d.kind).toBe("success");
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: req-001.md abgearbeitet",
      "tok",
      ON("dev"),
    );
  });

  it("AC: ein Repo ohne dev-Branch wird auf seinem eigenen Branch committet", async () => {
    const commitAndPush = vi.fn(async () => ({
      pushed: true,
      detail: "auf feature/garten gepusht",
    }));
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        prepareRepo: preparedOn("feature/garten"),
        listReady: folders({ ready: ["req-001.md"] }),
        commitAndPush,
      }),
    );
    // AC: die Arbeit wird tatsächlich bearbeitet, nicht übersprungen
    expect(d.kind).toBe("success");
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: req-001.md abgearbeitet",
      "tok",
      ON("feature/garten"),
    );
    // …und nichts davon geht auf dev
    expect(commitAndPush).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      ON("dev"),
    );
  });

  it("auch eine fehlgeschlagene .md wird auf dem Branch des Repos geparkt", async () => {
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "gepusht" }));
    await executeStep(
      repo,
      bug,
      [],
      deps({
        prepareRepo: preparedOn("feature/garten"),
        listReady: folders({ ready: ["req-001.md"] }),
        runClaude: vi.fn(async () => ({ ok: false, summary: "Timeout", report: "" })),
        commitAndPush,
      }),
    );
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: req-001.md fehlgeschlagen",
      "tok",
      ON("feature/garten"),
    );
  });

  it("jede Aufgabenart committet auf dem Branch des Repos, nicht auf dev", async () => {
    const cases: { type: typeof bug; listReady: ExecuteDeps["listReady"] }[] = [
      { type: ideen, listReady: proposedIdea() },
      { type: security, listReady: folders() },
      { type: doku, listReady: folders() },
      { type: review, listReady: folders() },
    ];
    for (const { type, listReady } of cases) {
      const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "gepusht" }));
      await executeStep(
        repo,
        type,
        [],
        deps({
          prepareRepo: preparedOn("feature/garten"),
          listReady,
          runClaude: vi.fn(async () => ({
            ok: true,
            summary: "fertig",
            report: "# Befund",
          })),
          commitAndPush,
        }),
      );
      expect(commitAndPush).toHaveBeenCalledWith(
        "/work/appbaua",
        expect.any(String),
        "tok",
        ON("feature/garten"),
      );
    }
  });

  it("AC: scheitert das Vorbereiten, nennt der Verlauf Repo und Grund", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        prepareRepo: vi.fn(async () => {
          throw new Error("fatal: Remote branch dev not found in upstream origin");
        }),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain(PREPARE_FAILED_MESSAGE);
    expect(d.message).toContain(repo.name);
    expect(d.message).toContain("Remote branch dev not found");
  });

  it("AC: scheitert der Push, nennt der Verlauf Repo und Grund", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["req-001.md"] }),
        commitAndPush: refused(),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain(PUSH_FAILED_MESSAGE);
    expect(d.message).toContain(repo.name);
    expect(d.message).toContain("keine Rechte");
    expect(d.md).toBe("req-001.md"); // der Verlauf weiß, woran es lag
  });

  it("ein gescheiterter Push parkt die .md NICHT unter failed/", async () => {
    // Die Arbeit war in Ordnung, und committet wurde nichts — der nächste Lauf
    // findet die .md wieder in ready/ und versucht es erneut.
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["req-001.md"] }),
        commitAndPush: refused(),
        moveMd,
      }),
    );
    expect(d.kind).toBe("error");
    expect(moveMd.mock.calls.map((c) => c[2])).not.toContain(
      "delivery/bugs/failed/req-001.md",
    );
  });

  it("ein Push, der nichts zu committen fand, bleibt ein Erfolg", async () => {
    // Ein Lauf darf nichts ändern; das ist kein Fehler, sondern ein ruhiger Tag.
    const d = await executeStep(
      repo,
      doku,
      [],
      deps({
        commitAndPush: vi.fn(async () => ({
          pushed: false,
          detail: NO_CHANGES_DETAIL,
        })),
      }),
    );
    expect(d.kind).toBe("success");
  });

  it("ein gescheiterter Push der Ideen- und Security-Aufgabe ist ebenfalls ein Fehler", async () => {
    const idea = await executeStep(
      repo,
      ideen,
      [],
      deps({
        listReady: proposedIdea(),
        commitAndPush: refused(),
      }),
    );
    expect(idea.kind).toBe("error");

    const sec = await executeStep(
      repo,
      security,
      [],
      deps({
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "1 Finding",
          report: "## Zusammenfassung\n\nEin Befund.",
        })),
        commitAndPush: refused(),
      }),
    );
    expect(sec.kind).toBe("error");
    if (sec.kind !== "error") return;
    expect(sec.message).toContain("delivery/security/"); // Bericht bleibt auffindbar
  });
});

// req-036: Der eigentliche Punkt des Requirements. Bricht ein Lauf ab, war
// bisher alles verloren — am 07.09. kostete das 16 Minuten fertige Arbeit an
// einem Paket, an dem nichts falsch war. Jetzt werden die Etappen, die Claude
// selbst committet hat, gesichert, bevor der Rest verworfen wird.
describe("executeStep — fertige Etappen ueberleben einen Abbruch (req-036)", () => {
  /** Ein Claude-Lauf, der an der 60-Minuten-Grenze scheitert. */
  const timeout = () =>
    vi.fn(async () => ({ ok: false, summary: "Timeout (60 min)", report: "" }));

  /** Ein Lauf, der an der Zeitgrenze scheitert, mit zwei fertigen Etappen. */
  function abortedDeps(over: Partial<ExecuteDeps> = {}): Partial<ExecuteDeps> {
    return deps({
      listReady: folders({ ready: ["bug-001.md"] }),
      runClaude: timeout(),
      pushStages: vi.fn(async () => ({
        pushed: 2,
        detail: "2 Etappe(n) gesichert",
      })),
      ...over,
    });
  }

  it("AC: die Etappen werden gesichert, bevor verworfen wird", async () => {
    const order: string[] = [];
    const pushStages = vi.fn(async () => {
      order.push("etappen sichern");
      return { pushed: 2, detail: "2 Etappe(n) gesichert" };
    });
    const discardChanges = vi.fn(async () => {
      order.push("verwerfen");
    });

    await executeStep(repo, bug, [], abortedDeps({ pushStages, discardChanges }));

    // Die Reihenfolge ist der ganze Punkt: andersherum waeren die Etappen zwar
    // als Commits noch da, aber nur im Container — und beim naechsten
    // Neuaufsetzen weg.
    expect(order[0]).toBe("etappen sichern");
    expect(order[1]).toBe("verwerfen");
  });

  it("AC: der Verlauf sagt, dass Arbeit gerettet wurde", async () => {
    const d = await executeStep(repo, bug, [], abortedDeps());
    expect(d.kind).toBe("error");
    if (d.kind !== "error") throw new Error("unerwartet");
    expect(d.message).toContain("2 Etappe(n) gesichert");
  });

  it("gab es nichts zu sichern, steht auch nichts im Verlauf", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      abortedDeps({
        pushStages: vi.fn(async () => ({ pushed: 0, detail: "" })),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") throw new Error("unerwartet");
    expect(d.message).not.toContain("Etappe");
  });

  it("ein fehlgeschlagenes Sichern laesst den Lauf nicht zusaetzlich scheitern", async () => {
    // Diese Funktion laeuft nur auf einem Weg, der ohnehin schiefging. Ein
    // Fehler beim Retten darf daraus keinen zweiten machen.
    const d = await executeStep(
      repo,
      bug,
      [],
      abortedDeps({
        pushStages: vi.fn(async () => {
          throw new Error("Remote nicht erreichbar");
        }),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") throw new Error("unerwartet");
    expect(d.message).toContain("Timeout");
  });
});

// bug-023 in CellarVoice wurde dreimal "erfolgreich" abgearbeitet und lag
// danach immer noch in ready/. Ursache war das Zusammenspiel zweier Dinge, die
// jedes fuer sich richtig sind: Seit req-036 committet Claude seine Etappen
// selbst — samt der .md, die er dabei schon verschoben haben kann. Der Worker
// wollte danach in-progress/ -> done/ verschieben (fs.rename warf, weil die
// Datei nicht mehr dort lag, und der catch schluckte es) und committen
// (nichts zu tun, weil Claude schon alles committet hatte). Ohne Commit kein
// Push — die Etappen blieben im Container, die .md in in-progress/, und
// requeueStale holte sie beim naechsten Durchlauf nach ready/ zurueck.
describe("executeStep — Claude hat schon committet (bug-023)", () => {
  const timeout = () =>
    vi.fn(async () => ({ ok: true, summary: "fertig", report: "" }));

  /** Ein Lauf, bei dem Claude bereits committet hat: nichts mehr offen. */
  function claudeCommittedDeps(over: Partial<ExecuteDeps> = {}): Partial<ExecuteDeps> {
    return deps({
      listReady: folders({ ready: ["bug-023.md"] }),
      runClaude: timeout(),
      // Das Arbeitsverzeichnis ist sauber — es gibt nichts zu committen.
      commitAndPush: vi.fn(async () => ({
        pushed: false,
        detail: NO_CHANGES_DETAIL,
      })),
      pushStages: vi.fn(async () => ({
        pushed: 2,
        detail: "2 Etappe(n) gesichert",
      })),
      ...over,
    });
  }

  it("AC: die Etappen werden gepusht, auch wenn nichts mehr zu committen ist", async () => {
    const pushStages = vi.fn(async () => ({
      pushed: 2,
      detail: "2 Etappe(n) gesichert",
    }));
    const d = await executeStep(repo, bug, [], claudeCommittedDeps({ pushStages }));

    expect(d.kind).toBe("success");
    expect(pushStages).toHaveBeenCalled();
  });

  it("AC: der Verlauf sagt, dass die Etappen gesichert wurden", async () => {
    const d = await executeStep(repo, bug, [], claudeCommittedDeps());
    expect(d.kind).toBe("success");
    if (d.kind !== "success") throw new Error("unerwartet");
    expect(d.message).toContain("2 Etappe(n) gesichert");
  });

  it("gab es keine Etappen, bleibt die Meldung unveraendert", async () => {
    // Eine Doku-Runde ohne Aenderungen etwa: nichts committet, nichts zu
    // pushen. Das darf keinen irrefuehrenden Zusatz bekommen.
    const d = await executeStep(
      repo,
      bug,
      [],
      claudeCommittedDeps({
        pushStages: vi.fn(async () => ({ pushed: 0, detail: "" })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") throw new Error("unerwartet");
    expect(d.message).not.toContain("Etappe");
  });

  it("AC: eine .md, die Claude schon verschoben hat, laesst den Lauf nicht scheitern", async () => {
    // fs.rename wirft, wenn die Quelle nicht mehr da ist. Das darf den Lauf
    // nicht umwerfen — das Ziel ist ja bereits erreicht.
    const d = await executeStep(
      repo,
      bug,
      [],
      claudeCommittedDeps({
        // Nur der Zug nach done/ scheitert. Der erste (ready -> in-progress)
        // muss klappen, sonst gaebe es gar keinen Lauf — und sein Fehlschlag
        // ist zu Recht fatal.
        moveMd: vi.fn(async (_dir: string, _from: string, to: string) => {
          if (to.includes("/done/")) {
            throw new Error("ENOENT: no such file or directory");
          }
        }),
      }),
    );
    expect(d.kind).toBe("success");
  });
});

// req-052: a repo whose gate needs a tool the worker lacks is not worked on —
// it is skipped with the tool named in the Verlauf, and nothing is delivered.
describe("executeStep — fehlendes Werkzeug hält das Repo an (req-052)", () => {
  const mitdenka: Repo = { ...repo, name: "Mitdenka" };
  const ready = () => folders({ ready: ["req-001.md"] });
  const STACK = "## Commands\n\n- Install: `pnpm install`\n- Test: `pnpm test`";
  const readStack = vi.fn(async (_dir: string, rel: string) =>
    rel === STACK_FILE ? STACK : null,
  );

  function lacking(...tools: string[]) {
    return vi.fn(async (_dir: string, _stack: string | null) => tools);
  }

  it("AC1: missing tool -> NOTHING delivered: no Claude run, no claim, no commit, no push", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "done", report: "" }));
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const pushStages = vi.fn(async () => ({ pushed: 0, detail: "" }));
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => green());
    await executeStep(
      mitdenka,
      bug,
      [],
      deps({
        listReady: ready(),
        readRepoFile: readStack,
        findMissingTools: lacking("pnpm"),
        runClaude,
        moveMd,
        commitAndPush,
        pushStages,
        runTestGate,
      }),
    );
    expect(runClaude).not.toHaveBeenCalled();
    expect(moveMd).not.toHaveBeenCalled(); // .md stays in ready/
    expect(commitAndPush).not.toHaveBeenCalled();
    expect(pushStages).not.toHaveBeenCalled();
    expect(runTestGate).not.toHaveBeenCalled();
  });

  it("the tools are derived from the repo's own stack.md", async () => {
    const findMissingTools = lacking();
    await executeStep(
      mitdenka,
      bug,
      [],
      deps({ listReady: ready(), readRepoFile: readStack, findMissingTools }),
    );
    expect(findMissingTools).toHaveBeenCalledWith("/work/appbaua", STACK);
  });

  it("AC2: the Verlauf names the missing tool and the repo", async () => {
    const d = await executeStep(
      mitdenka,
      bug,
      [],
      deps({ listReady: ready(), findMissingTools: lacking("pnpm", "uv") }),
    );
    if (d.kind === "skip") throw new Error("expected a logged decision");
    expect(d.message).toContain(TOOL_MISSING_MESSAGE);
    expect(d.message).toContain("pnpm");
    expect(d.message).toContain("uv");
    expect(d.message).toContain("Mitdenka");
    expect(d.md).toBe("req-001.md");
  });

  it("AC4: a run skipped for a missing tool is NOT a success", async () => {
    const d = await executeStep(
      mitdenka,
      bug,
      [],
      deps({ listReady: ready(), findMissingTools: lacking("pnpm") }),
    );
    expect(d.kind).toBe("error");
  });

  it("a tool check that blows up holds the repo too — never 'checked and fine'", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "done", report: "" }));
    const d = await executeStep(
      mitdenka,
      bug,
      [],
      deps({
        listReady: ready(),
        runClaude,
        findMissingTools: vi.fn(async () => {
          throw new Error("PATH kaputt");
        }),
      }),
    );
    expect(d.kind).toBe("error");
    expect(runClaude).not.toHaveBeenCalled();
  });

  it("an empty queue stays a silent skip — no tool check, no error row every pass", async () => {
    const findMissingTools = lacking("pnpm");
    const d = await executeStep(
      mitdenka,
      bug,
      [],
      deps({ listReady: folders(), findMissingTools }),
    );
    expect(d.kind).toBe("skip");
    expect(findMissingTools).not.toHaveBeenCalled();
  });

  it("AC5: a repo without any check is delivered and the Verlauf says there was nothing to check", async () => {
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const noStack = vi.fn(async () => null);
    const d = await executeStep(
      mitdenka,
      bug,
      [],
      deps({
        listReady: ready(),
        readRepoFile: noStack,
        moveMd,
        commitAndPush,
        // the real derivation: no test command -> nothing needed
        findMissingTools: (dir, stack) => missingTools(dir, stack, async () => false),
        runTestGate: vi.fn(async () => ({
          status: "no-command" as const,
          command: null,
          reason: NO_TEST_COMMAND_MESSAGE,
        })),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(NOTHING_TO_CHECK_MESSAGE);
    expect(commitAndPush).toHaveBeenCalled();
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/in-progress/req-001.md",
      "delivery/bugs/done/req-001.md",
    );
  });

  it("AC6: tools there and the check green -> delivered (done/, pushed, green in the Verlauf)", async () => {
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const d = await executeStep(
      mitdenka,
      bug,
      [],
      deps({
        listReady: ready(),
        readRepoFile: readStack,
        moveMd,
        commitAndPush,
        findMissingTools: (dir, stack) => missingTools(dir, stack, async () => true),
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(GATE_GREEN_MESSAGE);
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: req-001.md abgearbeitet",
      "tok",
      ON(),
    );
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/in-progress/req-001.md",
      "delivery/bugs/done/req-001.md",
    );
  });

  it("AC7: once the tool is there, the next pass works the package off — nothing to reset", async () => {
    // A tiny repo: where each .md lies, moved by moveMd like the real one.
    const where = new Map<string, string>([["req-001.md", "delivery/bugs/ready"]]);
    const listReady = vi.fn(async (_dir: string, rel: string) =>
      [...where].filter(([, at]) => at === rel).map(([name]) => name),
    );
    const moveMd = vi.fn(async (_dir: string, from: string, to: string) => {
      const name = path.basename(from);
      if (where.get(name) !== path.dirname(from)) throw new Error(`${from} fehlt`);
      where.set(name, path.dirname(to));
    });
    let installed = false;
    const findMissingTools = vi.fn(async () => (installed ? [] : ["pnpm"]));
    const counts = networkAbortCountsFake();
    const step = () =>
      executeStep(
        mitdenka,
        bug,
        [],
        deps({
          listReady,
          moveMd,
          findMissingTools,
          getNetworkAbortCounts: counts.get,
          setNetworkAbortCounts: counts.set,
        }),
      );

    const first = await step();
    expect(first.kind).toBe("error");
    expect(where.get("req-001.md")).toBe("delivery/bugs/ready"); // untouched

    installed = true; // the tool was retrofitted — nobody touches the repo
    const second = await step();
    expect(second.kind).toBe("success");
    expect(where.get("req-001.md")).toBe("delivery/bugs/done");
  });

  it("types without a test gate keep their behaviour (out of scope)", async () => {
    const findMissingTools = lacking("pnpm");
    for (const type of [review, ideen, security, doku]) {
      await executeStep(mitdenka, type, [], deps({ findMissingTools }));
    }
    expect(findMissingTools).not.toHaveBeenCalled();
  });
});

// req-053: a red package is repaired as long as fewer checks fail each time —
// two attempts in a row without that and the worker stops, and five attempts
// per package are the end in any case.
describe("executeStep — reparieren, solange es vorangeht (req-053)", () => {
  const ready = () => folders({ ready: ["req-001.md"] });
  const DONE = "delivery/bugs/done/req-001.md";
  const FAILED = "delivery/bugs/failed/req-001.md";

  /** A red gate reporting `failures` failing checks. */
  const redWith = (failures: number): TestGateResult => ({
    ...red(`npm test: Tests  ${failures} failed`),
    failures,
  });

  /** A gate that answers with the given sequence; null stands for green. */
  function gates(seq: (number | null)[]) {
    let asked = 0;
    return vi.fn(async (_dir: string, _stack: string | null) => {
      const next = seq[Math.min(asked, seq.length - 1)];
      asked += 1;
      return next == null ? green() : redWith(next);
    });
  }

  /** Claude that always answers fine and records the prompts it got. */
  function claudeRecorder() {
    const prompts: string[] = [];
    const runClaude = vi.fn(async (_dir: string, prompt: string) => {
      prompts.push(prompt);
      return { ok: true, summary: "erledigt", report: "" };
    });
    return { prompts, runClaude };
  }

  it("AC1: 12 failing, then 5 after the repair -> one more attempt", async () => {
    const runTestGate = gates([12, 5, 5, 5]);
    const { prompts, runClaude } = claudeRecorder();
    await executeStep(repo, bug, [], deps({ listReady: ready(), runTestGate, runClaude }));
    // work run + repair 1 (12 -> 5) + repair 2 (it went forward, so again)
    expect(prompts.length).toBeGreaterThanOrEqual(3);
    expect(prompts[2]).toContain("5 failed"); // the newest cause reaches Claude
  });

  it("AC2: two attempts in a row leave the count unchanged -> the worker stops after the second", async () => {
    const runTestGate = gates([12, 5, 5, 5, 1]);
    const { prompts, runClaude } = claudeRecorder();
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), runTestGate, runClaude }),
    );
    expect(d.kind).toBe("error");
    // 12 -> 5 (progress), 5 -> 5, 5 -> 5: three repairs, then it stops — the
    // gate that would have said 1 is never asked
    expect(prompts).toHaveLength(1 + 3);
    expect(runTestGate).toHaveBeenCalledTimes(4);
  });

  it("AC3: after five attempts with checks still open it stops — although the count just fell", async () => {
    const runTestGate = gates([12, 10, 8, 6, 4, 2, 0]);
    const { prompts, runClaude } = claudeRecorder();
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), runTestGate, runClaude }),
    );
    expect(d.kind).toBe("error");
    expect(prompts).toHaveLength(1 + 5); // work run + five repairs, no sixth
    expect(runTestGate).toHaveBeenCalledTimes(6);
  });

  it("AC6: all checks pass after the third attempt -> the package is delivered", async () => {
    const runTestGate = gates([12, 8, 3, null]);
    const { prompts, runClaude } = claudeRecorder();
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), runTestGate, runClaude, moveMd, commitAndPush }),
    );
    expect(d.kind).toBe("success");
    expect(prompts).toHaveLength(1 + 3);
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/in-progress/req-001.md",
      DONE,
    );
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      "worker: req-001.md abgearbeitet",
      "tok",
      ON(),
    );
    expect(moveMd.mock.calls.map((c) => c[2])).not.toContain(FAILED);
  });

  it("AC4: given up for lack of progress -> the Verlauf says so, with how the count moved", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), runTestGate: gates([12, 5, 5, 5]) }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain(GATE_RED_MESSAGE);
    expect(d.message).toContain(GIVE_UP_NO_PROGRESS_MESSAGE);
    expect(d.message).not.toContain(GIVE_UP_LIMIT_MESSAGE);
    expect(d.message).toContain("12 → 5 → 5 → 5");
  });

  it("AC4: given up at the cap -> the Verlauf names the cap, not lack of progress", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), runTestGate: gates([12, 10, 8, 6, 4, 2]) }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain(GIVE_UP_LIMIT_MESSAGE);
    expect(d.message).not.toContain(GIVE_UP_NO_PROGRESS_MESSAGE);
    expect(d.message).toContain("5 Reparaturversuchen");
  });

  it("AC5: given up -> the package lies in failed/, where a failed package lies today", async () => {
    for (const seq of [
      [12, 5, 5, 5], // no progress
      [12, 10, 8, 6, 4, 2], // cap
    ]) {
      const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
      const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
      const d = await executeStep(
        repo,
        bug,
        [],
        deps({ listReady: ready(), runTestGate: gates(seq), moveMd, commitAndPush }),
      );
      expect(d.kind).toBe("error");
      if (d.kind !== "error") return;
      expect(d.message).toContain("req-001.md nach failed/ verschoben");
      expect(moveMd).toHaveBeenLastCalledWith(
        "/work/appbaua",
        "delivery/bugs/ready/req-001.md",
        FAILED,
      );
      expect(moveMd.mock.calls.map((c) => c[2])).not.toContain(DONE);
      expect(commitAndPush).toHaveBeenCalledWith(
        "/work/appbaua",
        "worker: req-001.md fehlgeschlagen",
        "tok",
        ON(),
      );
    }
  });


  it("AC7: a package that used up its five attempts leaves the next package all five", async () => {
    // First package: five repairs, still red. Second package: needs five too
    // and makes it on the fifth — which it only can if the cap is per package.
    const first = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: ready(), runTestGate: gates([12, 10, 8, 6, 4, 2]) }),
    );
    expect(first.kind).toBe("error");

    const { prompts, runClaude } = claudeRecorder();
    const second = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["req-002.md"] }),
        runTestGate: gates([9, 7, 5, 3, 1, null]),
        runClaude,
      }),
    );
    expect(second.kind).toBe("success");
    expect(prompts).toHaveLength(1 + 5);
  });

});

// req-055 AC7: was der Worker beim Untersuchen per `systemblick` nachgesehen
// hat, hängt am Ergebnis des Schritts — der Verlauf zeigt es darunter.
describe("executeStep — Systemblick im Verlauf (req-055)", () => {
  const lookingClaude = (ok: boolean) =>
    vi.fn(async (_dir: string, _prompt: string, opts?: { onEvent?: (line: string) => void }) => {
      opts?.onEvent?.(
        JSON.stringify({
          type: "assistant",
          message: {
            content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "systemblick speicher" } }],
          },
        }),
      );
      opts?.onEvent?.(
        JSON.stringify({
          type: "user",
          message: {
            content: [{ type: "tool_result", tool_use_id: "t1", content: "Speicher der Dienste, zusammen 9 GB" }],
          },
        }),
      );
      return ok
        ? { ok: true, summary: "done", report: "" }
        : { ok: false, summary: "Claude-Lauf fehlgeschlagen: x", report: "" };
    });

  it("AC7: ein erfolgreicher Schritt trägt mit, was Claude nachgesehen hat", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: folders({ ready: ["bug-001.md"] }), runClaude: lookingClaude(true) as never }),
    );
    expect(d.kind).toBe("success");
    if (d.kind === "skip") throw new Error("unexpected skip");
    expect(d.diagnostics).toEqual([
      "Systemblick: systemblick speicher → Speicher der Dienste, zusammen 9 GB",
    ]);
  });

  it("AC7: ein gescheiterter Schritt ebenso — gerade dann will man es wissen", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: folders({ ready: ["bug-001.md"] }), runClaude: lookingClaude(false) as never }),
    );
    expect(d.kind).toBe("error");
    if (d.kind === "skip") throw new Error("unexpected skip");
    expect(d.diagnostics).toHaveLength(1);
  });

  it("ohne Nachsehen keine zusätzliche Zeile", async () => {
    const d = await executeStep(repo, bug, [], deps({ listReady: folders({ ready: ["bug-001.md"] }) }));
    if (d.kind === "skip") throw new Error("unexpected skip");
    expect(d.diagnostics).toBeUndefined();
  });
});

describe("executeStep — Freigegebene Ideen (req-058)", () => {
  const IDEA_READY = "delivery/idea/ready";
  const DRAFT = "delivery/requirements/draft";
  const IDEA = "dunkelmodus.md";
  const REQ = "req-070-dunkelmodus.md";
  const REQ_MD = [
    "---",
    "id: req-070",
    "title: Dunkelmodus",
    "---",
    "",
    "# Goal (Why)",
    "",
    "Abends blendet die App.",
    "",
    "# Acceptance Criteria",
    "",
    "- [ ] Given es ist Abend, when ich die App öffne, then ist sie dunkel.",
    "",
    "# Herkunft",
    "",
    "Idee `delivery/idea/done/dunkelmodus.md`.",
  ].join("\n");

  /**
   * The repo as the step sees it: approved ideas in delivery/idea/ready/, and
   * the draft/ folder before and after the Claude run — after holds whatever
   * Claude wrote there.
   */
  function repoWith(opts: { approved?: string[]; draftsAfter?: string[] } = {}) {
    let draftCalls = 0;
    return vi.fn(async (_dir: string, rel: string) => {
      if (rel === IDEA_READY) return opts.approved ?? [];
      if (rel === DRAFT) {
        draftCalls += 1;
        return draftCalls === 1 ? [] : (opts.draftsAfter ?? []);
      }
      return [];
    });
  }

  function reads(files: Record<string, string>) {
    return vi.fn(async (_dir: string, rel: string) => files[rel] ?? null);
  }

  it("AC1: an approved idea becomes a Requirement, written by Claude from that idea", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "angelegt", report: "" }));
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const d = await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: [IDEA], draftsAfter: [REQ] }),
        readRepoFile: reads({ [`${DRAFT}/${REQ}`]: REQ_MD }),
        runClaude,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(REQ);
    expect(d.message).toContain(IDEA);
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain(`delivery/idea/in-progress/${IDEA}`);
    expect(prompt).toContain("delivery/vision.md");
    expect(commitAndPush).toHaveBeenCalledWith(
      "/work/appbaua",
      `worker: Requirement aus Idee ${IDEA}`,
      "tok",
      ON(),
    );
  });

  it("AC1: the approval is read off delivery/idea/ready/ — the oldest approved idea first", async () => {
    const moveMd = vi.fn(async () => {});
    await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: ["zeitplan.md", "abend.md"], draftsAfter: [REQ] }),
        readRepoFile: reads({ [`${DRAFT}/${REQ}`]: REQ_MD }),
        moveMd,
      }),
    );
    expect(moveMd).toHaveBeenNthCalledWith(
      1,
      "/work/appbaua",
      "delivery/idea/ready/abend.md",
      "delivery/idea/in-progress/abend.md",
    );
  });

  it("AC4: the Requirement waits in draft/ for approval — never in ready/", async () => {
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: [IDEA], draftsAfter: [REQ] }),
        readRepoFile: reads({ [`${DRAFT}/${REQ}`]: REQ_MD }),
        writeRepoFile,
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("delivery/requirements/draft/");
    expect(d.message).toContain("Freigabe");
    const written = writeRepoFile.mock.calls.map((c) => c[1]);
    expect(written).toEqual([`${DRAFT}/${REQ}`]);
    expect(written.some((rel) => rel.includes("requirements/ready"))).toBe(false);
  });

  it("AC4: everything else the run touched is dropped — only the draft is kept", async () => {
    const discardChanges = vi.fn(async (_dir: string) => {});
    const writeRepoFile = writerFake();
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: [IDEA], draftsAfter: [REQ] }),
        readRepoFile: reads({ [`${DRAFT}/${REQ}`]: REQ_MD }),
        discardChanges,
        writeRepoFile,
        commitAndPush,
      }),
    );
    expect(discardChanges).toHaveBeenCalled();
    // The draft is written back AFTER the discard, then committed.
    expect(discardChanges.mock.invocationCallOrder[0]).toBeLessThan(
      writeRepoFile.mock.invocationCallOrder[0],
    );
    expect(writeRepoFile.mock.invocationCallOrder[0]).toBeLessThan(
      commitAndPush.mock.invocationCallOrder[0],
    );
    expect(writeRepoFile).toHaveBeenCalledWith("/work/appbaua", `${DRAFT}/${REQ}`, REQ_MD);
  });

  it("AC2: a draft without acceptance criteria is not filed — the idea is parked", async () => {
    const writeRepoFile = writerFake();
    const moveMd = vi.fn(async () => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const d = await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: [IDEA], draftsAfter: [REQ] }),
        readRepoFile: reads({ [`${DRAFT}/${REQ}`]: "# Goal (Why)\n\nAbends blendet die App.\n" }),
        writeRepoFile,
        moveMd,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain("ohne Abnahmekriterien");
    expect(writeRepoFile).not.toHaveBeenCalled();
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      `${IDEA_READY}/${IDEA}`,
      `delivery/idea/failed/${IDEA}`,
    );
  });

  it("AC2: the prompt asks for acceptance criteria", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
    await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({ listReady: repoWith({ approved: [IDEA], draftsAfter: [REQ] }), runClaude }),
    );
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain("# Acceptance Criteria");
  });

  it("AC3: the filed Requirement names the idea it came from — even if Claude forgot", async () => {
    const writeRepoFile = writerFake();
    const withoutOrigin = REQ_MD.split("# Herkunft")[0];
    await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: [IDEA], draftsAfter: [REQ] }),
        readRepoFile: reads({ [`${DRAFT}/${REQ}`]: withoutOrigin }),
        writeRepoFile,
      }),
    );
    const content = writeRepoFile.mock.calls[0][2];
    expect(content).toContain("# Herkunft");
    expect(content).toContain(`delivery/idea/done/${IDEA}`);
  });

  it("AC3: the prompt tells Claude where the idea will lie", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
    await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({ listReady: repoWith({ approved: [IDEA], draftsAfter: [REQ] }), runClaude }),
    );
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain(`Herkunft`);
    expect(prompt).toContain(`delivery/idea/done/${IDEA}`);
  });

  it("AC5: the idea leaves the open ones — it moves to done/ within the same commit", async () => {
    const moveMd = vi.fn(async () => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: [IDEA], draftsAfter: [REQ] }),
        readRepoFile: reads({ [`${DRAFT}/${REQ}`]: REQ_MD }),
        moveMd,
        commitAndPush,
      }),
    );
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      `${IDEA_READY}/${IDEA}`,
      `delivery/idea/done/${IDEA}`,
    );
    expect(moveMd.mock.invocationCallOrder.at(-1)!).toBeLessThan(
      commitAndPush.mock.invocationCallOrder[0],
    );
    expect(commitAndPush).toHaveBeenCalledTimes(1);
  });

  it("AC5: Claude is told to leave the idea alone — moving it is the worker's job", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
    await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({ listReady: repoWith({ approved: [IDEA], draftsAfter: [REQ] }), runClaude }),
    );
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain("Verschiebe, ändere oder lösche die Idee NICHT");
  });

  it("AC6: an idea against the vision -> no Requirement, the Verlauf says why", async () => {
    const writeRepoFile = writerFake();
    const moveMd = vi.fn(async () => {});
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const d = await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: [IDEA], draftsAfter: [] }),
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "VERWORFEN: Nicht-Ziel 'keine Optik-Spielereien'",
          report: "Geprüft gegen die Vision.\nVERWORFEN: Nicht-Ziel 'keine Optik-Spielereien'",
        })),
        writeRepoFile,
        moveMd,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain(`Kein Requirement aus Idee ${IDEA}`);
    expect(d.message).toContain("widerspricht der Vision");
    expect(d.message).toContain("keine Optik-Spielereien");
    expect(writeRepoFile).not.toHaveBeenCalled();
    // Set aside, not counted as implemented — and no longer approved either.
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      `${IDEA_READY}/${IDEA}`,
      `delivery/idea/verworfen/${IDEA}`,
    );
    expect(commitAndPush).toHaveBeenCalledTimes(1);
  });

  it("AC6: the prompt makes the vision binding even for an approved idea", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
    await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({ listReady: repoWith({ approved: [IDEA] }), runClaude }),
    );
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain("Vision");
    expect(prompt).toContain("VERWORFEN:");
    expect(prompt).toContain("auch wenn die Idee freigegeben ist");
  });

  it("AC7: an idea that is already built -> no Requirement, the Verlauf says why", async () => {
    const writeRepoFile = writerFake();
    const moveMd = vi.fn(async () => {});
    const d = await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: [IDEA], draftsAfter: [] }),
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "fertig",
          report: "SCHON GEBAUT: req-041 Dunkelmodus, app/globals.css",
        })),
        writeRepoFile,
        moveMd,
      }),
    );
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain("ist bereits gebaut");
    expect(d.message).toContain("req-041 Dunkelmodus");
    expect(writeRepoFile).not.toHaveBeenCalled();
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      `${IDEA_READY}/${IDEA}`,
      `delivery/idea/done/${IDEA}`,
    );
  });

  it("AC7: the prompt asks Claude to check against what is already built", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
    await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({ listReady: repoWith({ approved: [IDEA] }), runClaude }),
    );
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain("delivery/requirements/done/");
    expect(prompt).toContain("SCHON GEBAUT:");
  });

  it("no Requirement and no reason -> an error, the idea is parked under failed/", async () => {
    const moveMd = vi.fn(async () => {});
    const d = await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        listReady: repoWith({ approved: [IDEA], draftsAfter: [] }),
        runClaude: vi.fn(async () => ({ ok: true, summary: "keine Lust", report: "" })),
        moveMd,
      }),
    );
    expect(d.kind).toBe("error");
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      `${IDEA_READY}/${IDEA}`,
      `delivery/idea/failed/${IDEA}`,
    );
  });

  it("AC8: no approved idea -> no Claude run, no Requirement, no Verlauf entry", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
    const writeRepoFile = writerFake();
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "x" }));
    const d = await executeStep(
      repo,
      ideeFreigabe,
      [],
      deps({
        // Open ideas lying in delivery/idea/ are NOT approved.
        listReady: vi.fn(async (_dir: string, rel: string) =>
          rel === "delivery/idea" ? ["dunkelmodus.md", "ready", "done"] : [],
        ),
        runClaude,
        writeRepoFile,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("skip");
    expect(runClaude).not.toHaveBeenCalled();
    expect(writeRepoFile).not.toHaveBeenCalled();
    expect(commitAndPush).not.toHaveBeenCalled();
  });

  it("AC8: the Ideen and Selbstauftrag tasks do not turn ideas into drafts", async () => {
    for (const t of [ideen, selbstauftrag]) {
      const runClaude = vi.fn(async () => ({ ok: true, summary: "x", report: "" }));
      await executeStep(repo, t, [], deps({ runClaude }));
      const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
      expect(prompt).not.toContain("requirements/draft");
    }
  });
});

// req-059: describe a Requirement's criteria behaviour in the running system,
// green tests are not enough — the worker proves it in dev, the Verlauf says
// what it found, and without the proof the Requirement is not done.
describe("executeStep — Nachweis in dev (req-059)", () => {
  const MD = "req-001.md";
  const WORK_DONE = `Alles abgehakt.\nLAUFZEITVERHALTEN: ja\n\n${RELEASE_INFO_MARKER}\nDer Chat merkt sich jetzt das Gespräch.`;
  const LOGIC_ONLY = `Alles abgehakt.\nLAUFZEITVERHALTEN: nein\n\n${RELEASE_INFO_MARKER}\nDie Berechnung stimmt jetzt.`;

  /** First call works the package, second one is the proof run. */
  function runs(work: string, proof: { ok: boolean; summary?: string; report: string }) {
    return vi
      .fn(async (_dir: string, _prompt: string, _opts?: unknown) => ({
        ok: true,
        summary: "done",
        report: work,
      }))
      .mockImplementationOnce(async () => ({ ok: true, summary: "done", report: work }))
      .mockImplementationOnce(async () => ({
        ok: proof.ok,
        summary: proof.summary ?? "geprüft",
        report: proof.report,
      }));
  }

  const prompts = (fn: ReturnType<typeof runs>) => fn.mock.calls.map((c) => c[1]);

  it("AC1: runtime behaviour -> the state goes to dev first, then a proof run against the dev URL", async () => {
    const runClaude = runs(WORK_DONE, {
      ok: true,
      report: "DEV-NACHWEIS: gelungen\n/chat aufgerufen, Antwort kam nach Reload wieder.",
    });
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const probeDev = vi.fn(async (_url: string | null) => ({ ok: true }) as const);
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude, commitAndPush, probeDev, moveMd }),
    );
    expect(d.kind).toBe("success");
    expect(probeDev).toHaveBeenCalledWith("https://dev.appbaua.com");
    const proofPrompt = prompts(runClaude)[1];
    expect(proofPrompt).toContain("https://dev.appbaua.com");
    expect(proofPrompt).not.toContain("app.appbaua.com");
    expect(proofPrompt).toContain("282a765");
    // pushed BEFORE the proof (deploy), and the .md still in in-progress/ then
    const firstPush = commitAndPush.mock.invocationCallOrder[0];
    const proofCall = runClaude.mock.invocationCallOrder[1];
    expect(firstPush).toBeLessThan(proofCall);
    const doneMove = moveMd.mock.calls.findIndex((c) => String(c[2]).includes("/done/"));
    expect(moveMd.mock.invocationCallOrder[doneMove]).toBeGreaterThan(proofCall);
    expect(moveMd).toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/requirements/in-progress/req-001.md",
      "delivery/requirements/done/req-001.md",
    );
  });

  it("AC1: everything already committed by the run -> the stages still go out before the proof", async () => {
    const runClaude = runs(WORK_DONE, { ok: true, report: "DEV-NACHWEIS: gelungen\nok" });
    const pushStages = vi.fn(async () => ({ pushed: 3, detail: "3 Etappe(n) gesichert" }));
    const commitAndPush = vi
      .fn(async () => ({ pushed: true, detail: "auf dev gepusht" }))
      .mockImplementationOnce(async () => ({ pushed: false, detail: NO_CHANGES_DETAIL }));
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude, commitAndPush, pushStages }),
    );
    expect(d.kind).toBe("success");
    expect(pushStages.mock.invocationCallOrder[0]).toBeLessThan(
      runClaude.mock.invocationCallOrder[1],
    );
  });

  it("AC2: the Verlauf says what was found in dev", async () => {
    const runClaude = runs(WORK_DONE, {
      ok: true,
      report:
        "Habe geprüft.\nDEV-NACHWEIS: gelungen\n- /chat: Sitzung bleibt nach Reload erhalten\n- Worker-Status zeigt 'läuft'",
    });
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude }),
    );
    if (d.kind !== "success") throw new Error(`expected success: ${JSON.stringify(d)}`);
    expect(d.message).toContain("Nachweis in dev:");
    expect(d.message).toContain("Sitzung bleibt nach Reload erhalten");
    expect(d.message).toContain("Worker-Status zeigt 'läuft'");
  });

  it("AC3: a failed proof -> NOT done: error, parked under failed/, findings in the Verlauf", async () => {
    const runClaude = runs(WORK_DONE, {
      ok: true,
      report: "DEV-NACHWEIS: misslungen\n/chat verliert die Sitzung nach Reload.",
    });
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const writeRepoFile = writerFake();
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude, moveMd, writeRepoFile }),
    );
    if (d.kind !== "error") throw new Error("expected error");
    expect(d.message).toContain("Nachweis in dev misslungen");
    expect(d.message).toContain("verliert die Sitzung");
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/requirements/in-progress/req-001.md",
      "delivery/requirements/failed/req-001.md",
    );
    expect(moveMd.mock.calls.some((c) => String(c[2]).includes("/done/"))).toBe(false);
    // not done -> no Release-Info telling the operator it is
    expect(
      writeRepoFile.mock.calls.some(([, rel]) => rel.startsWith("delivery/release-info/")),
    ).toBe(false);
  });

  it("AC3: a proof run that reports no verdict, or dies, counts as failed", async () => {
    for (const proof of [
      { ok: true, report: "Ich habe mir das angesehen." },
      { ok: false, summary: "Timeout", report: "" },
    ]) {
      const d = await executeStep(
        repo,
        requirement,
        [],
        deps({ listReady: folders({ ready: [MD] }), runClaude: runs(WORK_DONE, proof) }),
      );
      expect(d.kind).toBe("error");
      if (d.kind === "error") expect(d.message).toContain("Nachweis in dev misslungen");
    }
  });

  it("AC4: logic only -> no proof asked for: no probe, one Claude run, done as before", async () => {
    const runClaude = runs(LOGIC_ONLY, { ok: true, report: "" });
    const probeDev = vi.fn(async (_url: string | null) => ({ ok: true }) as const);
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude, probeDev }),
    );
    expect(d.kind).toBe("success");
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(probeDev).not.toHaveBeenCalled();
    if (d.kind === "success") expect(d.message).not.toContain("Nachweis");
  });

  // bug-054: req-067 landete fertig in failed/, weil in dev kein Worker läuft,
  // an dem sich sein Verhalten zeigen ließe.
  it("bug-054: worker behaviour -> no push for a proof, done, and the Verlauf says the proof is due at the next real run", async () => {
    const WORKER = `Alles abgehakt.\nLAUFZEITVERHALTEN: Worker\n\n${RELEASE_INFO_MARKER}\nDie volle Prüfung läuft nur noch einmal.`;
    const runClaude = runs(WORKER, { ok: true, report: "DEV-NACHWEIS: misslungen\nkein Worker in dev" });
    const probeDev = vi.fn(async (_url: string | null) => ({ ok: false, reason: "aus" }) as const);
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude, probeDev, moveMd }),
    );
    if (d.kind !== "success") throw new Error(`expected success: ${JSON.stringify(d)}`);
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(probeDev).not.toHaveBeenCalled();
    expect(d.message).toContain(WORKER_PROOF_DEFERRED_MESSAGE);
    expect(moveMd.mock.calls.some((c) => String(c[2]).includes("/failed/"))).toBe(false);
    expect(moveMd).toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/requirements/in-progress/req-001.md",
      "delivery/requirements/done/req-001.md",
    );
  });

  it("AC4: bugs are out of scope — no proof even when the run says runtime behaviour", async () => {
    const runClaude = runs(WORK_DONE, { ok: true, report: "" });
    const probeDev = vi.fn(async (_url: string | null) => ({ ok: true }) as const);
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: folders({ ready: ["bug-001.md"] }), runClaude, probeDev }),
    );
    expect(d.kind).toBe("success");
    expect(probeDev).not.toHaveBeenCalled();
  });

  it("AC5: dev not reachable -> NOT done, the Verlauf names the unreachability, no proof run", async () => {
    const runClaude = runs(WORK_DONE, { ok: true, report: "DEV-NACHWEIS: gelungen" });
    const probeDev = vi.fn(async (_url: string | null) => ({
      ok: false as const,
      reason: "https://dev.appbaua.com antwortet mit HTTP 530 — 10 Versuch(e)",
    }));
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude, probeDev, moveMd }),
    );
    if (d.kind !== "error") throw new Error("expected error");
    expect(d.message).toContain("dev-Umgebung nicht erreichbar");
    expect(d.message).toContain("HTTP 530");
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/requirements/in-progress/req-001.md",
      "delivery/requirements/failed/req-001.md",
    );
  });

  it("AC5: the proof run itself finds dev unreachable -> same", async () => {
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude: runs(WORK_DONE, {
          ok: true,
          report: "DEV-NACHWEIS: unerreichbar\ncurl: (7) Failed to connect",
        }),
      }),
    );
    if (d.kind !== "error") throw new Error("expected error");
    expect(d.message).toContain("dev-Umgebung nicht erreichbar");
  });

  it("AC6: no access key and no password in the proof the Verlauf carries", async () => {
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        token: "ghp_abcdefghijklmnopqrstuvwxyz0123456789",
        listReady: folders({ ready: [MD] }),
        runClaude: runs(WORK_DONE, {
          ok: true,
          report: [
            "DEV-NACHWEIS: gelungen",
            "- angemeldet mit passwort=Geheim123! am Login",
            "- Cookie: appbaua_session=s3cr3tsessionvalue",
            "- Remote ghp_abcdefghijklmnopqrstuvwxyz0123456789 gelesen",
            "- API_KEY: sk-ant-abcdefghijklmnopqrstuv",
          ].join("\n"),
        }),
      }),
    );
    if (d.kind !== "success") throw new Error("expected success");
    expect(d.message).toContain("angemeldet");
    for (const secret of [
      "Geheim123!",
      "s3cr3tsessionvalue",
      "ghp_abcdefghijklmnopqrstuvwxyz0123456789",
      "sk-ant-abcdefghijklmnopqrstuv",
    ]) {
      expect(d.message).not.toContain(secret);
    }
  });
});

// bug-045: der Worker kommt in dev hinter die Anmeldung und erfährt, welcher
// Stand dort läuft; scheitert ein Nachweis nur am fehlenden Zugang, ist das
// Requirement nicht fehlgeschlagen.
describe("executeStep — Nachweis in dev: Zugang und laufender Stand (bug-045)", () => {
  const MD = "req-001.md";
  const WORK_DONE = `Alles abgehakt.\nLAUFZEITVERHALTEN: ja\n\n${RELEASE_INFO_MARKER}\nDie Einstellungen stehen untereinander.`;
  const KEY = "k".repeat(16) + "Q7v2Lr9xT4mWz8Pn3b";

  function runs(proofReport: string) {
    return vi
      .fn(async (_dir: string, _prompt: string, _opts?: unknown) => ({
        ok: true,
        summary: "done",
        report: WORK_DONE,
      }))
      .mockImplementationOnce(async () => ({ ok: true, summary: "done", report: WORK_DONE }))
      .mockImplementationOnce(async () => ({ ok: true, summary: "geprüft", report: proofReport }));
  }

  it("repro: ein Nachweis, der nur an der Anmeldung scheitert, macht das Requirement NICHT zum Fehlschlag", async () => {
    const runClaude = runs(
      [
        "DEV-NACHWEIS: ohne Zugang",
        "- /api/version meldet 282a765",
        "- Einstellungen auf dem iPhone: nicht geprüft, Seite nur nach Anmeldung erreichbar",
      ].join("\n"),
    );
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude, moveMd }),
    );
    if (d.kind !== "success") throw new Error(`expected success: ${JSON.stringify(d)}`);
    expect(d.message).toContain("Nachweis in dev ohne Zugang zu Teilen");
    expect(d.message).toContain("nicht geprüft, Seite nur nach Anmeldung erreichbar");
    expect(moveMd).toHaveBeenCalledWith(
      "/work/appbaua",
      "delivery/requirements/in-progress/req-001.md",
      "delivery/requirements/done/req-001.md",
    );
    expect(moveMd.mock.calls.some((c) => String(c[2]).includes("/failed/"))).toBe(false);
  });

  it("mit Nachweis-Schlüssel: der Lauf erfährt, wie er hinter die Anmeldung kommt — der Schlüssel selbst steht nicht im Prompt und nicht im Verlauf", async () => {
    const runClaude = runs(`DEV-NACHWEIS: gelungen\nangemeldet mit ${KEY}, /einstellungen zeigt alles untereinander`);
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude, devProofKey: vi.fn(() => KEY) }),
    );
    if (d.kind !== "success") throw new Error("expected success");
    const proofPrompt = runClaude.mock.calls[1][1];
    expect(proofPrompt).toContain("$DEV_PROOF_KEY");
    expect(proofPrompt).toContain("/api/auth/proof-session");
    expect(proofPrompt).not.toContain(KEY);
    expect(d.message).toContain("/einstellungen zeigt alles untereinander");
    expect(d.message).not.toContain(KEY);
  });

  it("ohne Nachweis-Schlüssel sagt der Prompt das, statt einen Zugang vorzugaukeln", async () => {
    const runClaude = runs("DEV-NACHWEIS: gelungen\nok");
    await executeStep(repo, requirement, [], deps({ listReady: folders({ ready: [MD] }), runClaude }));
    const proofPrompt = runClaude.mock.calls[1][1];
    expect(proofPrompt).toContain("kein Nachweis-Schlüssel eingerichtet");
    expect(proofPrompt).toContain("ohne Zugang");
  });

  it("wartet auf den eben gepushten Stand und nennt ihn dem Nachweis-Lauf als belegt", async () => {
    const runClaude = runs("DEV-NACHWEIS: gelungen\nok");
    const awaitDevCommit = vi.fn(
      async (_url: string, _c: string | null): Promise<DevCommitState> => ({
        state: "läuft",
        running: "282a765f00",
      }),
    );
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude, awaitDevCommit }),
    );
    expect(d.kind).toBe("success");
    expect(awaitDevCommit).toHaveBeenCalledWith("https://dev.appbaua.com", "282a765");
    expect(awaitDevCommit.mock.invocationCallOrder[0]).toBeLessThan(
      runClaude.mock.invocationCallOrder[1],
    );
    expect(runClaude.mock.calls[1][1]).toContain("meldet 282a765f00");
  });

  it("liefert dev nach dem Warten noch einen anderen Stand aus: kein Nachweis-Lauf, nicht fertig, der Verlauf nennt beide Stände", async () => {
    const runClaude = runs("DEV-NACHWEIS: gelungen\nok");
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        moveMd,
        awaitDevCommit: vi.fn(
          async (): Promise<DevCommitState> => ({ state: "alt", running: "ef77799aaaa" }),
        ),
      }),
    );
    if (d.kind !== "error") throw new Error("expected error");
    expect(d.message).toContain("dev liefert den neuen Stand nicht aus");
    expect(d.message).toContain("ef77799aaaa");
    expect(d.message).toContain("282a765");
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/requirements/in-progress/req-001.md",
      "delivery/requirements/failed/req-001.md",
    );
  });
});

// req-080: der Nachweis prüft seine Voraussetzungen, bevor er beginnt.
describe("executeStep — Voraussetzungen des Nachweises (req-080)", () => {
  const MD = "req-001.md";
  const WORK_DONE = `Alles abgehakt.\nLAUFZEITVERHALTEN: ja\n\n${RELEASE_INFO_MARKER}\nDie Einstellungen stehen untereinander.`;
  const DEVOPS_URL =
    "## Environments\n\n| Environment | Branch | URL |\n|---|---|---|\n| dev | dev | https://dev.appbaua.com |\n";
  const KEY = "k".repeat(16) + "Q7v2Lr9xT4mWz8Pn3b";

  function runs(proofReport = "DEV-NACHWEIS: gelungen\nok") {
    return vi
      .fn(async (_dir: string, _prompt: string, _opts?: unknown) => ({
        ok: true,
        summary: "done",
        report: WORK_DONE,
      }))
      .mockImplementationOnce(async () => ({ ok: true, summary: "done", report: WORK_DONE }))
      .mockImplementationOnce(async () => ({ ok: true, summary: "geprüft", report: proofReport }));
  }
  const devopsReader = (content: string | null) =>
    vi.fn(async (_dir: string, rel: string) => (rel === "delivery/devops.md" ? content : null));
  const movedTo = (moveMd: ReturnType<typeof vi.fn>) => moveMd.mock.calls.map((c) => String(c[2]));

  it("AC1-3: keine dev-URL — der Verlauf nennt den Grund, das Requirement liegt in done/, kein Nachweis-Lauf", async () => {
    const runClaude = runs();
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const awaitDevCommit = vi.fn(async (): Promise<DevCommitState> => ({ state: "unbekannt" }));
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        moveMd,
        awaitDevCommit,
        readRepoFile: devopsReader("# DevOps\n\nnoch nichts eingerichtet\n"),
        probeDev: (url) => probeDev(url),
      }),
    );
    if (d.kind !== "success") throw new Error(`expected success: ${JSON.stringify(d)}`);
    expect(d.message).toContain("keine dev-URL in delivery/devops.md hinterlegt");
    expect(d.message).toContain(DEV_PROOF_SKIPPED_LABEL);
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(awaitDevCommit).not.toHaveBeenCalled();
    expect(movedTo(moveMd)).toContain("delivery/requirements/done/req-001.md");
    expect(movedTo(moveMd).some((t) => t.includes("/failed/"))).toBe(false);
  });

  it("AC4: dev verlangt eine Anmeldung, kein Nachweis-Zugang hinterlegt — fehlender Zugang als Grund, done/", async () => {
    const runClaude = runs();
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const fetchImpl = vi.fn(async (url: string) =>
      String(url).endsWith("/api/health")
        ? new Response(JSON.stringify({ error: "nicht angemeldet" }), { status: 200 })
        : new Response("", { status: 200 }),
    );
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        moveMd,
        readRepoFile: devopsReader(DEVOPS_URL),
        devNeedsLogin: (url) => devNeedsLogin(url, { fetchImpl: fetchImpl as unknown as typeof fetch }),
      }),
    );
    if (d.kind !== "success") throw new Error(`expected success: ${JSON.stringify(d)}`);
    expect(d.message).toContain(NO_PROOF_KEY_REASON);
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(movedTo(moveMd)).toContain("delivery/requirements/done/req-001.md");
  });

  it("AC10: zwei fehlende Voraussetzungen — der Verlauf nennt beide einzeln", async () => {
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude: runs(),
        readRepoFile: devopsReader(DEVOPS_URL),
        devNeedsLogin: vi.fn(async () => true),
      }),
    );
    if (d.kind !== "success") throw new Error(`expected success: ${JSON.stringify(d)}`);
    expect(d.message).toContain(`${MISSING_PREREQUISITE_LABEL}: ${NO_PROOF_KEY_REASON}`);
    expect(d.message).toContain(`${MISSING_PREREQUISITE_LABEL}: ${NO_ACCESS_SECTION_REASON}`);
  });

  it("Anmeldung UND Zugang hinterlegt (Schlüssel + Abschnitt) — der Nachweis läuft normal", async () => {
    const runClaude = runs();
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        readRepoFile: devopsReader(`${DEVOPS_URL}\n## Nachweis-Zugang (bug-045)\n\nPOST /api/auth/proof-session\n`),
        devNeedsLogin: vi.fn(async () => true),
        devProofKey: vi.fn(() => KEY),
      }),
    );
    expect(d.kind).toBe("success");
    expect(runClaude).toHaveBeenCalledTimes(2);
    if (d.kind === "success") expect(d.message).not.toContain(KEY);
  });

  it("AC5: dev antwortet ohne Anmeldung — der Nachweis läuft normal, auch ohne Nachweis-Zugang", async () => {
    const runClaude = runs("DEV-NACHWEIS: gelungen\n/start zeigt die Liste");
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        readRepoFile: devopsReader(DEVOPS_URL),
        devNeedsLogin: (url) => devNeedsLogin(url, { fetchImpl: fetchImpl as unknown as typeof fetch }),
      }),
    );
    if (d.kind !== "success") throw new Error(`expected success: ${JSON.stringify(d)}`);
    expect(runClaude).toHaveBeenCalledTimes(2);
    expect(d.message).toContain("Nachweis in dev: /start zeigt die Liste");
    expect(d.message).not.toContain(DEV_PROOF_SKIPPED_LABEL);
  });

  it("AC6/7: dev meldet seinen Stand nicht — der Nachweis läuft, der Verlauf vermerkt es, der Lauf soll nicht warten", async () => {
    const runClaude = runs();
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        awaitDevCommit: vi.fn(async (): Promise<DevCommitState> => ({ state: "unbekannt" })),
      }),
    );
    if (d.kind !== "success") throw new Error(`expected success: ${JSON.stringify(d)}`);
    expect(runClaude).toHaveBeenCalledTimes(2);
    expect(d.message).toContain(DEV_STATE_UNCONFIRMED_MESSAGE);
    const proofPrompt = runClaude.mock.calls[1][1];
    expect(proofPrompt).toContain("Warte NICHT auf");
    expect(proofPrompt).not.toMatch(/warte notfalls/i);
  });

  it("AC6: meldet dev seinen Stand, vermerkt der Verlauf nichts Unbestätigtes", async () => {
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude: runs(),
        awaitDevCommit: vi.fn(async (): Promise<DevCommitState> => ({ state: "läuft", running: "282a765" })),
      }),
    );
    if (d.kind !== "success") throw new Error("expected success");
    expect(d.message).not.toContain(DEV_STATE_UNCONFIRMED_MESSAGE);
  });

  it("AC8: dev antwortet nicht — Urteil unerreichbar, failed/, kein Nachweis-Lauf", async () => {
    const runClaude = runs();
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        moveMd,
        probeDev: vi.fn(async () => ({ ok: false as const, reason: "https://dev.appbaua.com antwortet nicht" })),
      }),
    );
    if (d.kind !== "error") throw new Error("expected error");
    expect(d.message).toContain(DEV_UNREACHABLE_MESSAGE);
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/requirements/in-progress/req-001.md",
      "delivery/requirements/failed/req-001.md",
    );
  });

  it("AC9: dev liefert nachweislich einen älteren Stand — Urteil misslungen, failed/", async () => {
    const runClaude = runs();
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        moveMd,
        awaitDevCommit: vi.fn(async (): Promise<DevCommitState> => ({ state: "alt", running: "ef77799aaaa" })),
      }),
    );
    if (d.kind !== "error") throw new Error("expected error");
    expect(d.message).toContain("Nachweis in dev misslungen");
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/requirements/in-progress/req-001.md",
      "delivery/requirements/failed/req-001.md",
    );
  });
});

// req-063: das Zeitlimit eines Laufs kommt aus den Einstellungen.
describe("Zeitlimit eines Laufs (req-063)", () => {
  it("6 Stunden eingestellt → der Lauf bekommt 6 Stunden, nicht weniger", async () => {
    const runClaude = vi.fn(async (..._a: unknown[]) => ({ ok: true, summary: "done", report: "" }));
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: runClaude as never,
        getRunTimeoutMs: vi.fn(async () => 6 * 60 * 60_000),
      }),
    );
    expect(runClaude).toHaveBeenCalled();
    for (const call of runClaude.mock.calls) {
      expect((call[2] as { timeoutMs?: number }).timeoutMs).toBe(6 * 60 * 60_000);
    }
  });

  it("ein laufender Lauf behält seine Grenze, wenn das Limit währenddessen geändert wird", async () => {
    let setting = 2 * 60 * 60_000;
    const getRunTimeoutMs = vi.fn(async () => setting);
    const seen: (number | undefined)[] = [];
    const runClaude = vi.fn(async (_dir: string, _p: string, opts?: { timeoutMs?: number }) => {
      seen.push(opts?.timeoutMs);
      // Der Betreiber ändert das Limit, während dieser Lauf läuft.
      setting = 6 * 60 * 60_000;
      return { ok: true, summary: "done", report: "" };
    });
    // Rot beim ersten Mal → derselbe Schritt startet Claude ein zweites Mal
    // zum Reparieren (req-019); auch das gehört noch zu diesem Lauf.
    let gate = 0;
    const runTestGate = vi.fn(async () => (gate++ === 0 ? red("1 Test rot") : green()));
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: runClaude as never,
        getRunTimeoutMs,
        runTestGate: runTestGate as never,
      }),
    );
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen.every((ms) => ms === 2 * 60 * 60_000)).toBe(true);
    expect(getRunTimeoutMs).toHaveBeenCalledTimes(1);

    // Der nächste Lauf bekommt das neue Limit.
    seen.length = 0;
    await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: runClaude as never,
        getRunTimeoutMs,
      }),
    );
    expect(seen[0]).toBe(6 * 60 * 60_000);
  });

  it("an der Zeitgrenze gescheitert → der Verlauf nennt Grund und Grenze, das Paket geht nach failed/", async () => {
    const moveMd = vi.fn(async (..._a: unknown[]) => {});
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        runClaude: vi.fn(async () => ({
          ok: false,
          summary: "Claude-Lauf: Timeout (Zeitgrenze 6 Std erreicht) — zuletzt: läuft noch",
          report: "",
        })),
        getRunTimeoutMs: vi.fn(async () => 6 * 60 * 60_000),
        moveMd: moveMd as never,
      }),
    );
    expect(d.kind).toBe("error");
    expect((d as { message: string }).message).toMatch(/Timeout \(Zeitgrenze 6 Std erreicht\)/);
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/bugs/ready/bug-001.md",
      "delivery/bugs/failed/bug-001.md",
    );
  });
});

// bug-044: ready/ is read on the worker's branch (dev) only. A package the
// operator put into ready/ on the default branch (main) that dev does not know
// at all never got picked up and never got a line in the Verlauf — the
// standstill looked like "nothing to do". Packages dev already worked off
// (main only waiting for the promotion) are not that case and stay silent.
describe("executeStep — package only on the default branch (bug-044)", () => {
  const strandedReq = vi.fn(async (_dir: string, _branch: string, _base: string) => ({
    branch: "main",
    mds: ["req-070-nur-auf-main.md"],
  }));

  it("an empty ready/ on dev with a package only on main says so in the Verlauf", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "done", report: "" }));
    const findStranded = vi.fn(strandedReq);
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders(), findStranded, runClaude }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") return;
    expect(d.message).toContain(STRANDED_MESSAGE);
    expect(d.message).toContain("req-070-nur-auf-main.md");
    expect(d.message).toContain("main");
    expect(d.message).toContain("dev");
    expect(d.md).toBe("req-070-nur-auf-main.md");
    expect(findStranded).toHaveBeenCalledWith(PREPARED.dir, "dev", "delivery/requirements");
    expect(runClaude).not.toHaveBeenCalled();
  });

  it("works for bugs too", async () => {
    const findStranded = vi.fn(strandedReq);
    const d = await executeStep(repo, bug, [], deps({ listReady: folders(), findStranded }));
    expect(d.kind).toBe("error");
    expect(findStranded).toHaveBeenCalledWith(PREPARED.dir, "dev", "delivery/bugs");
  });

  it("says it once a day, not on every pass", async () => {
    const recent: RunLogEntry[] = [
      {
        id: 1,
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
        repo: repo.name,
        taskType: requirement.label,
        status: "error",
        message: `${STRANDED_MESSAGE} (${repo.name}): req-070-nur-auf-main.md …`,
        md: "req-070-nur-auf-main.md",
      },
    ];
    const d = await executeStep(
      repo,
      requirement,
      recent,
      deps({ listReady: folders(), findStranded: vi.fn(strandedReq) }),
    );
    expect(d.kind).toBe("skip");
  });

  it("stays a silent skip when main holds nothing dev does not know", async () => {
    const d = await executeStep(repo, requirement, [], deps({ listReady: folders() }));
    expect(d.kind).toBe("skip");
  });

  it("a look at main that blows up never turns into an error row", async () => {
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders(),
        findStranded: vi.fn(async () => {
          throw new Error("git kaputt");
        }),
      }),
    );
    expect(d.kind).toBe("skip");
  });

  it("does not look at main while dev has work waiting — that comes first", async () => {
    const findStranded = vi.fn(strandedReq);
    await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: ["req-001.md"] }), findStranded }),
    );
    expect(findStranded).not.toHaveBeenCalled();
  });
});

// req-065: die Begrenzung auf einmal pro Tag entfällt NUR für Business
// Requirements — dessen Tempo prüft die Worker-Schleife selbst.
describe("executeStep — einmal pro Tag (req-065)", () => {
  const ranTodayAs = (label: string, times = 1): RunLogEntry[] =>
    Array.from({ length: times }, (_, i) => ({
      id: i + 1,
      startedAt: new Date(2026, 6, 24, 9, i).toISOString(),
      endedAt: new Date(2026, 6, 24, 9, i).toISOString(),
      repo: "appbaua",
      taskType: label,
      status: "success" as const,
      message: "",
    }));

  it.each([doku, security, ideen, review])(
    "AC12: $label war heute schon erfolgreich → läuft heute NICHT noch einmal",
    async (type) => {
      const prepareRepo = vi.fn(async () => PREPARED);
      const d = await executeStep(repo, type, ranTodayAs(type.label), deps({ prepareRepo }));
      expect(d.kind).toBe("skip");
      expect(prepareRepo).not.toHaveBeenCalled();
    },
  );
});

describe("executeStep — Liegengebliebenes eines abgebrochenen Laufs (bug-047)", () => {
  it("der Verlauf nennt, was vor dem Lauf verworfen wurde", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        prepareRepo: vi.fn(async () => ({
          ...PREPARED,
          discarded: ["tests/plugins-tidy.test.ts"],
        })),
        listReady: folders({ ready: ["bug-001.md"] }),
      }),
    );
    expect(d.kind).toBe("success");
    expect(d.kind !== "skip" && d.message).toContain(
      "Liegengebliebenes eines abgebrochenen Laufs verworfen: tests/plugins-tidy.test.ts",
    );
  });

  it("ohne Liegengebliebenes bleibt die Meldung wie bisher", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({ listReady: folders({ ready: ["bug-001.md"] }) }),
    );
    expect(d.kind !== "skip" && d.message).not.toContain("Liegengebliebenes");
  });
});

// bug-050: Fehlt der Arbeits-Branch, beginnt der Schritt gar nicht — statt auf
// den Default-Branch auszuweichen, dort zu committen und es beim nächsten
// Reset zu verlieren. Und was ein früherer Lauf ungepusht liegen ließ, nennt
// der Verlauf.
describe("executeStep — kein Arbeits-Branch, ungepushte Commits (bug-050)", () => {
  const noBranch = () =>
    vi.fn(async () => {
      throw new NoWorkBranchError("main");
    });

  it("Repro: ohne Arbeits-Branch kein Claude-Lauf, kein Commit — und der Verlauf sagt, was fehlt", async () => {
    const runClaude = vi.fn(async () => ({ ok: true, summary: "done", report: "" }));
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf main gepusht" }));
    const d = await executeStep(
      repo,
      security,
      [],
      deps({ prepareRepo: noBranch(), runClaude, commitAndPush }),
    );

    expect(d.kind).toBe("error");
    if (d.kind !== "error") throw new Error(d.kind);
    expect(d.message.startsWith(`${NO_WORK_BRANCH_MESSAGE} (appbaua)`)).toBe(true);
    expect(d.message).toContain("Default-Branch `main`");
    expect(runClaude).not.toHaveBeenCalled();
    expect(commitAndPush).not.toHaveBeenCalled();
  });

  it("einmal am Tag gesagt, nicht bei jedem Durchgang je Task-Typ", async () => {
    const earlier: RunLogEntry = {
      id: 1,
      startedAt: new Date(2026, 6, 24, 9, 0, 0).toISOString(),
      endedAt: new Date(2026, 6, 24, 9, 0, 1).toISOString(),
      repo: "appbaua",
      taskType: "Bug",
      status: "error",
      message: `${NO_WORK_BRANCH_MESSAGE} (appbaua): …`,
    };
    const d = await executeStep(repo, security, [earlier], deps({ prepareRepo: noBranch() }));
    expect(d.kind).toBe("skip");
  });

  it("nachgeschobene Commits stehen beim Ergebnis des Schritts", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        listReady: folders({ ready: ["bug-001.md"] }),
        prepareRepo: vi.fn(async () => ({
          ...PREPARED,
          rescued: [{ message: "3 ungepushte(r) Commit(s) eines früheren Laufs auf dev nachgeschoben", onServer: true }],
        })),
      }),
    );
    if (d.kind === "skip") throw new Error("skip");
    expect(d.message).toContain("auf dev nachgeschoben");
  });

  it("hat der Schritt sonst nichts zu tun, bleibt nicht Angekommenes trotzdem sichtbar — als Fehler", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        prepareRepo: vi.fn(async () => ({
          ...PREPARED,
          rescued: [{ message: "2 ungepushte(r) Commit(s) eines früheren Laufs behalten, Push fehlgeschlagen: x", onServer: false }],
        })),
      }),
    );
    expect(d.kind).toBe("error");
    if (d.kind !== "error") throw new Error(d.kind);
    expect(d.message.startsWith(`${UNPUSHED_KEPT_MESSAGE} (appbaua)`)).toBe(true);
  });

  it("alles angekommen und nichts zu tun: der Schritt bleibt still", async () => {
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        prepareRepo: vi.fn(async () => ({
          ...PREPARED,
          rescued: [{ message: "1 ungepushte(r) Commit(s) eines früheren Laufs auf dev nachgeschoben", onServer: true }],
        })),
      }),
    );
    expect(d.kind).toBe("skip");
  });
});

// bug-051: Mitdenkas req-051 war fertig gebaut, aber auf einem Branch im
// Worktree. dev bekam den Code nie, der Nachweis prüfte einen Stand ohne die
// Arbeit — und das Paket landete in failed/, die .md danach in keinem Ordner.
describe("executeStep — Arbeit neben dem Arbeits-Branch (bug-051)", () => {
  const MD = "req-051.md";
  const WORK_DONE = `Alles abgehakt.\nLAUFZEITVERHALTEN: ja\n\n${RELEASE_INFO_MARKER}\nDas Postfach räumt sich auf.`;

  function runs(proofReport = "DEV-NACHWEIS: gelungen\nok") {
    return vi
      .fn(async (_dir: string, _prompt: string, _opts?: unknown) => ({
        ok: true,
        summary: "done",
        report: WORK_DONE,
      }))
      .mockImplementationOnce(async () => ({ ok: true, summary: "done", report: WORK_DONE }))
      .mockImplementationOnce(async () => ({ ok: true, summary: "geprüft", report: proofReport }));
  }

  it("Repro: die Branch-Stände werden VOR dem Lauf gemerkt und die Arbeit DANACH auf den Arbeits-Branch geholt — vor Prüfung und Push", async () => {
    const runClaude = runs();
    const tips = { dev: "282a765" };
    const branchTips = vi.fn(async (_dir: string) => tips as Record<string, string> | null);
    const bringWorkHome = vi.fn(async () => ({
      notes: ["Arbeit von req-051-wip auf dev geholt"],
      stranded: [] as string[],
    }));
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => green());
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        branchTips,
        bringWorkHome,
        runTestGate,
        commitAndPush,
      }),
    );
    expect(d.kind).toBe("success");
    expect(bringWorkHome).toHaveBeenCalledWith("/work/appbaua", "dev", tips, "tok");
    expect(branchTips.mock.invocationCallOrder[0]).toBeLessThan(runClaude.mock.invocationCallOrder[0]);
    expect(bringWorkHome.mock.invocationCallOrder[0]).toBeGreaterThan(runClaude.mock.invocationCallOrder[0]);
    expect(bringWorkHome.mock.invocationCallOrder[0]).toBeLessThan(runTestGate.mock.invocationCallOrder[0]);
    expect(bringWorkHome.mock.invocationCallOrder[0]).toBeLessThan(commitAndPush.mock.invocationCallOrder[0]);
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("Arbeit von req-051-wip auf dev geholt");
  });

  it("Repro: lässt sich die Arbeit nicht auf den Arbeits-Branch holen, gibt es keinen Nachweis gegen einen Stand ohne sie — der Verlauf nennt den Branch", async () => {
    const runClaude = runs();
    const moveMd = vi.fn(async (_dir: string, _from: string, _to: string) => {});
    const runTestGate = vi.fn(async (_dir: string, _stack: string | null) => green());
    const probe = vi.fn(async (_url: string | null) => ({ ok: true }) as const);
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        moveMd,
        runTestGate,
        probeDev: probe,
        bringWorkHome: vi.fn(async () => ({
          notes: ["Arbeit auf req-051-wip passt nicht konfliktfrei auf dev — der Branch req-051-wip ist auf dem Server gesichert"],
          stranded: ["req-051-wip"],
        })),
      }),
    );
    if (d.kind !== "error") throw new Error(d.kind);
    expect(d.message.startsWith(`${WORK_STRANDED_MESSAGE}: req-051-wip`)).toBe(true);
    expect(d.message).toContain("auf dem Server gesichert");
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(runTestGate).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
    expect(moveMd).toHaveBeenLastCalledWith(
      "/work/appbaua",
      "delivery/requirements/ready/req-051.md",
      "delivery/requirements/failed/req-051.md",
    );
  });

  it("Repro: trägt der gepushte Branch die Arbeit nicht, prüft kein Nachweis-Lauf — es zählt wie ein nicht erreichbares dev, nicht wie misslungene Kriterien", async () => {
    const runClaude = runs("DEV-NACHWEIS: misslungen\nder Code fehlt in 8d3da67");
    const probe = vi.fn(async (_url: string | null) => ({ ok: true }) as const);
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({
        listReady: folders({ ready: [MD] }),
        runClaude,
        probeDev: probe,
        workDelivered: vi.fn(async () => ({
          ok: false as const,
          reason: "die Arbeitskopie steht auf req-051-wip, gepusht wird dev",
        })),
      }),
    );
    if (d.kind !== "error") throw new Error(d.kind);
    expect(d.message).toContain("dev-Umgebung nicht erreichbar");
    expect(d.message).toContain(OWN_STATE_NOT_DELIVERED_MESSAGE);
    expect(d.message).toContain("req-051-wip");
    expect(d.message).not.toContain("misslungen");
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(probe).not.toHaveBeenCalled();
  });

  it("ein ordentlicher Lauf auf dev bleibt still: kein Zusatz im Verlauf", async () => {
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude: runs() }),
    );
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).not.toContain("gearbeitet");
    expect(d.message).not.toContain("geholt");
  });

  it("wiederkehrende Aufgaben ohne Arbeitspaket fassen Branches nicht an", async () => {
    const bringWorkHome = vi.fn(async () => ({ notes: [] as string[], stranded: [] as string[] }));
    const branchTips = vi.fn(async () => ({}) as Record<string, string> | null);
    const security = defaultTaskTypes().find((t) => t.id === "security")!;
    await executeStep(repo, security, [], deps({ bringWorkHome, branchTips }));
    expect(bringWorkHome).not.toHaveBeenCalled();
    expect(branchTips).not.toHaveBeenCalled();
  });
});

// bug-051: "Error: ENOENT … rename …/in-progress/req-051 -> …/failed/req-051"
// — und die .md lag danach in keinem Ordner. Beim Parken darf sie nie
// verschwinden.
describe("executeStep — Parken nach failed/ verliert die .md nicht (bug-051)", () => {
  const MD = "req-051.md";
  const WORK_DONE = `Alles abgehakt.\nLAUFZEITVERHALTEN: ja\n\n${RELEASE_INFO_MARKER}\nx`;
  const IN_PROGRESS = `delivery/requirements/in-progress/${MD}`;
  const READY = `delivery/requirements/ready/${MD}`;
  const FAILED = `delivery/requirements/failed/${MD}`;

  /** Ein Repo, in dem die .md nach dem Verwerfen an `after` liegt (oder nirgends). */
  function repoWhere(after: string | null) {
    // Liegt in ready/; der Schritt übernimmt sie nach in-progress/.
    const files = new Map<string, string>([[READY, "# req-051\n"]]);
    const readRepoFile = vi.fn(async (_dir: string, rel: string) => {
      if (rel === "delivery/devops.md") return DEVOPS_MD;
      return files.get(rel) ?? null;
    });
    const discardChanges = vi.fn(async (_dir: string) => {
      const content = files.get(IN_PROGRESS);
      files.delete(IN_PROGRESS);
      if (after && content) files.set(after, content);
    });
    const moveMd = vi.fn(async (_dir: string, from: string, to: string) => {
      const content = files.get(from);
      if (content === undefined) throw new Error(`ENOENT: no such file or directory, rename '${from}' -> '${to}'`);
      files.delete(from);
      files.set(to, content);
    });
    const writeRepoFile = vi.fn(async (_dir: string, rel: string, content: string) => {
      files.set(rel, content);
    });
    return { files, readRepoFile, discardChanges, moveMd, writeRepoFile };
  }

  const failingProof = () =>
    vi
      .fn(async (_dir: string, _prompt: string, _opts?: unknown) => ({ ok: true, summary: "done", report: WORK_DONE }))
      .mockImplementationOnce(async () => ({ ok: true, summary: "done", report: WORK_DONE }))
      .mockImplementationOnce(async () => ({ ok: true, summary: "geprüft", report: "DEV-NACHWEIS: misslungen\nnein" }));

  it("Repro: liegt die .md nach dem Verwerfen nicht mehr in in-progress/, sondern in ready/, wird sie von dort nach failed/ gelegt", async () => {
    const r = repoWhere(READY);
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude: failingProof(), ...r }),
    );
    if (d.kind !== "error") throw new Error(d.kind);
    expect(r.files.get(FAILED), d.message).toBe("# req-051\n");
    expect(d.message).toContain("nach failed/ verschoben");
  });

  it("Repro: ist die .md nach dem Verwerfen nirgends mehr, wird sie aus dem vorher gelesenen Inhalt in failed/ angelegt", async () => {
    const r = repoWhere(null);
    const d = await executeStep(
      repo,
      requirement,
      [],
      deps({ listReady: folders({ ready: [MD] }), runClaude: failingProof(), ...r }),
    );
    if (d.kind !== "error") throw new Error(d.kind);
    expect(r.files.get(FAILED), d.message).toBe("# req-051\n");
    expect(d.message).toContain("nach failed/ verschoben");
    expect(d.message).not.toContain("ENOENT");
  });
});

// bug-052: Mitdenkas bug-014 wurde dreimal "erfolgreich" bearbeitet und lag
// danach jedes Mal wieder in ready/ — der "abgearbeitet"-Commit enthielt nur
// die Release-Info. Ein Erfolg muss das Paket aus ready/ heraus bewegen; geht
// das nicht, ist es kein Erfolg.
describe("executeStep — ein erfolgreicher Lauf legt das Paket wirklich ab (bug-052)", () => {
  const MD = "bug-014.md";
  const READY = `delivery/bugs/ready/${MD}`;
  const IN_PROGRESS = `delivery/bugs/in-progress/${MD}`;
  const DONE = `delivery/bugs/done/${MD}`;
  const FAILED = `delivery/bugs/failed/${MD}`;
  const said = (d: StepDecision) => ("message" in d ? d.message : d.kind);
  const FINISHED = `Alles abgehakt.\n\n${RELEASE_INFO_MARKER}\nDie Knöpfe am Profilfoto gehen wieder.`;

  /**
   * Eine Arbeitskopie im Speicher. `duringRun` verändert sie, während Claude
   * läuft — so wie ein Lauf, der den Claim nach in-progress/ wieder
   * rückgängig macht. `blocked` lässt jedes Verschieben in diesen Ordner scheitern.
   */
  function workingCopy(opts: { duringRun?: (files: Map<string, string>) => void; blocked?: string; releaseInfos?: string[] } = {}) {
    const files = new Map<string, string>([[READY, "# bug-014\n"]]);
    const readRepoFile = vi.fn(async (_dir: string, rel: string) => files.get(rel) ?? null);
    const repoPathExists = vi.fn(async (_dir: string, rel: string) => files.has(rel));
    const moveMd = vi.fn(async (_dir: string, from: string, to: string) => {
      if (opts.blocked && to.startsWith(opts.blocked)) throw new Error(`EACCES: rename '${from}' -> '${to}'`);
      const content = files.get(from);
      if (content === undefined) throw new Error(`ENOENT: rename '${from}' -> '${to}'`);
      files.delete(from);
      files.set(to, content);
    });
    const writeRepoFile = vi.fn(async (_dir: string, rel: string, content: string) => {
      files.set(rel, content);
    });
    const runClaude = vi.fn(async () => {
      opts.duringRun?.(files);
      return { ok: true, summary: "done", report: FINISHED };
    });
    const ready = folders({ ready: [MD] });
    const listReady = vi.fn(async (dir: string, rel: string) =>
      rel === "delivery/release-info" ? (opts.releaseInfos ?? []) : ready(dir, rel),
    );
    return { files, readRepoFile, repoPathExists, moveMd, writeRepoFile, runClaude, listReady };
  }

  /** Der Lauf hat den Claim zurückgedreht: die .md liegt wieder in ready/. */
  const claimUndone = (files: Map<string, string>) => {
    files.set(READY, files.get(IN_PROGRESS)!);
    files.delete(IN_PROGRESS);
  };

  it("Normalfall: die .md wandert von in-progress/ nach done/", async () => {
    const w = workingCopy();
    const d = await executeStep(repo, bug, [], deps({ ...w }));
    if (d.kind !== "success") throw new Error(said(d));
    expect(w.files.has(DONE)).toBe(true);
    expect(w.files.has(READY)).toBe(false);
    expect(w.files.has(IN_PROGRESS)).toBe(false);
  });

  it("Repro: liegt die .md nach dem Lauf wieder in ready/, wird sie von dort nach done/ gelegt", async () => {
    const w = workingCopy({ duringRun: claimUndone });
    const d = await executeStep(repo, bug, [], deps({ ...w }));
    if (d.kind !== "success") throw new Error(said(d));
    expect(w.files.get(DONE)).toBe("# bug-014\n");
    expect(w.files.has(READY)).toBe(false);
  });

  it("hat Claude sie selbst nach done/ gelegt, ist das ein Erfolg", async () => {
    const w = workingCopy({
      duringRun: (files) => {
        files.set(DONE, files.get(IN_PROGRESS)!);
        files.delete(IN_PROGRESS);
      },
    });
    const d = await executeStep(repo, bug, [], deps({ ...w }));
    if (d.kind !== "success") throw new Error(said(d));
    expect(w.files.has(DONE)).toBe(true);
  });

  it("Repro: lässt sie sich nicht nach done/ verschieben, ist der Lauf KEIN Erfolg und das Paket landet in failed/", async () => {
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    const w = workingCopy({ duringRun: claimUndone, blocked: "delivery/bugs/done/" });
    const d = await executeStep(repo, bug, [], deps({ ...w, commitAndPush }));
    if (d.kind !== "error") throw new Error(`kein Fehler: ${said(d)}`);
    expect(d.message).toContain(PHASE_FILE_MOVE);
    expect(d.message).toContain("ready/");
    expect(w.files.has(READY)).toBe(false);
    expect(w.files.get(FAILED)).toBe("# bug-014\n");
    // Kein "abgearbeitet"-Commit, der nur die Release-Info trägt.
    expect(commitAndPush.mock.calls.map((c) => (c as unknown[])[1])).not.toContain(`worker: ${MD} abgearbeitet`);
  });

  it("ist die .md nirgends — auch nicht in done/ —, ist der Lauf KEIN Erfolg", async () => {
    const w = workingCopy({ duringRun: (files) => files.clear() });
    const d = await executeStep(repo, bug, [], deps({ ...w }));
    if (d.kind !== "error") throw new Error(`kein Fehler: ${said(d)}`);
    expect(d.message).toContain(PHASE_FILE_MOVE);
    expect(d.message).toContain("nicht in done/ angekommen");
  });

  it("Repro: scheitert der Push von Claudes eigenen Commits, ist der Lauf KEIN Erfolg", async () => {
    const w = workingCopy();
    const d = await executeStep(
      repo,
      bug,
      [],
      deps({
        ...w,
        commitAndPush: vi.fn(async () => ({ pushed: false, detail: NO_CHANGES_DETAIL })),
        pushStages: vi.fn(async () => ({
          pushed: 0,
          detail: "2 Etappe(n) liegen lokal, Push fehlgeschlagen: rejected",
        })),
      }),
    );
    if (d.kind !== "error") throw new Error(`kein Fehler: ${said(d)}`);
    expect(d.message).toContain(PUSH_FAILED_MESSAGE);
    expect(d.message).toContain("Push fehlgeschlagen: rejected");
  });

  it("Repro: eine vorhandene Release-Info zum selben Paket wird nicht überschrieben, sondern gemeldet", async () => {
    // Derselbe Tag wie `now` — genau der Fall, in dem bisher still überschrieben wurde.
    const w = workingCopy({ releaseInfos: ["2026-07-24-bug-014.md", "2026-07-24-bug-0140.md"] });
    w.files.set("delivery/release-info/2026-07-24-bug-014.md", "alt");
    const d = await executeStep(repo, bug, [], deps({ ...w }));
    if (d.kind !== "success") throw new Error(said(d));
    expect(w.files.get("delivery/release-info/2026-07-24-bug-014.md")).toBe("alt");
    expect(d.message).toContain(RELEASE_INFO_EXISTS_MESSAGE);
    expect(d.message).toContain("delivery/release-info/2026-07-24-bug-014.md");
    expect(d.message).not.toContain("bug-0140");
  });

  it("auch eine Release-Info von einem früheren Tag ist ein Warnsignal", async () => {
    const w = workingCopy({ releaseInfos: ["2026-07-20-bug-014.md"] });
    const d = await executeStep(repo, bug, [], deps({ ...w }));
    if (d.kind !== "success") throw new Error(said(d));
    expect(d.message).toContain(RELEASE_INFO_EXISTS_MESSAGE);
    expect(w.writeRepoFile.mock.calls.some(([, rel]) => rel.startsWith("delivery/release-info/"))).toBe(false);
  });

  it("ohne frühere Release-Info wird sie wie gewohnt geschrieben", async () => {
    const w = workingCopy({ releaseInfos: ["2026-07-20-bug-013.md"] });
    const d = await executeStep(repo, bug, [], deps({ ...w }));
    if (d.kind !== "success") throw new Error(said(d));
    expect(d.message).not.toContain(RELEASE_INFO_EXISTS_MESSAGE);
    expect(w.files.has("delivery/release-info/2026-07-24-bug-014.md")).toBe(true);
  });
});

describe("bug-061: parkedOnly", () => {
  it("ein nach failed/ geparktes Paket betrifft nur sich selbst", async () => {
    const { parkedOnly } = await import("./execute-step");
    expect(
      parkedOnly({ kind: "error", md: "req-097.md", message: "Nachweis misslungen — req-097.md nach failed/ verschoben (gepusht)" }),
    ).toBe(true);
    expect(
      parkedOnly({ kind: "error", md: "req-097.md", message: "x — req-097.md konnte nicht nach failed/ verschoben werden: kaputt" }),
    ).toBe(false);
    expect(parkedOnly({ kind: "error", md: "req-097.md", message: "Repo vorbereiten fehlgeschlagen (m): x" })).toBe(false);
    expect(parkedOnly({ kind: "error", md: null, message: "req-097.md nach failed/ verschoben (x)" })).toBe(false);
    expect(parkedOnly({ kind: "skip" })).toBe(false);
  });
});
