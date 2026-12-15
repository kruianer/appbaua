import { describe, it, expect } from "vitest";
import { isClaudeTimeout } from "./network-abort";
import {
  ABORTED_MESSAGE,
  timeoutMessage,
  CLAUDE_TIMEOUT_MS,
  createActivityStream,
  createLiveTail,
  docPrompt,
  feedbackPrompt,
  devProofPrompt,
  fileTaskPrompt,
  ideaPrompt,
  isAborted,
  lastLines,
  recurringPrompt,
  runClaude,
  securityPrompt,
  LIVE_TAIL_LINES,
  NO_FEEDBACK_ACTION_MESSAGE,
  NO_IDEA_MESSAGE,
  NO_SELF_ASSIGN_MESSAGE,
  OOM_KILL_MESSAGE,
  selfAssignPrompt,
} from "./claude-runner";
import { ABORT_EXIT_CODE } from "./workspace";
import { SECURITY_OK_MESSAGE } from "./security-report";
import { RELEASE_INFO_MARKER } from "./release-info";
import type { run } from "./workspace";

// Live output of a running Claude step (req-008): only the last ~50 lines, and
// at most about once per second.

describe("lastLines", () => {
  it("returns everything when there are fewer lines than asked for", () => {
    expect(lastLines("a\nb", 5)).toBe("a\nb");
  });

  it("keeps only the last n lines", () => {
    expect(lastLines("1\n2\n3\n4\n5", 2)).toBe("4\n5");
  });

  it("defaults to the configured tail length", () => {
    const many = Array.from({ length: 200 }, (_, i) => `l${i}`).join("\n");
    expect(lastLines(many).split("\n")).toHaveLength(LIVE_TAIL_LINES);
  });
});

describe("createLiveTail", () => {
  it("emits the first chunk immediately", () => {
    const seen: string[] = [];
    const push = createLiveTail((t) => seen.push(t), { now: () => 0 });
    push("hallo");
    expect(seen).toEqual(["hallo"]);
  });

  it("throttles to one emit per interval and always sends the current tail", () => {
    const seen: string[] = [];
    let t = 0;
    const push = createLiveTail((x) => seen.push(x), {
      intervalMs: 1000,
      now: () => t,
    });
    push("a");
    push("b"); // same instant -> throttled away
    t = 999;
    push("c"); // still inside the window
    t = 1000;
    push("d"); // window elapsed -> current full tail
    expect(seen).toEqual(["a", "abcd"]);
  });

  it("keeps only the last n lines of everything seen so far", () => {
    const seen: string[] = [];
    let t = 0;
    const push = createLiveTail((x) => seen.push(x), {
      intervalMs: 1000,
      lines: 3,
      now: () => t,
    });
    push("1\n2\n3\n");
    t = 1000;
    push("4\n5\n");
    expect(seen[seen.length - 1]).toBe("4\n5\n");
  });
});

describe("runClaude live output", () => {
  /** Fake process that pushes two chunks a second apart, then succeeds. */
  const streamingRun =
    (clock: { t: number }): typeof run =>
    async (_cmd, _args, opts = {}) => {
      opts.onData?.("Zeile 1\n");
      clock.t += 1000;
      opts.onData?.("Zeile 2\n");
      return { ok: true, code: 0, stdout: "Zeile 1\nZeile 2\n", stderr: "" };
    };

  it("forwards the throttled tail to onOutput", async () => {
    const clock = { t: 0 };
    const seen: string[] = [];
    const out = await runClaude("/repo", "prompt", {
      runImpl: streamingRun(clock),
      onOutput: (tail) => seen.push(tail),
      now: () => clock.t,
    });
    expect(out.ok).toBe(true);
    expect(seen).toEqual(["Zeile 1\n", "Zeile 1\nZeile 2\n"]);
  });

  it("req-049: caps onOutput at LIVE_TAIL_LINES by default, but a caller can lift the cap via tailLines", async () => {
    const lineCount = LIVE_TAIL_LINES + 20;
    const manyLines = `${Array.from({ length: lineCount }, (_, i) => `Zeile ${i}`).join("\n")}\n`;
    const runImpl: typeof run = async (_cmd, _args, opts = {}) => {
      opts.onData?.(manyLines);
      return { ok: true, code: 0, stdout: manyLines, stderr: "" };
    };

    let capped = "";
    await runClaude("/repo", "prompt", { runImpl, onOutput: (tail) => (capped = tail) });
    expect(capped.trim().split("\n").length).toBeLessThanOrEqual(LIVE_TAIL_LINES);
    expect(capped).not.toContain("Zeile 0\n");

    let uncapped = "";
    await runClaude("/repo", "prompt", {
      runImpl,
      onOutput: (tail) => (uncapped = tail),
      tailLines: Number.POSITIVE_INFINITY,
    });
    expect(uncapped.trim().split("\n")).toHaveLength(lineCount);
  });

  it("passes no stream listener when nobody wants the live output", async () => {
    let sawListener = true;
    const runImpl: typeof run = async (_cmd, _args, opts = {}) => {
      sawListener = opts.onData !== undefined;
      return { ok: true, code: 0, stdout: "ok", stderr: "" };
    };
    await runClaude("/repo", "prompt", { runImpl });
    expect(sawListener).toBe(false);
  });
});

