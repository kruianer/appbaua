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
    expect((await res.json()).state).toEqual({ enabled: true, maxParallel: 3 });
    expect(await getWorkerState()).toEqual({ enabled: true, maxParallel: 3 });
  });

  it("der Hauptschalter lässt die Obergrenze stehen", async () => {
    await put({ maxParallel: 3 });
    await put({ enabled: false });
    expect(await getWorkerState()).toEqual({ enabled: false, maxParallel: 3 });
  });

  it("GET liefert beides", async () => {
    await put({ maxParallel: 2 });
    expect((await (await GET()).json()).state).toEqual({ enabled: true, maxParallel: 2 });
  });
});
