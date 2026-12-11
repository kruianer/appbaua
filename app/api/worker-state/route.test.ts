import { describe, it, expect, beforeEach } from "vitest";
import { GET, PUT } from "./route";
import { createMemoryWorkerStore, getWorkerState, setWorkerStore } from "@/lib/worker-state";
import {
  MAX_BR_DAILY_RUNS,
  MAX_BR_WEEKLY_RUNS,
} from "@/lib/business-requirements-pace";

// req-061: die Obergrenze wird über dieselbe Route gesetzt wie der Hauptschalter
// — und darf ihn dabei nicht umlegen.

const put = (body: unknown) =>
  PUT(new Request("http://x/api/worker-state", { method: "PUT", body: JSON.stringify(body) }));

beforeEach(() => {
  setWorkerStore(createMemoryWorkerStore({ enabled: true, maxParallel: 1 }));
});

describe("PUT /api/worker-state", () => {
  it("setzt die Obergrenze, ohne den Worker auszuschalten", async () => {
    const res = await put({ maxParallel: 3 });
    expect((await res.json()).state).toEqual({ enabled: true, maxParallel: 3, runTimeoutMinutes: 240, brWeeklyRuns: 20, brDailyRuns: 4, plannerLimit: 5 });
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 3, runTimeoutMinutes: 240, brWeeklyRuns: 20, brDailyRuns: 4, plannerLimit: 5 });
  });

  it("der Hauptschalter lässt die Obergrenze stehen", async () => {
    await put({ maxParallel: 3 });
    await put({ enabled: false });
    expect(await getWorkerState()).toEqual({ enabled: false, maxParallel: 3, runTimeoutMinutes: 240, brWeeklyRuns: 20, brDailyRuns: 4, plannerLimit: 5 });
  });

  it("GET liefert beides", async () => {
    await put({ maxParallel: 2 });
    expect((await (await GET()).json()).state).toEqual({ enabled: true, maxParallel: 2, runTimeoutMinutes: 240, brWeeklyRuns: 20, brDailyRuns: 4, plannerLimit: 5 });
  });
});

// req-063: das Zeitlimit eines Laufs über dieselbe Route.

describe("PUT /api/worker-state — Zeitlimit", () => {
  it("setzt das Zeitlimit, ohne den Worker auszuschalten", async () => {
    const res = await put({ runTimeoutMinutes: 360 });
    expect(res.status).toBe(200);
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 1, runTimeoutMinutes: 360, brWeeklyRuns: 20, brDailyRuns: 4, plannerLimit: 5 });
  });

  it.each([0, 500 * 60, null, ""])("lehnt %s mit Hinweis ab, der bisherige Wert bleibt", async (value) => {
    await put({ runTimeoutMinutes: 360 });
    const res = await put({ runTimeoutMinutes: value });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Es bleibt bei 6 Std");
    expect(data.state.runTimeoutMinutes).toBe(360);
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 1, runTimeoutMinutes: 360, brWeeklyRuns: 20, brDailyRuns: 4, plannerLimit: 5 });
  });
});

// req-065: das Tempo der Business Requirements über dieselbe Route.

describe("PUT /api/worker-state — Tempo der Business Requirements", () => {
  it("setzt beide Werte, ohne den Worker auszuschalten", async () => {
    const res = await put({ brWeeklyRuns: "30", brDailyRuns: "6" });
    expect(res.status).toBe(200);
    expect(await getWorkerState()).toEqual({
      enabled: true,
      maxParallel: 1,
      runTimeoutMinutes: 240,
      brWeeklyRuns: 30,
      brDailyRuns: 6,
      plannerLimit: 5,
    });
  });

  it.each([
    [{ brWeeklyRuns: 0, brDailyRuns: 4 }],
    [{ brWeeklyRuns: MAX_BR_WEEKLY_RUNS + 1, brDailyRuns: 4 }],
    [{ brWeeklyRuns: 20, brDailyRuns: 0 }],
    [{ brWeeklyRuns: 20, brDailyRuns: MAX_BR_DAILY_RUNS + 1 }],
    [{ brWeeklyRuns: "", brDailyRuns: 4 }],
    [{ brWeeklyRuns: 20, brDailyRuns: "" }],
  ])("lehnt %j mit Hinweis ab, der bisherige Stand bleibt", async (body) => {
    await put({ brWeeklyRuns: 30, brDailyRuns: 6 });
    const res = await put(body);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Es bleibt bei 30 pro Woche und 6 pro Tag");
    expect(data.state.brWeeklyRuns).toBe(30);
    expect(data.state.brDailyRuns).toBe(6);
    expect((await getWorkerState()).enabled).toBe(true);
  });
});

describe("PUT /api/worker-state — Vorzugslimit des Planers (req-073)", () => {
  it("setzt das Vorzugslimit, ohne den Worker auszuschalten oder das Tempo anzufassen", async () => {
    const res = await put({ plannerLimit: "8" });
    expect(res.status).toBe(200);
    const state = await getWorkerState();
    expect(state.plannerLimit).toBe(8);
    expect(state.enabled).toBe(true);
    expect(state.brWeeklyRuns).toBe(20);
  });

  it.each([[0], [21], [""], ["fünf"], [2.5]])("lehnt %j mit Hinweis ab, der bisherige Wert bleibt", async (value) => {
    await put({ plannerLimit: 7 });
    const res = await put({ plannerLimit: value });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Es bleibt bei 7.");
    expect((await getWorkerState()).plannerLimit).toBe(7);
    expect((await getWorkerState()).enabled).toBe(true);
  });
});