// req-040: the Chat feature continues a conversation across separate CLI
// invocations via the CLI's own --resume/--session-id flags.
describe("runClaude session continuation (req-040)", () => {
  it("passes --session-id to start a NEW session under a caller-chosen id", async () => {
    let seenArgs: string[] = [];
    const runImpl: typeof run = async (_cmd, args) => {
      seenArgs = args;
      return { ok: true, code: 0, stdout: "ok", stderr: "" };
    };
    await runClaude("/repo", "prompt", { runImpl, sessionId: "abc-123" });
    expect(seenArgs).toContain("--session-id");
    expect(seenArgs[seenArgs.indexOf("--session-id") + 1]).toBe("abc-123");
    expect(seenArgs).not.toContain("--resume");
  });

  it("passes --resume to continue an existing session", async () => {
    let seenArgs: string[] = [];
    const runImpl: typeof run = async (_cmd, args) => {
      seenArgs = args;
      return { ok: true, code: 0, stdout: "ok", stderr: "" };
    };
    await runClaude("/repo", "prompt", { runImpl, resume: "abc-123" });
    expect(seenArgs).toContain("--resume");
    expect(seenArgs[seenArgs.indexOf("--resume") + 1]).toBe("abc-123");
    expect(seenArgs).not.toContain("--session-id");
  });

  it("passes neither flag when the call names no session (worker's own calls)", async () => {
    let seenArgs: string[] = [];
    const runImpl: typeof run = async (_cmd, args) => {
      seenArgs = args;
      return { ok: true, code: 0, stdout: "ok", stderr: "" };
    };
    await runClaude("/repo", "prompt", { runImpl });
    expect(seenArgs).not.toContain("--resume");
    expect(seenArgs).not.toContain("--session-id");
  });
});

// bug-001: the Aktivität tab used to show nothing but the CLI's stdin warning
// for minutes, because print mode writes to stdout only at the very end. The
// run now asks for the structured event stream and closes stdin.

// req-046: the prompt is the only place that can tell Claude what the
// Release-Info has to contain and how to separate it from the rest of its
// answer — execute-step.ts only extracts text after RELEASE_INFO_MARKER.
describe("fileTaskPrompt — Release-Info (req-046)", () => {
  const p = fileTaskPrompt("delivery/bugs/ready/bug-001.md");

  it("asks to end the final answer with the marker", () => {
    expect(p).toContain(RELEASE_INFO_MARKER);
  });

  it("asks for the operator's language, not a technical one", () => {
    expect(p).toContain("Betreiber der App");
    expect(p).toContain("nicht technisch");
  });

  it("asks how to notice a feature without its own UI", () => {
    expect(p).toContain("ohne eigene");
    expect(p).toContain("Oberfläche");
  });

  it("asks to name a required manual step", () => {
    expect(p).toContain("Muss er selbst etwas tun");
  });

  it("forbids file names and test counts after the marker", () => {
    expect(p).toContain("KEINE");
    expect(p).toContain("Dateinamen");
    expect(p).toContain("Testzahlen");
  });

  it("says to leave the marker out when a criterion stays open", () => {
    expect(p).toContain("lass den");
    expect(p).toContain("Marker ganz weg");
  });
});

describe("recurringPrompt (req-010)", () => {
  it("names the task and asks for the complete report as the final answer", () => {
    const p = recurringPrompt("Code-Review");
    expect(p).toContain("Code-Review");
    expect(p).toContain("vollständigen Bericht");
    expect(p).toContain("Committe/pushe NICHT selbst.");
  });
});

// req-011: the Ideen task used to fall through to recurringPrompt ("Führe eine
// Ideen für dieses Repo durch"), which asks for a review report — not for an
// idea file. The prompt below is the only place that can rule out duplicates,
// already-implemented ideas and off-direction proposals, so each of those
// instructions is pinned here.
describe("ideaPrompt (req-011)", () => {
  const p = ideaPrompt({
    ideaDir: "delivery/idea",
    doneDir: "delivery/idea/done",
    directionFile: "delivery/idea-direction.md",
  });

  it("asks for exactly one new idea", () => {
    expect(p).toContain("GENAU EINE neue Idee");
  });

  it("AC: names the open ideas, the implemented ones and the direction as input", () => {
    expect(p).toContain("delivery/idea/");
    expect(p).toContain("delivery/idea/done/");
    expect(p).toContain("delivery/idea-direction.md");
  });

  it("AC: rules out duplicates of open and of already implemented ideas", () => {
    expect(p).toContain("Dublette");
    expect(p).toContain("umgesetzten Idee");
  });

  it("AC: falls back to a free proposal when there is no direction", () => {
    expect(p).toContain("gibt es keine Richtungs-Vorgabe");
  });

  it("AC: prescribes the shape of the idea file", () => {
    expect(p).toContain("Frontmatter");
    expect(p).toContain("titel, datum");
    expect(p).toContain("## Problem/Nutzen");
    expect(p).toContain("## Skizze");
  });

  it("AC: says what to do when there is no new idea — no file, fixed answer", () => {
    expect(p).toContain("lege KEINE Datei an");
    expect(p).toContain(NO_IDEA_MESSAGE);
  });

  it("leaves committing and pushing to the worker", () => {
    expect(p).toContain("Committe/pushe NICHT selbst.");
  });

  it("asks for no report — the idea file IS the result", () => {
    expect(p).not.toContain("Bericht");
  });
});

