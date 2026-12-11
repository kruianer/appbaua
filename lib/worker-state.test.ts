import { describe, it, expect, beforeEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createMemoryWorkerStore,
  getWorkerState,
  setWorkerEnabled,
  setWorkerStore,
  setMaxParallel,
  normalizeMaxParallel,
  DEFAULT_MAX_PARALLEL,
  MIN_PARALLEL,
  MAX_PARALLEL,
  setRunTimeout,
  getRunTimeoutMs,
  setBusinessRequirementsPace,
  setPlannerLimit,
  getPlannerLimit,
} from "./worker-state";
import { DEFAULT_PLANNER_LIMIT, normalizePlannerLimit } from "./planner-limit";
import {
  checkBrDailyRuns,
  checkBrWeeklyRuns,
  DEFAULT_BR_PACE,
  DEFAULT_BR_DAILY_RUNS,
  DEFAULT_BR_WEEKLY_RUNS,
  MAX_BR_DAILY_RUNS,
  MAX_BR_WEEKLY_RUNS,
  MIN_BR_WEEKLY_RUNS,
  normalizeBrDailyRuns,
  normalizeBrWeeklyRuns,
} from "./business-requirements-pace";
import {
  DEFAULT_RUN_TIMEOUT_MINUTES,
  formatRunTimeout,
  normalizeRunTimeout,
} from "./run-timeout";

beforeEach(() => {
  setWorkerStore(createMemoryWorkerStore());
});

// req-003 acceptance criteria.

describe("req-003 worker main switch", () => {
  it("AC: defaults to on", async () => {
    expect((await getWorkerState()).enabled).toBe(true);
  });

  it("AC: switching off persists as off", async () => {
    await setWorkerEnabled(false);
    expect((await getWorkerState()).enabled).toBe(false);
  });

  it("AC: switching back on persists as on", async () => {
    await setWorkerEnabled(false);
    await setWorkerEnabled(true);
    expect((await getWorkerState()).enabled).toBe(true);
  });
});

// req-061: die Obergrenze gleichzeitiger Läufe.

describe("req-061 Obergrenze gleichzeitiger Läufe", () => {
  it("ohne Einstellung läuft einer — wie bisher nacheinander", async () => {
    expect((await getWorkerState()).maxParallel).toBe(DEFAULT_MAX_PARALLEL);
    expect(DEFAULT_MAX_PARALLEL).toBe(1);
  });

  it("die gesetzte Obergrenze bleibt gespeichert", async () => {
    await setMaxParallel(3);
    expect((await getWorkerState()).maxParallel).toBe(3);
  });

  it("die Obergrenze lässt den Hauptschalter in Ruhe — und umgekehrt", async () => {
    await setWorkerEnabled(false);
    await setMaxParallel(3);
    expect(await getWorkerState()).toEqual({ enabled: false, maxParallel: 3, runTimeoutMinutes: 240, brWeeklyRuns: 20, brDailyRuns: 4, plannerLimit: 5 });
    await setWorkerEnabled(true);
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 3, runTimeoutMinutes: 240, brWeeklyRuns: 20, brDailyRuns: 4, plannerLimit: 5 });
  });

  it("unsinnige Werte werden auf den erlaubten Bereich gebracht", () => {
    expect(normalizeMaxParallel(0)).toBe(MIN_PARALLEL);
    expect(normalizeMaxParallel(-4)).toBe(MIN_PARALLEL);
    expect(normalizeMaxParallel(99)).toBe(MAX_PARALLEL);
    expect(normalizeMaxParallel(2.7)).toBe(2);
    expect(normalizeMaxParallel("3")).toBe(3);
    expect(normalizeMaxParallel("")).toBe(DEFAULT_MAX_PARALLEL);
    expect(normalizeMaxParallel(null)).toBe(DEFAULT_MAX_PARALLEL);
    expect(normalizeMaxParallel("viele")).toBe(DEFAULT_MAX_PARALLEL);
  });
});

// req-063: das Zeitlimit eines Laufs.

