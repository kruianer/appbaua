import { describe, it, expect, beforeEach } from "vitest";
import {
  clearRunningStep,
  createMemoryWorkerStatusStore,
  getWorkerStatusStore,
  setCurrentMd,
  setCurrentOutput,
  setCurrentModel,
  inRunOf,
  runsOf,
  setPauseUntil,
  setRunningStep,
  setWorkerStatusStore,
  type WorkerStatusStore,
} from "./worker-status";

// Live worker status (req-005) plus the step details added by req-008: which
// .md is being worked on and the tail of the running Claude output.

let store: WorkerStatusStore;
const startedAt = new Date(2026, 6, 24, 15, 0, 0).toISOString();

beforeEach(() => {
  store = createMemoryWorkerStatusStore();
  setWorkerStatusStore(store);
});

describe("worker status — step details (req-008)", () => {
  it("a fresh running step starts without .md and without output", async () => {
    await setRunningStep("appbaua", "Requirements", startedAt);
    const s = await getWorkerStatusStore().get();
    expect(s.currentRepo).toBe("appbaua");
    expect(s.currentMd).toBeNull();
    expect(s.currentOutput).toBeNull();
  });

  it("records the .md and the output tail of the running step", async () => {
    await setRunningStep("appbaua", "Requirements", startedAt);
    await setCurrentMd("req-042-beispiel.md");
    await setCurrentOutput("Zeile 1\nZeile 2");
    const s = await getWorkerStatusStore().get();
    expect(s.currentMd).toBe("req-042-beispiel.md");
    expect(s.currentOutput).toBe("Zeile 1\nZeile 2");
    expect(s.currentRepo).toBe("appbaua"); // step itself untouched
  });

  it("AC: ending the step drops the .md name and the live output", async () => {
    await setRunningStep("appbaua", "Requirements", startedAt);
    await setCurrentMd("req-042-beispiel.md");
    await setCurrentOutput("Zeile 1");
    await clearRunningStep();
    const s = await getWorkerStatusStore().get();
    expect(s.currentMd).toBeNull();
    expect(s.currentOutput).toBeNull();
    expect(s.stepStartedAt).toBeNull();
  });

  it("a late output write after the step ended is ignored", async () => {
    await setRunningStep("appbaua", "Requirements", startedAt);
    await clearRunningStep();
    await setCurrentOutput("verspaetet");
    await setCurrentMd("verspaetet.md");
    const s = await getWorkerStatusStore().get();
    expect(s.currentOutput).toBeNull();
    expect(s.currentMd).toBeNull();
    expect(s.currentRepo).toBeNull(); // and it does not resurrect the step
  });

  it("a pause window clears the step details as well", async () => {
    await setRunningStep("appbaua", "Requirements", startedAt);
    await setCurrentMd("req-042-beispiel.md");
    await setCurrentOutput("Zeile 1");
    await setPauseUntil(new Date(2026, 6, 24, 15, 5, 0).toISOString());
    const s = await getWorkerStatusStore().get();
    expect(s.currentMd).toBeNull();
    expect(s.currentOutput).toBeNull();
    expect(s.pauseUntil).not.toBeNull();
  });
});

// req-061: mehrere Läufe gleichzeitig — je Repo einer, alle in der Anzeige.

describe("worker status — mehrere Läufe gleichzeitig (req-061)", () => {
  it("drei gestartete Läufe stehen alle im Status, in Startreihenfolge", async () => {
    await Promise.all([
      setRunningStep("A", "Bugs", startedAt),
      setRunningStep("B", "Requirements", startedAt),
      setRunningStep("C", "Doku", startedAt),
    ]);
    const s = await getWorkerStatusStore().get();
    expect(runsOf(s).map((r) => `${r.taskType} × ${r.repo}`)).toEqual([
      "Bugs × A",
      "Requirements × B",
      "Doku × C",
    ]);
    // The single fields still name the first run, for readers that know one.
    expect(s.currentRepo).toBe("A");
  });

  it("Details eines Laufs landen nur bei diesem Lauf", async () => {
    await setRunningStep("A", "Requirements", startedAt);
    await setRunningStep("B", "Requirements", startedAt);
    await Promise.all([
      inRunOf("B", async () => {
        await setCurrentMd("req-002-b.md");
        await setCurrentOutput("Ausgabe von B");
        await setCurrentModel("opus");
      }),
      inRunOf("A", async () => {
        await setCurrentMd("req-001-a.md");
        await setCurrentOutput("Ausgabe von A");
      }),
    ]);
    const runs = runsOf(await getWorkerStatusStore().get());
    expect(runs).toMatchObject([
      { repo: "A", md: "req-001-a.md", output: "Ausgabe von A", model: null },
      { repo: "B", md: "req-002-b.md", output: "Ausgabe von B", model: "opus" },
    ]);
  });

  it("ein beendeter Lauf verschwindet, die anderen bleiben", async () => {
    await setRunningStep("A", "Bugs", startedAt);
    await setRunningStep("B", "Bugs", startedAt);
    await setRunningStep("C", "Bugs", startedAt);
    await clearRunningStep("B");
    const s = await getWorkerStatusStore().get();
    expect(runsOf(s).map((r) => r.repo)).toEqual(["A", "C"]);
    await clearRunningStep();
    expect(runsOf(await getWorkerStatusStore().get())).toEqual([]);
  });

  it("ein später Ausgabe-Schreiber eines beendeten Laufs weckt ihn nicht wieder auf", async () => {
    await setRunningStep("A", "Bugs", startedAt);
    await setRunningStep("B", "Bugs", startedAt);
    await clearRunningStep("A");
    await inRunOf("A", () => setCurrentOutput("zu spät"));
    const runs = runsOf(await getWorkerStatusStore().get());
    expect(runs.map((r) => r.repo)).toEqual(["B"]);
    expect(runs[0].output).toBeNull();
  });

  it("ein Status von vor req-061 liest sich als ein Lauf", () => {
    expect(
      runsOf({
        currentRepo: "appbaua",
        currentType: "Bugs",
        currentMd: "bug-001.md",
        currentOutput: null,
        currentModel: null,
        stepStartedAt: startedAt,
        pauseUntil: null,
        pauseReason: null,
      }),
    ).toEqual([
      {
        repo: "appbaua",
        taskType: "Bugs",
        md: "bug-001.md",
        output: null,
        model: null,
        startedAt,
      },
    ]);
  });
});