// req-047: the Selbstauftrag task's result is a finished Requirement, not a
// loose idea — it must read like one a human wrote, and it must respect the
// vision's Non-Goals, which nothing else in the pipeline enforces.
describe("selfAssignPrompt (req-047)", () => {
  const p = selfAssignPrompt({
    readyDir: "delivery/requirements/ready",
    doneRequirementsDir: "delivery/requirements/done",
    ideaDir: "delivery/idea",
    feedbackDoneDir: "delivery/feedback/done",
    visionFile: "delivery/vision.md",
  });

  it("asks for exactly one new requirement", () => {
    expect(p).toContain("GENAU EIN neues Requirement");
  });

  it("AC: names vision, shipped requirements, feedback and open ideas as sources", () => {
    expect(p).toContain("delivery/vision.md");
    expect(p).toContain("delivery/requirements/done/");
    expect(p).toContain("delivery/feedback/done/");
    expect(p).toContain("delivery/idea/");
  });

  it("AC: the vision's Non-Goals are a boundary, not a suggestion", () => {
    expect(p).toContain("Nicht-Ziele");
    expect(p).toContain("Grenze");
  });

  it("AC: an open idea is read, never moved or deleted", () => {
    expect(p).toContain("verschiebe, lösche");
  });

  it("AC: the file lands in ready/, in the same shape as a hand-written one", () => {
    expect(p).toContain("delivery/requirements/ready/");
    expect(p).toContain("Frontmatter");
    expect(p).toContain("# Goal (Why)");
    expect(p).toContain("# Function (What)");
    expect(p).toContain("# Acceptance Criteria");
    expect(p).toContain("# Out of Scope");
  });

  it("AC: changes nothing else in the repo", () => {
    expect(p).toContain("Ändere sonst NICHTS in diesem Repo");
  });

  it("AC: finding nothing sensible -> no file, fixed answer", () => {
    expect(p).toContain("lege KEINE Datei an");
    expect(p).toContain(NO_SELF_ASSIGN_MESSAGE);
  });

  it("leaves committing and pushing to the worker", () => {
    expect(p).toContain("Committe/pushe NICHT selbst.");
  });
});

// req-014: the Security task asks for a report only when there IS something to
// report — and it must not change the repo. Both, plus the four areas and the
// shape of a finding, can only be stated here.
describe("securityPrompt (req-014)", () => {
  const p = securityPrompt({ policyFile: "delivery/security.md" });

  it("AC: reads the repo's security policy as the target state", () => {
    expect(p).toContain("delivery/security.md");
    expect(p).toContain("SOLL");
  });

  it("AC: falls back to best practices and says so in the report", () => {
    expect(p).toContain("Best-Practices");
    expect(p).toContain("keine repo-spezifische Vorgabe vorlag");
  });

  it("AC: names all four areas that get checked", () => {
    expect(p).toContain("Zugriff & Erreichbarkeit");
    expect(p).toContain("Datenschutz & Datenhaltung");
    expect(p).toContain("Backup & Wiederherstellung");
    expect(p).toContain("Abhängigkeiten & bekannte Lücken");
  });

  it("AC: asks for a summary, a severity, a recommendation and live-vs-derived", () => {
    expect(p).toContain("Kurz-Zusammenfassung");
    expect(p).toContain("hoch/mittel/niedrig");
    expect(p).toContain("Empfehlung");
    expect(p).toContain("live verifiziert");
  });

  it("AC: no finding -> no report, fixed answer", () => {
    expect(p).toContain("KEINEN Bericht");
    expect(p).toContain(SECURITY_OK_MESSAGE);
  });

  it("changes nothing and leaves committing to the worker", () => {
    expect(p).toContain("Ändere NICHTS im Repo");
    expect(p).toContain("Committe/pushe NICHT selbst.");
  });
});

// req-043: a feedback is freeform text, not a work order. This prompt is the
// only place that can hand Claude the decision the requirement reserves for
// it (Requirement, Bug, Vision, note, or nothing) while pinning the one rule
// that must never bend: no application code changes.
describe("feedbackPrompt (req-043)", () => {
  const p = feedbackPrompt({
    feedbackPath: "delivery/feedback/in-progress/fb-001-farben.md",
    bugsReadyDir: "delivery/bugs/ready",
    requirementsReadyDir: "delivery/requirements/ready",
    visionFile: "delivery/vision.md",
  });

  it("AC: reads the feedback as an impression, not an instruction", () => {
    expect(p).toContain("delivery/feedback/in-progress/fb-001-farben.md");
    expect(p).toContain("NICHT vor");
  });

  it("AC: names every outcome Claude may choose, including nothing", () => {
    expect(p).toContain("delivery/requirements/ready/");
    expect(p).toContain("delivery/bugs/ready/");
    expect(p).toContain("delivery/vision.md");
    expect(p).toContain("oder nichts");
  });

  it("AC: changes no code — a feedback creates work for later, never code", () => {
    expect(p).toContain("KEINEN Code");
    expect(p).toContain("niemals direkt Code");
  });

  it("leaves the feedback file itself untouched — the worker moves it", () => {
    expect(p).toContain("unverändert");
  });

  it("AC: ends with one sentence the Verlauf can show", () => {
    expect(p).toContain(NO_FEEDBACK_ACTION_MESSAGE);
  });

  it("leaves committing and pushing to the worker", () => {
    expect(p).toContain("Committe/pushe NICHT selbst");
  });
});

