import { describe, it, expect } from "vitest";
import {
  planQueue,
  pickNext,
  ranTodayFrom,
  type QueueFacts,
  type QueueItem,
} from "./scheduling";
import { defaultTaskTypes } from "./task-types";
import type { Repo } from "./repos";
import type { RunLogEntry } from "./run-log";

// req-079: Dringendes zuerst über alle Repos — die Aufgabenart ist die äußere
// Stufe, die Repo-Priorität die innere.

const WED_18 = new Date(2026, 6, 22, 18, 0, 0);

const repo = (name: string, over: Partial<Repo> = {}): Repo => ({
  id: `id-${name}`,
  name,
  url: `github.com/x/${name}`,
  active: true,
  model: "sonnet",
  monitored: false,
  ...over,
});

const APPBAUA = repo("appbaua");
const KNIPSA = repo("knipsa");
const WEGFARA = repo("wegfara");

/** Waiting files per "repo:typeId"; recurring types have not run yet. */
function facts(
  files: Record<string, string[]>,
  over: Partial<QueueFacts> = {},
): QueueFacts {
  return {
    waiting: (r, t) => files[`${r.name}:${t.id}`] ?? [],
    ranToday: () => false,
    ...over,
  };
}

const label = (q: QueueItem[]) =>
  q.map((i) => `${i.taskType.id}:${i.repo.name}${i.mdName ? `:${i.mdName}` : ""}`);

const fileTypes = () =>
  defaultTaskTypes().filter((t) => t.id === "bug" || t.id === "requirement");

