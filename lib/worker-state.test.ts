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
} from "./worker-state";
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
    expect(await getWorkerState()).toEqual({ enabled: false, maxParallel: 3, runTimeoutMinutes: 240 });
    await setWorkerEnabled(true);
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 3, runTimeoutMinutes: 240 });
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
    expect(await getWorkerState()).toEqual({ enabled: false, maxParallel: 3, runTimeoutMinutes: 90 });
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