// req-016: the Doku task produces a website, not a report. Following the design
// template, writing only into site/user-docs/ and — above all — UPDATING the
// existing pages instead of rebuilding them are things nothing but this prompt
// can ask for, so each of them is pinned here.
describe("docPrompt (req-016)", () => {
  const p = docPrompt({
    designDir: "delivery/doc-design",
    docSiteFile: "delivery/doc-site.md",
    docsDir: "site/user-docs",
    doneRequirementsDir: "delivery/requirements/done",
  });

  it("AC: reads the design template and follows it as far as possible", () => {
    expect(p).toContain("delivery/doc-design/");
    expect(p).toContain("Handover-Markdown");
    expect(p).toContain("SO WEIT WIE MÖGLICH");
    expect(p).toContain("Orientierung, kein");
  });

  it("AC: derives the content from the shipped requirements and the code", () => {
    expect(p).toContain("delivery/requirements/done/");
    expect(p).toContain("Code");
    expect(p).toContain("Sicht der Nutzer");
  });

  it("AC: updates incrementally instead of rebuilding the site", () => {
    expect(p).toContain("INKREMENTELL");
    expect(p).toContain("vorhandenen Seiten in site/user-docs/");
    expect(p).toContain("NICHT bei jedem Lauf neu");
    expect(p).toContain("nicht bei jedem Lauf anders aussehen");
  });

  it("asks for a multi-page site under the shared web root", () => {
    expect(p).toContain("mehrseitige");
    expect(p).toContain("site/user-docs/");
  });

  it("touches nothing outside the docs folder and leaves the push to the worker", () => {
    expect(p).toContain("Ändere sonst NICHTS im Repo");
    expect(p).toContain("Committe/pushe NICHT selbst");
  });

  it("asks for no report — the pages ARE the result", () => {
    expect(p).not.toContain("Bericht");
  });
});

// req-017: the pictures the worker already took are handed over as a CLOSED
// list. Where they go is Claude's decision; which of them exist is not — a page
// pointing at a screenshot that was never taken is exactly the broken image the
// requirement rules out.
describe("docPrompt — Screenshots (req-017)", () => {
  const withShots = docPrompt({
    designDir: "delivery/doc-design",
    docSiteFile: "delivery/doc-site.md",
    docsDir: "site/user-docs",
    doneRequirementsDir: "delivery/requirements/done",
    screenshots: [
      { page: "/", rel: "site/user-docs/assets/screenshots/start.png" },
      { page: "/verlauf", rel: "site/user-docs/assets/screenshots/verlauf.png" },
    ],
  });
  const withoutShots = docPrompt({
    designDir: "delivery/doc-design",
    docSiteFile: "delivery/doc-site.md",
    docsDir: "site/user-docs",
    doneRequirementsDir: "delivery/requirements/done",
    screenshots: [],
  });

  it("AC: names every available picture and what it shows", () => {
    expect(withShots).toContain("site/user-docs/assets/screenshots/start.png");
    expect(withShots).toContain("site/user-docs/assets/screenshots/verlauf.png");
    expect(withShots).toContain("zeigt /verlauf");
  });

  it("AC: asks for them to be placed where the docs talk about that page", () => {
    expect(withShots).toContain("Binde jeden davon dort ein");
    expect(withShots).toContain("alt-Text");
  });

  it("AC: allows no picture beyond the ones that exist", () => {
    expect(withShots).toContain("AUSSCHLIESSLICH diese Bilder");
    expect(withShots).toContain("keine Bild-Datei, die es nicht gibt");
  });

  it("AC: without pictures it asks for a doc without images, not for broken ones", () => {
    expect(withoutShots).toContain("KEINE neuen Screenshots");
    expect(withoutShots).toContain("ohne neue Bilder");
    expect(withoutShots).toContain("KEINE Bild-Datei, die es nicht gibt");
  });

  it("defaults to the no-pictures wording when nobody says otherwise", () => {
    const noKey = docPrompt({
      designDir: "delivery/doc-design",
      docSiteFile: "delivery/doc-site.md",
      docsDir: "site/user-docs",
      doneRequirementsDir: "delivery/requirements/done",
    });
    expect(noKey).toContain("KEINE neuen Screenshots");
  });
});

describe("createActivityStream (bug-001)", () => {
  it("holds back an incomplete line until the rest arrives", () => {
    const event = JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "tool_use", name: "Bash", input: { command: "npm test" } }] },
    });
    const seen: string[] = [];
    const push = createActivityStream((t) => seen.push(t), { now: () => 0 });
    push(event.slice(0, 20));
    expect(seen).toEqual([]); // nothing parseable yet
    push(`${event.slice(20)}\n`);
    expect(seen).toEqual(["→ Bash: npm test\n"]);
  });

  it("emits nothing for events that say nothing worth showing", () => {
    const seen: string[] = [];
    const push = createActivityStream((t) => seen.push(t), { now: () => 0 });
    push(`${JSON.stringify({ type: "stream_event" })}\n`);
    expect(seen).toEqual([]);
  });
});

