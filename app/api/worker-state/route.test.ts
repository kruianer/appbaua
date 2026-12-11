import { describe, it, expect, beforeEach } from "vitest";
import { GET, PUT } from "./route";
import { createMemoryWorkerStore, getWorkerState, setWorkerStore } from "@/lib/worker-state";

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
    expect((await res.json()).state).toEqual({ enabled: true, maxParallel: 3, runTimeoutMinutes: 240 });
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 3, runTimeoutMinutes: 240 });
  });

  it("der Hauptschalter lässt die Obergrenze stehen", async () => {
    await put({ maxParallel: 3 });
    await put({ enabled: false });
    expect(await getWorkerState()).toEqual({ enabled: false, maxParallel: 3, runTimeoutMinutes: 240 });
  });

  it("GET liefert beides", async () => {
    await put({ maxParallel: 2 });
    expect((await (await GET()).json()).state).toEqual({ enabled: true, maxParallel: 2, runTimeoutMinutes: 240 });
  });
});

// req-063: das Zeitlimit eines Laufs über dieselbe Route.

describe("PUT /api/worker-state — Zeitlimit", () => {
  it("setzt das Zeitlimit, ohne den Worker auszuschalten", async () => {
    const res = await put({ runTimeoutMinutes: 360 });
    expect(res.status).toBe(200);
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 1, runTimeoutMinutes: 360 });
  });

  it.each([0, 500 * 60, null, ""])("lehnt %s mit Hinweis ab, der bisherige Wert bleibt", async (value) => {
    await put({ runTimeoutMinutes: 360 });
    const res = await put({ runTimeoutMinutes: value });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Es bleibt bei 6 Std");
    expect(data.state.runTimeoutMinutes).toBe(360);
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 1, runTimeoutMinutes: 360 });
  });
});

// req-065: das Tempo der Business Requirements über dieselbe Route.