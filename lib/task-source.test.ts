import { describe, it, expect } from "vitest";
import {
  DRAFT_REQUIREMENTS_DIR,
  IDEA_DIR,
  SELF_ASSIGN_DIR,
  isQueueDriven,
  newMdFiles,
  oldestMd,
  ranTodayForRepo,
  readyDir,
  doneDir,
  failedDir,
  runsOncePerDay,
  sourceFor,
} from "./task-source";
import type { RunLogEntry } from "./run-log";

describe("sourceFor", () => {
  it("maps bugs/requirements to file-driven folders", () => {
    expect(sourceFor("bug")).toEqual({ base: "delivery/bugs", kind: "file" });
    expect(sourceFor("requirement")).toEqual({
      base: "delivery/requirements",
      kind: "file",
    });
  });
  it("maps code-review to recurring (no folder)", () => {
    expect(sourceFor("code-review").kind).toBe("recurring");
  });
  it("unknown type defaults to recurring", () => {
    expect(sourceFor("whatever").kind).toBe("recurring");
  });

  // req-016: "doku" used to run as a plain recurring type, i.e. with the review
  // prompt ("Führe eine Doku für dieses Repo durch") and a report filed under
  // delivery/reviews/ — not as a documentation website.
  it("maps doku to its own kind, without a work-item folder", () => {
    expect(sourceFor("doku")).toEqual({ base: null, kind: "doc" });
  });

  // req-011: "ideen" was missing from this map entirely, so the Ideen task ran
  // as an unknown type — recurring, without a folder, with the review prompt.
  it("maps ideen to the idea folder of the repo", () => {
    expect(sourceFor("ideen")).toEqual({ base: IDEA_DIR, kind: "idea" });
    expect(IDEA_DIR).toBe("delivery/idea");
  });

  // req-014: Security is its own kind — no work-item folder, and a report only
  // when there is a finding.
  it("maps security to its own kind, without a work-item folder", () => {
    expect(sourceFor("security")).toEqual({ base: null, kind: "security" });
  });

  // req-043: Feedback has its own queue, separate from Bug/Requirement, because
  // a feedback does not describe work to carry out — Claude decides what (if
  // anything) it becomes.
  it("maps feedback to its own folder and kind", () => {
    expect(sourceFor("feedback")).toEqual({
      base: "delivery/feedback",
      kind: "feedback",
    });
  });

  // req-047: the Selbstauftrag task writes straight into the SAME ready/
  // folder a human-written Requirement lands in — no queue of its own.
  it("maps selbstauftrag to the requirements' ready/ folder", () => {
    expect(sourceFor("selbstauftrag")).toEqual({
      base: SELF_ASSIGN_DIR,
      kind: "self-assign",
    });
    expect(SELF_ASSIGN_DIR).toBe("delivery/requirements/ready");
  });

  // req-058: approved ideas queue up inside the ideas' own folder — ready/ is
  // the approval, done/ is where implemented ideas already live.
  it("maps idee-freigabe to a queue under the ideas' folder", () => {
    const src = sourceFor("idee-freigabe");
    expect(src).toEqual({ base: IDEA_DIR, kind: "idea-release" });
    expect(readyDir(src.base!)).toBe("delivery/idea/ready");
    expect(doneDir(src.base!)).toBe("delivery/idea/done");
  });

  it("files the resulting Requirement as a draft awaiting approval", () => {
    expect(DRAFT_REQUIREMENTS_DIR).toBe("delivery/requirements/draft");
  });
});

describe("runsOncePerDay", () => {
  it("is true for recurring, idea, security and doc types, false for queue-driven ones", () => {
    expect(runsOncePerDay(sourceFor("ideen"))).toBe(true);
    expect(runsOncePerDay(sourceFor("code-review"))).toBe(true);
    expect(runsOncePerDay(sourceFor("security"))).toBe(true);
    expect(runsOncePerDay(sourceFor("doku"))).toBe(true);
    expect(runsOncePerDay(sourceFor("bug"))).toBe(false);
    expect(runsOncePerDay(sourceFor("requirement"))).toBe(false);
    // req-043: Feedback has a ready/ queue too, so a day with files waiting
    // must not be skipped the way a once-per-day type would be.
    expect(runsOncePerDay(sourceFor("feedback"))).toBe(false);
    // req-047: once per repo and calendar day, same as the idea task.
    expect(runsOncePerDay(sourceFor("selbstauftrag"))).toBe(true);
    // req-058: a queue — every approved idea gets its turn, not one per day.
    expect(runsOncePerDay(sourceFor("idee-freigabe"))).toBe(false);
    // req-065: Business Requirements has its own pace (runs per week AND per
    // day, set in the Einstellungen) — the once-a-day rule no longer applies.
    expect(runsOncePerDay(sourceFor("business-requirements"))).toBe(false);
  });

  it("maps business-requirements to the operator's documents folder (req-060)", () => {
    expect(sourceFor("business-requirements")).toEqual({
      base: "delivery/business-requirements",
      kind: "business-requirements",
    });
    expect(isQueueDriven("business-requirements")).toBe(false);
  });
});