describe("runClaude — real progress instead of the stdin warning (bug-001)", () => {
  const EVENTS = [
    JSON.stringify({ type: "system", subtype: "init", model: "opus" }),
    JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "lib/foo.ts" } }] },
    }),
    JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "text", text: "Ich passe den Test an." }] },
    }),
    JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "tool_use", name: "Bash", input: { command: "npm test" } }] },
    }),
    JSON.stringify({ type: "result", subtype: "success", result: "Fazit: Tests gruen." }),
  ];
  const STDOUT = `${EVENTS.join("\n")}\n`;

  /**
   * Fake CLI that behaves like the real one did in the bug: it warns about
   * stdin first, then streams its events a second apart.
   */
  const streamingRun =
    (clock: { t: number }): typeof run =>
    async (_cmd, _args, opts = {}) => {
      opts.onData?.(
        "Warning: no stdin data received in 3s, proceeding without it." +
          " If piping from a slow command, redirect stdin explicitly:" +
          " < /dev/null to skip, or wait longer.\n",
      );
      for (const event of EVENTS) {
        clock.t += 1000;
        opts.onData?.(`${event}\n`);
      }
      return { ok: true, code: 0, stdout: STDOUT, stderr: "" };
    };

  it("AC: the live output names the current activity", async () => {
    const clock = { t: 0 };
    const seen: string[] = [];
    const out = await runClaude("/repo", "prompt", {
      runImpl: streamingRun(clock),
      onOutput: (tail) => seen.push(tail),
      now: () => clock.t,
    });
    expect(out.ok).toBe(true);
    const last = seen[seen.length - 1];
    expect(last).toContain("→ Read: lib/foo.ts");
    expect(last).toContain("Ich passe den Test an.");
    expect(last).toContain("→ Bash: npm test");
  });

  it("req-027: onModel fires once with the model the init event names", async () => {
    const clock = { t: 0 };
    const models: string[] = [];
    await runClaude("/repo", "prompt", {
      runImpl: streamingRun(clock),
      onOutput: () => {},
      onModel: (m) => models.push(m),
      now: () => clock.t,
    });
    expect(models).toEqual(["opus"]); // EVENTS' init event names "opus"
  });

  it("AC: the live output changes while the step runs", async () => {
    const clock = { t: 0 };
    const seen: string[] = [];
    await runClaude("/repo", "prompt", {
      runImpl: streamingRun(clock),
      onOutput: (tail) => seen.push(tail),
      now: () => clock.t,
    });
    expect(seen.length).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(seen.length); // every write differs
  });

  it("AC: the stdin warning never reaches the live output", async () => {
    const clock = { t: 0 };
    const seen: string[] = [];
    await runClaude("/repo", "prompt", {
      runImpl: streamingRun(clock),
      onOutput: (tail) => seen.push(tail),
      now: () => clock.t,
    });
    expect(seen.join("\n")).not.toContain("no stdin data received");
  });

  it("req-026: a timeout keeps the last activity so a rate-limit hang is visible", async () => {
    // The killed run has no final "result" event; the raw tail is what remains.
    const runImpl: typeof run = async () => ({
      ok: false,
      code: 124,
      stdout: "…usage limit reached, waiting…",
      stderr: "",
    });
    const out = await runClaude("/repo", "prompt", { runImpl });
    expect(out.ok).toBe(false);
    expect(out.summary).toContain("Timeout");
    expect(out.summary).toContain("zuletzt");
    expect(out.summary).toContain("usage limit reached");
  });

  it("asks the CLI for the streaming event format and closes stdin", async () => {
    let seenArgs: string[] = [];
    let seenStdin: string | undefined;
    const runImpl: typeof run = async (_cmd, args, opts = {}) => {
      seenArgs = args;
      seenStdin = opts.stdin;
      return { ok: true, code: 0, stdout: STDOUT, stderr: "" };
    };
    await runClaude("/repo", "prompt", { runImpl });
    expect(seenArgs[seenArgs.indexOf("--output-format") + 1]).toBe("stream-json");
    expect(seenArgs).toContain("--verbose");
    expect(seenStdin).toBe("ignore");
  });

  it("AC: the logged summary is still Claude's final answer, not the event stream", async () => {
    const runImpl: typeof run = async () => ({
      ok: true,
      code: 0,
      stdout: STDOUT,
      stderr: "",
    });
    const out = await runClaude("/repo", "prompt", { runImpl });
    expect(out.summary).toBe("Fazit: Tests gruen.");
  });

  it("a failed run still reports the error, not raw JSON", async () => {
    const runImpl: typeof run = async () => ({
      ok: false,
      code: 1,
      stdout: STDOUT,
      stderr: "claude: boom\n",
    });
    const out = await runClaude("/repo", "prompt", { runImpl });
    expect(out.summary).toBe("Claude-Lauf fehlgeschlagen: claude: boom");
  });

  it("bug-026: a run killed by SIGKILL (OOM killer) gets its own message, not the generic one", async () => {
    // What the kernel's OOM killer leaves behind: the process dies with no
    // chance to write a final error, so stderr/stdout are typically empty —
    // exactly the case the generic "Claude-Lauf fehlgeschlagen: <tail>" branch
    // would otherwise log with nothing useful in <tail>.
    const runImpl: typeof run = async () => ({
      ok: false,
      code: 1,
      stdout: "",
      stderr: "",
      signal: "SIGKILL",
    });
    const out = await runClaude("/repo", "prompt", { runImpl });
    expect(out.ok).toBe(false);
    expect(out.summary).toBe(OOM_KILL_MESSAGE);
  });

  it("bug-026: a timeout kill (code 124) stays a Timeout even if signal were ever set", async () => {
    // Belt and suspenders: the 124 branch is checked before the SIGKILL branch
    // in the implementation, so a timeout can never be mistaken for an OOM-kill.
    const runImpl: typeof run = async () => ({
      ok: false,
      code: 124,
      stdout: "",
      stderr: "",
      signal: "SIGKILL",
    });
    const out = await runClaude("/repo", "prompt", { runImpl });
    expect(out.summary).toContain("Timeout");
  });

  it("bug-030: a run the Stopp-Knopf ended gets its own message, not a failure", async () => {
    const runImpl: typeof run = async () => ({
      ok: false,
      code: ABORT_EXIT_CODE,
      stdout: "",
      stderr: "\n[aborted]",
    });
    const out = await runClaude("/repo", "prompt", { runImpl });
    expect(out.ok).toBe(false);
    expect(out.summary).toBe(ABORTED_MESSAGE);
    expect(isAborted(out.summary)).toBe(true);
    expect(out.summary).not.toContain("fehlgeschlagen");
  });

  it("bug-030: forwards the caller's AbortSignal to run()", async () => {
    const controller = new AbortController();
    let seenSignal: AbortSignal | undefined;
    const runImpl: typeof run = async (_cmd, _args, opts = {}) => {
      seenSignal = opts.signal;
      return { ok: true, code: 0, stdout: "ok", stderr: "" };
    };
    await runClaude("/repo", "prompt", { runImpl, signal: controller.signal });
    expect(seenSignal).toBe(controller.signal);
  });

  // req-010: the report that gets filed in the repo is Claude's final answer,
  // so it must be the whole report — and the log must keep only its tail.
  it("AC: a successful run reports the FULL answer next to the short summary", async () => {
    const long = `${"x".repeat(1000)}\nFazit: Tests gruen.`;
    const stdout = `${JSON.stringify({
      type: "result",
      subtype: "success",
      result: long,
    })}\n`;
    const runImpl: typeof run = async () => ({
      ok: true,
      code: 0,
      stdout,
      stderr: "",
    });
    const out = await runClaude("/repo", "prompt", { runImpl });
    expect(out.report).toBe(long);
    expect(out.summary.length).toBeLessThanOrEqual(300);
    expect(out.summary).not.toBe(out.report);
  });

  it("a failed run carries no report — nothing gets filed", async () => {
    const runImpl: typeof run = async () => ({
      ok: false,
      code: 1,
      stdout: STDOUT,
      stderr: "claude: boom\n",
    });
    expect((await runClaude("/repo", "prompt", { runImpl })).report).toBe("");
  });

  it("a failed run without stderr falls back to the streamed result", async () => {
    const stdout = `${JSON.stringify({
      type: "result",
      subtype: "error_during_execution",
      result: "abgebrochen",
    })}\n`;
    const runImpl: typeof run = async () => ({
      ok: false,
      code: 1,
      stdout,
      stderr: "",
    });
    const out = await runClaude("/repo", "prompt", { runImpl });
    expect(out.summary).toBe("Claude-Lauf fehlgeschlagen: abgebrochen");
  });
});

