import { describe, it, expect } from "vitest";
import { buildDashboard, derivePhase } from "./dashboard";
import { EMPTY_STATUS, type WorkerStatus } from "./worker-status";

const now = new Date(2026, 6, 22, 14, 30, 0); // Wed 14:30

describe("derivePhase", () => {
  const step: WorkerStatus = {
    ...EMPTY_STATUS,
    currentRepo: "appbaua",
    currentType: "Bugs",
    stepStartedAt: now.toISOString(),
  };
  it("stopped when disabled (even if a step is set)", () => {
    expect(derivePhase(false, step, now)).toBe("stopped");
  });
  it("running when a step is set and enabled", () => {
    expect(derivePhase(true, step, now)).toBe("running");
  });
  it("pause when pauseUntil is in the future", () => {
    const s: WorkerStatus = {
      ...EMPTY_STATUS,
      pauseUntil: new Date(now.getTime() + 60_000).toISOString(),
    };
    expect(derivePhase(true, s, now)).toBe("pause");
  });
  it("idle when pause window already elapsed", () => {
    const s: WorkerStatus = {
      ...EMPTY_STATUS,
      pauseUntil: new Date(now.getTime() - 60_000).toISOString(),
    };
    expect(derivePhase(true, s, now)).toBe("idle");
  });
  it("idle when nothing set", () => {
    expect(derivePhase(true, EMPTY_STATUS, now)).toBe("idle");
  });
});

describe("buildDashboard — running step details (req-008)", () => {
  const base = {
    enabled: true,
    now,
  };
  const running: WorkerStatus = {
    currentRepo: "appbaua",
    currentType: "Requirements",
    currentMd: "req-042-beispiel.md",
    currentOutput: "Zeile 1\nZeile 2",
    currentModel: "sonnet",
    stepStartedAt: now.toISOString(),
    pauseUntil: null,
    pauseReason: null,
  };

  it("passes the .md name and the live output through while running", () => {
    const d = buildDashboard({ ...base, status: running });
    expect(d.phase).toBe("running");
    expect(d.currentMd).toBe("req-042-beispiel.md");
    expect(d.currentOutput).toBe("Zeile 1\nZeile 2");
  });

  it("a recurring step has no .md name", () => {
    const d = buildDashboard({
      ...base,
      status: { ...running, currentType: "Code-Review", currentMd: null },
    });
    expect(d.currentMd).toBeNull();
  });

  it("AC: nothing running -> no .md name and no live output", () => {
    // Leftovers in the status row must not survive the end of the step.
    const d = buildDashboard({
      ...base,
      status: { ...running, currentRepo: null, currentType: null },
    });
    expect(d.phase).toBe("idle");
    expect(d.currentMd).toBeNull();
    expect(d.currentOutput).toBeNull();
  });

  it("stopped worker shows no live output either", () => {
    const d = buildDashboard({ ...base, enabled: false, status: running });
    expect(d.phase).toBe("stopped");
    expect(d.currentOutput).toBeNull();
  });
});

describe("buildDashboard — mehrere Läufe (req-061)", () => {
  const base = {
    enabled: true,
    now,
  };
  const run = (repo: string, taskType: string) => ({
    repo,
    taskType,
    md: null,
    output: null,
    model: null,
    startedAt: now.toISOString(),
  });

  it("gibt alle laufenden Läufe weiter", () => {
    const d = buildDashboard({
      ...base,
      status: {
        ...EMPTY_STATUS,
        currentRepo: "A",
        currentType: "Bugs",
        runs: [run("A", "Bugs"), run("B", "Requirements"), run("C", "Doku")],
      },
    });
    expect(d.phase).toBe("running");
    expect(d.runs?.map((r) => r.repo)).toEqual(["A", "B", "C"]);
  });

  it("ein gestoppter Worker zeigt keine Läufe", () => {
    const d = buildDashboard({
      ...base,
      enabled: false,
      status: { ...EMPTY_STATUS, runs: [run("A", "Bugs")] },
    });
    expect(d.runs).toEqual([]);
  });
});

describe("derivePhase — Pause, während Läufe noch enden (req-061)", () => {
  it("eine angekündigte Pause gewinnt über noch laufende Läufe", () => {
    const status = {
      ...EMPTY_STATUS,
      pauseUntil: new Date(now.getTime() + 60_000).toISOString(),
      pauseReason: "Pause wegen Rate-Limit bis",
      runs: [
        { repo: "A", taskType: "Bugs", md: null, output: null, model: null, startedAt: now.toISOString() },
      ],
    };
    expect(derivePhase(true, status, now)).toBe("pause");
    const d = buildDashboard({
      enabled: true,
      status,
      now,
    });
    expect(d.pauseReason).toBe("Pause wegen Rate-Limit bis");
    expect(d.runs?.map((r) => r.repo)).toEqual(["A"]);
  });
});

// req-081: die vier Kennzahlen-Kacheln sind weg — und mit ihnen das, was die
// App eigens für sie gezählt und mitgeschickt hat.
describe("buildDashboard — keine Kachel-Zahlen mehr (req-081)", () => {
  it("schickt weder Heute, Aktive Repos, Fällige Typen noch Letzter Fehler mit", () => {
    const d = buildDashboard({ enabled: true, status: EMPTY_STATUS, now });
    for (const key of ["today", "activeRepos", "totalRepos", "dueTypes", "lastError"]) {
      expect(d).not.toHaveProperty(key);
    }
  });
});