describe("req-063 Zeitlimit eines Laufs", () => {
  it("frisch aufgesetzt steht es auf 4 Stunden", async () => {
    expect((await getWorkerState()).runTimeoutMinutes).toBe(240);
    expect(DEFAULT_RUN_TIMEOUT_MINUTES).toBe(240);
    expect(await getRunTimeoutMs()).toBe(4 * 60 * 60_000);
  });

  it("ein Stand aus einer früheren Fassung (ohne Einstellung, damals 2 Stunden) liest sich als 4 Stunden", async () => {
    setWorkerStore(createMemoryWorkerStore({ enabled: true, maxParallel: 2 }));
    expect((await getWorkerState()).runTimeoutMinutes).toBe(240);
    // gespeichert, aber unbrauchbar → ebenfalls der Standard
    expect(normalizeRunTimeout(undefined)).toBe(240);
    expect(normalizeRunTimeout(null)).toBe(240);
    expect(normalizeRunTimeout(0)).toBe(240);
  });

  it("6 Stunden werden übernommen und gelten für den nächsten Lauf", async () => {
    const res = await setRunTimeout(360);
    expect(res.error).toBeUndefined();
    expect((await getWorkerState()).runTimeoutMinutes).toBe(360);
    expect(await getRunTimeoutMs()).toBe(6 * 60 * 60_000);
  });

  it("10 Minuten und 12 Stunden sind die Ränder — beide werden übernommen", async () => {
    expect((await setRunTimeout(10)).error).toBeUndefined();
    expect((await getWorkerState()).runTimeoutMinutes).toBe(10);
    expect((await setRunTimeout(720)).error).toBeUndefined();
    expect((await getWorkerState()).runTimeoutMinutes).toBe(720);
  });

  it.each([
    ["0", 0, /Mindestens 10 min/],
    ["500 Stunden", 500 * 60, /Höchstens 12 Std/],
    ["leer", null, /Zahl/],
    ["leerer Text", "  ", /Zahl/],
    ["Unsinn", "viel", /Zahl/],
    ["9 Minuten", 9, /Mindestens/],
    ["12 Std 1 min", 721, /Höchstens/],
  ])("%s wird abgelehnt, der bisherige Wert bleibt, und es gibt einen Hinweis", async (_n, value, msg) => {
    await setRunTimeout(360);
    const res = await setRunTimeout(value);
    expect(res.error).toMatch(msg);
    expect(res.error).toContain("Es bleibt bei 6 Std");
    expect((await getWorkerState()).runTimeoutMinutes).toBe(360);
  });

  it("das Zeitlimit lässt Hauptschalter und Obergrenze in Ruhe", async () => {
    await setWorkerEnabled(false);
    await setMaxParallel(3);
    await setRunTimeout(90);
    expect(await getWorkerState()).toEqual({ enabled: false, maxParallel: 3, runTimeoutMinutes: 90, brWeeklyRuns: 20, brDailyRuns: 4, plannerLimit: 5 });
  });

  it("formatiert die Grenze lesbar", () => {
    expect(formatRunTimeout(240)).toBe("4 Std");
    expect(formatRunTimeout(10)).toBe("10 min");
    expect(formatRunTimeout(270)).toBe("4 Std 30 min");
  });
});