// Die Zeitgrenze stand doppelt im Code: einmal als Konstante, einmal als
// "(60 min)" im Meldungstext. Seit req-063 ist sie einstellbar — die Meldung
// nennt deshalb die Grenze, die fuer genau diesen Lauf galt.
describe("Zeitgrenze eines Claude-Laufs", () => {
  const timedOut = (async () => ({
    ok: false,
    code: 124, // was `run` bei eigenem Timeout liefert
    stdout: "",
    stderr: "\n[timeout]",
  })) as never;

  it("ohne mitgegebene Grenze gelten 4 Stunden (req-063)", async () => {
    expect(CLAUDE_TIMEOUT_MS).toBe(4 * 60 * 60_000);
    let seen: number | undefined;
    const runImpl = (async (_c: string, _a: string[], opts: { timeoutMs?: number }) => {
      seen = opts.timeoutMs;
      return { ok: true, code: 0, signal: null, stdout: "", stderr: "" };
    }) as never;
    await runClaude("/repo", "prompt", { runImpl });
    expect(seen).toBe(4 * 60 * 60_000);
  });

  it("die mitgegebene Grenze geht an den Prozess — 6 Stunden, nicht früher", async () => {
    let seen: number | undefined;
    const runImpl = (async (_c: string, _a: string[], opts: { timeoutMs?: number }) => {
      seen = opts.timeoutMs;
      return { ok: true, code: 0, signal: null, stdout: "", stderr: "" };
    }) as never;
    await runClaude("/repo", "prompt", { runImpl, timeoutMs: 6 * 60 * 60_000 });
    expect(seen).toBe(6 * 60 * 60_000);
  });

  it("AC: die Timeout-Meldung nennt den Grund und die Grenze, die galt", async () => {
    const out = await runClaude("/repo", "prompt", {
      runImpl: timedOut,
      timeoutMs: 6 * 60 * 60_000,
    });
    expect(out.ok).toBe(false);
    expect(out.summary).toMatch(/^Claude-Lauf: Timeout \(Zeitgrenze 6 Std erreicht\)/);
    expect(timeoutMessage(90 * 60_000)).toBe("Claude-Lauf: Timeout (Zeitgrenze 1 Std 30 min erreicht)");
  });

  it("die Erkennung als Zeitgrenze haengt nicht an der Zahl", () => {
    // network-abort prueft auf /^Claude-Lauf: Timeout/ ohne Grenzangabe —
    // sonst haette das Einstellbarmachen die Unterscheidung zwischen
    // Zeitgrenze und Verbindungsabbruch stillschweigend ausgehebelt (req-038).
    expect(isClaudeTimeout(timeoutMessage(10 * 60_000))).toBe(true);
    expect(isClaudeTimeout(timeoutMessage(12 * 60 * 60_000))).toBe(true);
  });
});