describe("isQueueDriven", () => {
  it("is true for file, feedback and idea-release, false for everything else", () => {
    expect(isQueueDriven("file")).toBe(true);
    expect(isQueueDriven("feedback")).toBe(true);
    expect(isQueueDriven("idea-release")).toBe(true);
    expect(isQueueDriven("recurring")).toBe(false);
    expect(isQueueDriven("idea")).toBe(false);
    expect(isQueueDriven("security")).toBe(false);
    expect(isQueueDriven("doc")).toBe(false);
    expect(isQueueDriven("self-assign")).toBe(false);
  });
});

describe("folder helpers", () => {
  it("build ready/done/failed paths", () => {
    expect(readyDir("delivery/bugs")).toBe("delivery/bugs/ready");
    expect(doneDir("delivery/bugs")).toBe("delivery/bugs/done");
    expect(failedDir("delivery/bugs")).toBe("delivery/bugs/failed");
  });

  it("puts implemented ideas under done/ (req-011)", () => {
    expect(doneDir(IDEA_DIR)).toBe("delivery/idea/done");
  });
});

// req-011: whether a run proposed an idea is decided by the folder, not by
// Claude's wording.
describe("newMdFiles", () => {
  it("returns the .md files that were not there before", () => {
    expect(newMdFiles(["csv-export.md"], ["csv-export.md", "dark-mode.md"])).toEqual(
      ["dark-mode.md"],
    );
  });
  it("is empty when nothing was added", () => {
    expect(newMdFiles(["csv-export.md"], ["csv-export.md"])).toEqual([]);
  });
  it("ignores the done/ folder and non-md entries", () => {
    expect(newMdFiles([], ["done", ".gitkeep", "notizen.txt"])).toEqual([]);
  });
  it("sorts, so the message is stable", () => {
    expect(newMdFiles([], ["b.md", "a.md"])).toEqual(["a.md", "b.md"]);
  });
});

describe("oldestMd", () => {
  it("returns the alphabetically-first .md (req-001 before req-002)", () => {
    expect(oldestMd(["req-002-b.md", "req-001-a.md", "notes.txt"])).toBe(
      "req-001-a.md",
    );
  });
  it("ignores non-md files", () => {
    expect(oldestMd(["a.txt", "b.json"])).toBeNull();
  });
  it("null when empty", () => {
    expect(oldestMd([])).toBeNull();
  });
});

describe("ranTodayForRepo", () => {
  const now = new Date(2026, 6, 24, 15, 0, 0);
  const mk = (
    repo: string,
    taskType: string,
    status: RunLogEntry["status"],
    day: number,
  ): RunLogEntry => ({
    id: 1,
    startedAt: new Date(2026, 6, day, 10, 0).toISOString(),
    endedAt: new Date(2026, 6, day, 10, 0).toISOString(),
    repo,
    taskType,
    status,
    message: "",
  });

  it("true when a matching success is on the same day", () => {
    expect(
      ranTodayForRepo([mk("appbaua", "Code-Review", "success", 24)], "appbaua", "Code-Review", now),
    ).toBe(true);
  });
  it("false when the success was yesterday", () => {
    expect(
      ranTodayForRepo([mk("appbaua", "Code-Review", "success", 23)], "appbaua", "Code-Review", now),
    ).toBe(false);
  });
  it("false for a different repo or type", () => {
    expect(
      ranTodayForRepo([mk("worker", "Code-Review", "success", 24)], "appbaua", "Code-Review", now),
    ).toBe(false);
  });
  it("an error today does not count as 'ran'", () => {
    expect(
      ranTodayForRepo([mk("appbaua", "Code-Review", "error", 24)], "appbaua", "Code-Review", now),
    ).toBe(false);
  });
});
