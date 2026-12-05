import { describe, it, expect } from "vitest";
import {
  concurrentRepos,
  type RunLogEntry,
  RECURRING_MD,
  RECURRING_MD_LABEL,
  mdLabel,
} from "./run-log";

// req-015: what a Verlauf entry shows as its second line. Three cases, and the
// third one is the point — an entry that never recorded a name must stay silent
// instead of inheriting the placeholder of the recurring tasks.

describe("mdLabel (req-015)", () => {
  it("AC: a file-driven run shows the name of its .md", () => {
    expect(mdLabel({ md: "req-020-beispiel.md" })).toBe("req-020-beispiel.md");
  });

  it("AC: a recurring run shows the placeholder", () => {
    expect(mdLabel({ md: RECURRING_MD })).toBe(RECURRING_MD_LABEL);
    expect(RECURRING_MD_LABEL).toBe("wiederkehrende Aufgabe");
  });

  it("AC: an entry from before req-015 has no second line", () => {
    // Never stored (old file/JSON rows) and NULL (old Postgres rows) are the
    // same thing: nothing was recorded, so nothing is shown.
    expect(mdLabel({})).toBeNull();
    expect(mdLabel({ md: null })).toBeNull();
  });

  it("works on a whole log entry, not just the md field", () => {
    const entry: RunLogEntry = {
      id: 7,
      startedAt: new Date(2026, 6, 26, 10, 0).toISOString(),
      endedAt: new Date(2026, 6, 26, 10, 12).toISOString(),
      repo: "appbaua",
      taskType: "Requirements",
      status: "success",
      message: "erledigt",
      md: "req-020-beispiel.md",
    };
    expect(mdLabel(entry)).toBe("req-020-beispiel.md");
  });
});

describe("concurrentRepos (req-061)", () => {
  const t = (m: number) => new Date(2026, 11, 4, 10, m).toISOString();
  const run = (id: number, repo: string | null, from: number, to: number, taskType: string | null = "Bugs"): RunLogEntry => ({
    id,
    startedAt: t(from),
    endedAt: t(to),
    repo,
    taskType,
    status: "success",
    message: "ok",
  });

  it("überlappende Läufe verschiedener Repos nennen einander", () => {
    const m = concurrentRepos([run(1, "A", 0, 30), run(2, "B", 10, 40), run(3, "C", 35, 50)]);
    expect(m.get(1)).toEqual(["B"]);
    expect(m.get(2)).toEqual(["A", "C"]);
    expect(m.get(3)).toEqual(["B"]);
  });

  it("nacheinander — auch Ende an Anfang — ist nicht gleichzeitig", () => {
    const m = concurrentRepos([run(1, "A", 0, 10), run(2, "B", 10, 20)]);
    expect(m.size).toBe(0);
  });

  it("Schritte desselben Repos und Leerlauf-Zeilen zählen nicht", () => {
    const m = concurrentRepos([
      run(1, "A", 0, 30),
      run(2, "A", 5, 25),
      run(3, null, 0, 30, null),
      run(4, "B", 0, 30, null), // Budget-Hinweis: Repo, aber kein Schritt
    ]);
    expect(m.size).toBe(0);
  });

  it("ein Repo wird nur einmal genannt, auch wenn es mehrere Schritte überlappten", () => {
    const m = concurrentRepos([run(1, "A", 0, 60), run(2, "B", 0, 20), run(3, "B", 20, 40)]);
    expect(m.get(1)).toEqual(["B"]);
  });
});