describe("onEvent (req-051)", () => {
  it("liefert jede vollständige Rohzeile, auch über Chunk-Grenzen hinweg", async () => {
    const runImpl: typeof run = async (_cmd, _args, opts = {}) => {
      opts.onData?.('{"a":1}\n{"b"');
      opts.onData?.(":2}\n");
      return { ok: true, code: 0, signal: null, stdout: "", stderr: "" } as Awaited<ReturnType<typeof run>>;
    };
    const lines: string[] = [];
    await runClaude("/repo", "prompt", { runImpl, onEvent: (l) => lines.push(l) });
    expect(lines).toEqual(['{"a":1}', '{"b":2}']);
  });
});

// req-055: Worker und Chat laufen beide hier durch — beide erfahren hier von
// `systemblick`, sobald ein lesender Zugang eingerichtet ist.
describe("runClaude — Hinweis auf systemblick (req-055)", () => {
  const capture = () => {
    const seen: { args: string[] } = { args: [] };
    const runImpl: typeof run = async (_cmd, args) => {
      seen.args = args;
      return { ok: true, code: 0, stdout: "ok", stderr: "" };
    };
    return { seen, runImpl };
  };

  it("AC1: mit eingerichtetem Zugang erfährt Claude vom Kommando, neben dem Auftrag", async () => {
    const { seen, runImpl } = capture();
    await runClaude("/repo", "der Auftrag", { runImpl, systemLook: true });
    const at = seen.args.indexOf("--append-system-prompt");
    expect(at).toBeGreaterThan(-1);
    expect(seen.args[at + 1]).toContain("systemblick");
    // Der Auftrag selbst bleibt unverändert.
    expect(seen.args[seen.args.indexOf("-p") + 1]).toBe("der Auftrag");
  });

  it("AC2: ohne ausdrückliche Angabe entscheidet SYSTEM_INSPECT_URL — so erreicht es auch den Chat", async () => {
    // Der Chat (chat-session-manager) ruft runClaude ohne systemLook auf; im
    // App-Container ist SYSTEM_INSPECT_URL gesetzt (docker-compose.yml).
    const before = process.env.SYSTEM_INSPECT_URL;
    try {
      process.env.SYSTEM_INSPECT_URL = "http://health-agent:3101";
      const withUrl = capture();
      await runClaude("/chat-work/repo", "welche Dienste laufen?", { runImpl: withUrl.runImpl });
      expect(withUrl.seen.args).toContain("--append-system-prompt");

      delete process.env.SYSTEM_INSPECT_URL;
      const without = capture();
      await runClaude("/chat-work/repo", "welche Dienste laufen?", { runImpl: without.runImpl });
      expect(without.seen.args).not.toContain("--append-system-prompt");
    } finally {
      if (before === undefined) delete process.env.SYSTEM_INSPECT_URL;
      else process.env.SYSTEM_INSPECT_URL = before;
    }
  });

  it("ohne Zugang kein Hinweis auf ein Kommando, das nichts erreicht", async () => {
    const { seen, runImpl } = capture();
    await runClaude("/repo", "der Auftrag", { runImpl, systemLook: false });
    expect(seen.args).not.toContain("--append-system-prompt");
  });
});

