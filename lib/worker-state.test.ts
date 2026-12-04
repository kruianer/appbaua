import { describe, it, expect, beforeEach } from "vitest";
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
} from "./worker-state";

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
    expect(await getWorkerState()).toEqual({ enabled: false, maxParallel: 3 });
    await setWorkerEnabled(true);
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 3 });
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