describe("req-063 Zeitlimit übersteht einen Neustart", () => {
  it("der Datei-Store liest den gespeicherten Wert nach einem Neustart wieder", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "worker-state-"));
    const cwd = process.cwd();
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    try {
      vi.resetModules();
      const first = await import("./worker-state");
      first.setWorkerStore(first.createFileWorkerStore());
      await first.setRunTimeout(360);

      // "Neustart": frisches Modul, frischer Store, gleiche Datei.
      vi.resetModules();
      const second = await import("./worker-state");
      second.setWorkerStore(second.createFileWorkerStore());
      expect((await second.getWorkerState()).runTimeoutMinutes).toBe(360);
    } finally {
      vi.restoreAllMocks();
      expect(process.cwd()).toBe(cwd);
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("eine Datei aus einer früheren Fassung ohne Zeitlimit liest sich als 4 Stunden", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "worker-state-"));
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    try {
      await fs.mkdir(path.join(dir, ".data"));
      await fs.writeFile(
        path.join(dir, ".data", "worker-state.json"),
        JSON.stringify({ enabled: true, maxParallel: 1 }),
      );
      vi.resetModules();
      const mod = await import("./worker-state");
      mod.setWorkerStore(mod.createFileWorkerStore());
      expect((await mod.getWorkerState()).runTimeoutMinutes).toBe(240);
    } finally {
      vi.restoreAllMocks();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

// req-065: das Tempo der Business Requirements.

describe("req-065 Tempo der Business Requirements", () => {
  it("AC2: frisch aufgesetzt gelten 20 pro Woche und 4 pro Tag", async () => {
    const s = await getWorkerState();
    expect(s.brWeeklyRuns).toBe(20);
    expect(s.brDailyRuns).toBe(4);
    expect(DEFAULT_BR_PACE).toEqual({ weeklyRuns: 20, dailyRuns: 4 });
  });

  it("übernimmt gültige Werte und lässt den Rest in Ruhe", async () => {
    await setWorkerEnabled(false);
    await setRunTimeout(90);
    const res = await setBusinessRequirementsPace({
      weeklyRuns: MAX_BR_WEEKLY_RUNS,
      dailyRuns: String(MAX_BR_DAILY_RUNS),
    });
    expect(res.error).toBeUndefined();
    expect(await getWorkerState()).toEqual({
      enabled: false,
      maxParallel: 1,
      runTimeoutMinutes: 90,
      brWeeklyRuns: MAX_BR_WEEKLY_RUNS,
      brDailyRuns: MAX_BR_DAILY_RUNS,
      plannerLimit: 5,
    });
    await setBusinessRequirementsPace({ weeklyRuns: 1, dailyRuns: 1 });
    expect((await getWorkerState()).brWeeklyRuns).toBe(1);
    expect((await getWorkerState()).brDailyRuns).toBe(1);
  });

  it.each([0, MAX_BR_WEEKLY_RUNS + 1, "0", String(MAX_BR_WEEKLY_RUNS + 1), -3, 2.5, "viel"])(
    "AC7: %s Läufe pro Woche wird abgelehnt, der bisherige bleibt, mit Hinweis",
    async (value) => {
      await setBusinessRequirementsPace({ weeklyRuns: 30, dailyRuns: 3 });
      const res = await setBusinessRequirementsPace({ weeklyRuns: value, dailyRuns: 3 });
      expect(res.error).toMatch(/Läufe pro Woche/);
      expect(res.error).toContain("Es bleibt bei 30 pro Woche und 3 pro Tag");
      expect((await getWorkerState()).brWeeklyRuns).toBe(30);
    },
  );

  it.each([0, MAX_BR_DAILY_RUNS + 1, "0", String(MAX_BR_DAILY_RUNS + 1)])(
    "AC8: %s Läufe pro Tag wird abgelehnt, der bisherige bleibt",
    async (value) => {
      await setBusinessRequirementsPace({ weeklyRuns: 30, dailyRuns: 3 });
      const res = await setBusinessRequirementsPace({ weeklyRuns: 30, dailyRuns: value });
      expect(res.error).toMatch(/Läufe pro Tag/);
      expect((await getWorkerState()).brDailyRuns).toBe(3);
    },
  );

  it.each([
    ["Woche", { weeklyRuns: "", dailyRuns: 2 }],
    ["Tag", { weeklyRuns: 25, dailyRuns: "  " }],
    ["Woche (null)", { weeklyRuns: null, dailyRuns: 2 }],
  ])("AC9: leeres Feld (%s) wird abgelehnt — und auch der andere Wert bleibt", async (_n, input) => {
    await setBusinessRequirementsPace({ weeklyRuns: 30, dailyRuns: 3 });
    const res = await setBusinessRequirementsPace(input);
    expect(res.error).toBeTruthy();
    const s = await getWorkerState();
    expect(s.brWeeklyRuns).toBe(30);
    expect(s.brDailyRuns).toBe(3);
  });

  it("prüft die Grenzen ohne Store — am Rand und einen daneben", () => {
    // Gegen die Konstanten geprüft, nicht gegen eingetippte Zahlen: so bleibt
    // der Test richtig, wenn die Obergrenze sich ändert (bug-050 ... req-065).
    expect(checkBrWeeklyRuns(MIN_BR_WEEKLY_RUNS)).toEqual({
      ok: true,
      runs: MIN_BR_WEEKLY_RUNS,
    });
    expect(checkBrWeeklyRuns(MAX_BR_WEEKLY_RUNS)).toEqual({
      ok: true,
      runs: MAX_BR_WEEKLY_RUNS,
    });
    expect(checkBrWeeklyRuns(MAX_BR_WEEKLY_RUNS + 1).ok).toBe(false);
    expect(checkBrWeeklyRuns(MIN_BR_WEEKLY_RUNS - 1).ok).toBe(false);
    expect(checkBrDailyRuns(MAX_BR_DAILY_RUNS)).toEqual({
      ok: true,
      runs: MAX_BR_DAILY_RUNS,
    });
    expect(checkBrDailyRuns(MAX_BR_DAILY_RUNS + 1).ok).toBe(false);
    expect(checkBrDailyRuns(0).ok).toBe(false);
    expect(normalizeBrWeeklyRuns(undefined)).toBe(DEFAULT_BR_WEEKLY_RUNS);
    expect(normalizeBrDailyRuns(MAX_BR_DAILY_RUNS + 99)).toBe(DEFAULT_BR_DAILY_RUNS);
  });
});

describe("req-065 Tempo übersteht einen Neustart", () => {
  it("AC11: der Datei-Store liest die geänderten Werte nach einem Neustart wieder", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "worker-state-"));
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    try {
      vi.resetModules();
      const first = await import("./worker-state");
      first.setWorkerStore(first.createFileWorkerStore());
      await first.setBusinessRequirementsPace({ weeklyRuns: 35, dailyRuns: 6 });

      vi.resetModules();
      const second = await import("./worker-state");
      second.setWorkerStore(second.createFileWorkerStore());
      const s = await second.getWorkerState();
      expect(s.brWeeklyRuns).toBe(35);
      expect(s.brDailyRuns).toBe(6);
    } finally {
      vi.restoreAllMocks();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("AC3: eine Datei aus der früheren Fassung (Kontingent 5 fest im Code) liest sich als 20 pro Woche und 4 pro Tag", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "worker-state-"));
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    try {
      await fs.mkdir(path.join(dir, ".data"));
      await fs.writeFile(
        path.join(dir, ".data", "worker-state.json"),
        JSON.stringify({ enabled: true, maxParallel: 1, runTimeoutMinutes: 240 }),
      );
      vi.resetModules();
      const mod = await import("./worker-state");
      mod.setWorkerStore(mod.createFileWorkerStore());
      const s = await mod.getWorkerState();
      expect(s.brWeeklyRuns).toBe(20);
      expect(s.brDailyRuns).toBe(4);
    } finally {
      vi.restoreAllMocks();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("AC3: die Datenbank gibt einer Zeile aus der früheren Fassung 20 und 4 als Standard", async () => {
    const sql = await fs.readFile(path.join(process.cwd(), "lib", "schema.sql"), "utf8");
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS br_weekly_runs INTEGER NOT NULL DEFAULT 20;/);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS br_daily_runs INTEGER NOT NULL DEFAULT 4;/);
  });
});