describe("Nachweis in dev (req-059)", () => {
  it("fileTaskPrompt asks to classify the criteria before the Release-Info", () => {
    const p = fileTaskPrompt("delivery/requirements/in-progress/req-001.md");
    expect(p).toContain("LAUFZEITVERHALTEN: ja");
    expect(p).toContain("LAUFZEITVERHALTEN: nein");
    // bug-054: das Verhalten des Workers selbst hat eine eigene Einstufung
    expect(p).toContain("LAUFZEITVERHALTEN: Worker");
    expect(p.indexOf("LAUFZEITVERHALTEN")).toBeLessThan(p.lastIndexOf(RELEASE_INFO_MARKER));
  });

  it("nennt reine Darstellung als Fall für 'nein' (req-069)", () => {
    // Mitdenkas req-063 (Logo, Favicon, App-Icon) lief zwei Stunden, weil der
    // Lauf sich als "ja" einstufte und dann auf den Deploy wartete — der
    // Mitdenkas 22-Minuten-Suite noch einmal fährt. Für ein Icon bringt der
    // Blick auf die laufende Seite nichts, was die Tests nicht besser zeigen.
    const p = fileTaskPrompt("delivery/requirements/in-progress/req-001.md");
    expect(p).toMatch(/Darstellung/);
    expect(p).toMatch(/Logos?|Favicons?/);
    // Die Ausnahme darf nicht zur Lücke werden: Verhalten und Zweifel → "ja".
    expect(p).toMatch(/Verhalten berührt/);
    expect(p).toMatch(/nicht sicher/);
    // Und sie bleibt nachvollziehbar.
    expect(p).toMatch(/Nenne bei "nein" wegen reiner Darstellung/);
  });

  const p = devProofPrompt({
    mdRelPath: "delivery/requirements/in-progress/req-001.md",
    devUrl: "https://dev.appbaua.com",
    commit: "abc1234",
  });

  it("points at dev only, never prod, and names the pushed state", () => {
    expect(p).toContain("https://dev.appbaua.com");
    expect(p).toContain("NIE gegen prod");
    expect(p).toContain("abc1234");
  });

  it("asks for the verdict marker and what was found", () => {
    expect(p).toContain("DEV-NACHWEIS: gelungen");
    expect(p).toContain("DEV-NACHWEIS: misslungen");
    expect(p).toContain("DEV-NACHWEIS: unerreichbar");
    expect(p).toContain("festgestellt");
  });

  it("AC6: forbids keys and passwords in the answer, and changes nothing", () => {
    expect(p).toContain("KEINEN Zugangsschlüssel, kein Passwort");
    expect(p).toContain("Ändere KEINEN Code");
  });

  // bug-045
  it("bug-045: kennt das Ergebnis 'ohne Zugang' und verlangt, Ungeprüftes beim Namen zu nennen", () => {
    expect(p).toContain("DEV-NACHWEIS: ohne Zugang");
    expect(p).toContain("NICHT prüfen konntest");
    expect(p).toContain("beim Namen");
  });

  it("bug-045: ohne Schlüssel sagt der Prompt das und verbietet, die Anmeldung zu umgehen", () => {
    expect(p).toContain("kein Nachweis-Schlüssel eingerichtet");
    expect(p).toContain("nicht, die Anmeldung zu umgehen");
    expect(p).toContain("/api/version");
  });

  it("bug-058: ohne Schlüssel sagt der Hinweis selbst, dass ein daran gescheiterter Nachweis 'ohne Zugang' ist", () => {
    const hint = p.slice(p.indexOf("kein Nachweis-Schlüssel eingerichtet"));
    const block = hint.slice(0, hint.indexOf("\n- "));
    expect(block).toContain('lautet das Urteil "ohne Zugang", nicht');
    expect(block).toContain('"misslungen"');
    expect(block).toContain("401");
    expect(block).toContain("ungeprüft blieb");
  });

  it("bug-045: mit Schlüssel zeigt er den Weg hinter die Anmeldung — nur über die Variable", () => {
    const withKey = devProofPrompt({
      mdRelPath: "delivery/requirements/in-progress/req-001.md",
      devUrl: "https://dev.appbaua.com",
      commit: "abc1234",
      hasAccessKey: true,
      deployed: { state: "läuft", running: "abc1234def" },
    });
    expect(withKey).toContain("$DEV_PROOF_KEY");
    expect(withKey).toContain("https://dev.appbaua.com/api/auth/proof-session");
    expect(withKey).toContain("x-proof-key");
    expect(withKey).toContain("Nachweis-Zugang");
    expect(withKey).toContain("gib ihn nie aus");
    expect(withKey).toContain("meldet abc1234def");
    expect(withKey).not.toContain("app.appbaua.com");
  });
});

// req-067: Je Etappe nur die betroffenen Tests, die volle Suite einmal am
// Ende — und die läuft im Test-Gate des Workers, nicht im Arbeitslauf.
describe("fileTaskPrompt — Etappen-Prüfung (req-067)", () => {
  const p = fileTaskPrompt("delivery/bugs/in-progress/bug-001.md");
  const stage = p.slice(p.indexOf("Arbeite in Etappen"), p.indexOf("Dann die nächste Etappe"));

  it("AC1: verlangt die volle Suite nicht mehr je Etappe, sondern überlässt sie dem Worker einmal am Ende", () => {
    expect(stage).not.toMatch(/Lass die volle Test-Suite laufen\. Ist sie rot/);
    expect(p).toContain("NICHT nach jeder Etappe");
    expect(p).toContain("auch nicht am Ende");
    expect(p).toContain("genau einmal");
  });

  it("AC2: je Etappe nur die Testdateien, die zur Änderung gehören — vom Lauf selbst bestimmt", () => {
    expect(stage).toContain("Prüfe NUR, was diese Etappe berührt");
    expect(stage).toContain("Testdateien");
    expect(stage).toContain("bestimmst du selbst");
    expect(stage).toContain("anhand des Repos");
  });

  it("AC6: lassen sich keine betroffenen Tests bestimmen, läuft für die Etappe die volle Suite", () => {
    expect(stage).toContain("Lassen sich keine betroffenen Testdateien bestimmen");
    expect(stage).toContain("volle Test-Suite");
    expect(stage).toContain("im Zweifel mehr, nicht weniger");
  });

  it("AC8: kein roter Stand wird committet — auch bei der Etappen-Prüfung", () => {
    const red = stage.indexOf("Ist die Prüfung rot");
    expect(red).toBeGreaterThan(-1);
    expect(stage.slice(red)).toContain("KEINEN roten Stand");
    expect(stage.indexOf("committe")).toBeLessThan(stage.indexOf("3. Hake"));
  });

  it("AC5: ohne Akzeptanzkriterien bleibt es beim Abarbeiten in einem Zug", () => {
    expect(p).toContain("Nennt die Datei keine Akzeptanzkriterien, arbeite sie wie bisher in");
    expect(p).toContain("einem Zug ab und committe am Ende einmal.");
  });
});