describe("planQueue (req-079)", () => {
  it("AC1: appbaua (Prio 1) ohne Dateien, knipsa (Prio 2) mit Fehler → der Fehler aus knipsa ist der erste Schritt", () => {
    const q = planQueue([APPBAUA, KNIPSA], defaultTaskTypes(), WED_18, facts({
      "knipsa:bug": ["bug-001.md"],
    }));
    expect(label(q)[0]).toBe("bug:knipsa:bug-001.md");
  });

  it("AC2: Requirement in appbaua, Fehler in knipsa → der Fehler steht vor dem Requirement", () => {
    const q = planQueue([APPBAUA, KNIPSA], fileTypes(), WED_18, facts({
      "appbaua:requirement": ["req-001.md"],
      "knipsa:bug": ["bug-001.md"],
    }));
    expect(label(q)).toEqual(["bug:knipsa:bug-001.md", "requirement:appbaua:req-001.md"]);
  });

  it("AC3: drei Repos mit je einem Fehler → die drei Fehler in Repo-Reihenfolge vorn", () => {
    const q = planQueue([APPBAUA, KNIPSA, WEGFARA], defaultTaskTypes(), WED_18, facts({
      "appbaua:requirement": ["req-001.md"],
      "wegfara:bug": ["bug-007.md"],
      "knipsa:bug": ["bug-002.md"],
      "appbaua:bug": ["bug-009.md"],
    }));
    expect(label(q).slice(0, 3)).toEqual([
      "bug:appbaua:bug-009.md",
      "bug:knipsa:bug-002.md",
      "bug:wegfara:bug-007.md",
    ]);
  });

  it("AC4: kein Fehler mehr, zwei Repos mit Requirements → der erste Schritt ist ein Requirement", () => {
    const q = planQueue([APPBAUA, KNIPSA], defaultTaskTypes(), WED_18, facts({
      "appbaua:requirement": ["req-003.md"],
      "knipsa:requirement": ["req-001.md"],
    }));
    expect(q[0].taskType.id).toBe("requirement");
    expect(label(q).slice(0, 2)).toEqual([
      "requirement:appbaua:req-003.md",
      "requirement:knipsa:req-001.md",
    ]);
  });

  it("die Stufen folgen der Reihenfolge im Menüpunkt Tasks, nicht einer festen", () => {
    const [bug, req] = fileTypes();
    const q = planQueue([APPBAUA, KNIPSA], [req, bug], WED_18, facts({
      "appbaua:bug": ["bug-001.md"],
      "knipsa:requirement": ["req-001.md"],
    }));
    expect(label(q)).toEqual(["requirement:knipsa:req-001.md", "bug:appbaua:bug-001.md"]);
  });

  it("mehrere wartende Dateien eines Repos stehen einzeln, die älteste zuerst", () => {
    const q = planQueue([KNIPSA], fileTypes(), WED_18, facts({
      "knipsa:bug": ["bug-003.md", "bug-001.md"],
    }));
    expect(label(q)).toEqual(["bug:knipsa:bug-001.md", "bug:knipsa:bug-003.md"]);
  });

  it("AC5: Code-Review lief heute schon für appbaua → kein weiterer Code-Review für appbaua", () => {
    const review = defaultTaskTypes().filter((t) => t.id === "code-review");
    const log: RunLogEntry[] = [
      {
        id: 1,
        startedAt: new Date(2026, 6, 22, 9, 0).toISOString(),
        endedAt: new Date(2026, 6, 22, 9, 30).toISOString(),
        repo: "appbaua",
        taskType: "Code-Review",
        status: "success",
        message: "ok",
        md: null,
      } as RunLogEntry,
    ];
    const q = planQueue([APPBAUA, KNIPSA], review, WED_18, facts({}, {
      ranToday: ranTodayFrom(log, WED_18),
    }));
    expect(label(q)).toEqual(["code-review:knipsa"]);
  });

  it("ein fehlgeschlagener Code-Review von heute zählt nicht als gelaufen", () => {
    const review = defaultTaskTypes().filter((t) => t.id === "code-review");
    const log = [
      {
        id: 1,
        startedAt: new Date(2026, 6, 22, 9, 0).toISOString(),
        endedAt: new Date(2026, 6, 22, 9, 30).toISOString(),
        repo: "appbaua",
        taskType: "Code-Review",
        status: "error",
        message: "kaputt",
        md: null,
      } as RunLogEntry,
    ];
    const q = planQueue([APPBAUA], review, WED_18, facts({}, { ranToday: ranTodayFrom(log, WED_18) }));
    expect(label(q)).toEqual(["code-review:appbaua"]);
  });

  it("AC14: ein abgeschaltetes Repo taucht mit keiner Datei in der Folge auf", () => {
    const off = repo("ischenka", { active: false });
    const q = planQueue([APPBAUA, off], defaultTaskTypes(), WED_18, facts({
      "ischenka:bug": ["bug-001.md"],
      "ischenka:requirement": ["req-001.md"],
    }));
    expect(q.some((i) => i.repo.name === "ischenka")).toBe(false);
  });

  it("Aufgabenarten, die nicht fällig oder abgeschaltet sind, stehen nicht in der Folge", () => {
    const [bug, req] = fileTypes();
    const q = planQueue([KNIPSA], [{ ...bug, active: false }, { ...req, always: false }], WED_18, facts({
      "knipsa:bug": ["bug-001.md"],
      "knipsa:requirement": ["req-001.md"],
    }));
    expect(q).toEqual([]);
  });

  it("Selbstauftrag nur für Repos mit eigenem Schalter (req-047)", () => {
    const self = defaultTaskTypes().filter((t) => t.id === "selbstauftrag");
    const q = planQueue([APPBAUA, { ...KNIPSA, selfAssign: true }], self, WED_18, facts({}));
    expect(label(q)).toEqual(["selbstauftrag:knipsa"]);
  });

  it("schon versuchte Positionen lässt die Folge weg", () => {
    const q = planQueue([KNIPSA], fileTypes(), WED_18, facts(
      { "knipsa:bug": ["bug-001.md", "bug-002.md"] },
      { excluded: (i) => i.mdName === "bug-001.md" },
    ));
    expect(label(q)).toEqual(["bug:knipsa:bug-002.md"]);
  });
});

describe("pickNext (req-079)", () => {
  it("nimmt die erste Position, deren Repo frei ist", () => {
    const q = planQueue([APPBAUA, KNIPSA], fileTypes(), WED_18, facts({
      "appbaua:bug": ["bug-001.md"],
      "knipsa:bug": ["bug-002.md"],
    }));
    expect(pickNext(q, new Set([APPBAUA.id]))?.repo.name).toBe("knipsa");
  });

  it("AC8: in der Fehler-Stufe nur noch ein belegtes Repo → der freie Lauf beginnt mit einem Requirement", () => {
    const ischenka = repo("ischenka");
    const q = planQueue([APPBAUA, ischenka], fileTypes(), WED_18, facts({
      "ischenka:bug": ["bug-001.md"],
      "appbaua:requirement": ["req-001.md"],
    }));
    const next = pickNext(q, new Set([ischenka.id]));
    expect(next?.taskType.id).toBe("requirement");
    expect(next?.repo.name).toBe("appbaua");
  });

  it("alles belegt → nichts", () => {
    const q = planQueue([APPBAUA], fileTypes(), WED_18, facts({ "appbaua:bug": ["b.md"] }));
    expect(pickNext(q, new Set([APPBAUA.id]))).toBeNull();
  });
});