describe("req-073 Vorzugslimit des Planers", () => {
  it("Startwert ist 5", async () => {
    expect(DEFAULT_PLANNER_LIMIT).toBe(5);
    expect((await getWorkerState()).plannerLimit).toBe(5);
    expect(await getPlannerLimit()).toBe(5);
  });

  it("lässt sich setzen und gilt für den nächsten Lauf", async () => {
    const res = await setPlannerLimit("12");
    expect(res.error).toBeUndefined();
    expect(await getPlannerLimit()).toBe(12);
  });

  it("ein unsinniger Wert wird abgelehnt, der alte bleibt", async () => {
    await setPlannerLimit(3);
    const res = await setPlannerLimit(0);
    expect(res.error).toBe("Vorzugslimit: erlaubt sind 1 bis 20. Es bleibt bei 3.");
    expect(await getPlannerLimit()).toBe(3);
  });

  it("ein gespeicherter Unsinn gilt als Startwert", () => {
    expect(normalizePlannerLimit(undefined)).toBe(5);
    expect(normalizePlannerLimit(99)).toBe(5);
    expect(normalizePlannerLimit("4")).toBe(4);
  });

  it("ein nicht lesbarer Store verhindert keinen Lauf", async () => {
    setWorkerStore({
      get: async () => {
        throw new Error("kaputt");
      },
      set: async (s) => s,
    });
    expect(await getPlannerLimit()).toBe(5);
  });

  it("übersteht einen Neustart (Datei-Store)", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "req073-"));
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    try {
      vi.resetModules();
      const first = await import("./worker-state");
      first.setWorkerStore(first.createFileWorkerStore());
      await first.setPlannerLimit(9);
      vi.resetModules();
      const second = await import("./worker-state");
      second.setWorkerStore(second.createFileWorkerStore());
      expect(await second.getPlannerLimit()).toBe(9);
    } finally {
      vi.restoreAllMocks();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
