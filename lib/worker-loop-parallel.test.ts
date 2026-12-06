import { describe, it, expect, beforeEach, vi } from "vitest";
import { runOnce, groupByRepo, type LoopDeps } from "./worker-loop";
import { setStore, createMemoryStore } from "./store";
import { setTaskStore, createMemoryTaskStore } from "./task-store";
import {
  setWorkerStore,
  createMemoryWorkerStore,
  setMaxParallel,
  setWorkerEnabled,
} from "./worker-state";
import {
  setWorkerStatusStore,
  createMemoryWorkerStatusStore,
  getWorkerStatusStore,
  runsOf,
  setRunningStep,
  clearRunningStep,
  setCurrentMd,
  setCurrentOutput,
  announcePause,
} from "./worker-status";
import { derivePhase } from "./dashboard";
import {
  setRunLogStore,
  createMemoryRunLogStore,
  type RunLogStore,
} from "./run-log-store";
import { defaultTaskTypes, type TaskType } from "./task-types";
import type { Repo } from "./repos";
import type { StepDecision } from "./execute-step";
import { planRun } from "./scheduling";
import { concurrentRepos } from "./run-log";

// req-061: der Worker bearbeitet mehrere Repos gleichzeitig — je Repo ein
// Lauf, höchstens so viele wie die Obergrenze, die Reihenfolge entscheidet.

const WED_18 = new Date(2026, 6, 22, 18, 0, 0);

const repo = (name: string): Repo => ({
  id: `id-${name}`,
  name,
  url: `https://github.com/x/${name}`,
  active: true,
  model: "sonnet",
  monitored: false,
});

const FIVE = ["A", "B", "C", "D", "E"].map(repo);

let logStore: RunLogStore;

/** Only Bugs and Requirements are due — enough to give one repo several steps. */
function urgentTypes(): TaskType[] {
  return defaultTaskTypes().filter((t) => t.id === "bug" || t.id === "requirement");
}

beforeEach(() => {
  setStore(createMemoryStore(FIVE));
  setTaskStore(createMemoryTaskStore(urgentTypes()));
  setWorkerStore(createMemoryWorkerStore({ enabled: true, maxParallel: 3 }));
  setWorkerStatusStore(createMemoryWorkerStatusStore());
  logStore = createMemoryRunLogStore();
  setRunLogStore(logStore);
});

/**
 * A fake step that holds every repo with work until the test releases it — so
 * a test can look at the worker WHILE runs are in progress. Repos not in
 * `withWork` have nothing to do (skip).
 */
function rig(withWork: string[], over: Partial<LoopDeps> = {}) {
  const active = new Set<string>();
  const started: string[] = [];
  let maxActive = 0;
  /** Highest number of steps running at once in one and the same repo. */
  let maxPerRepo = 0;
  const perRepo = new Map<string, number>();
  const waiting = new Map<string, Array<(d: StepDecision) => void>>();

  const deps: LoopDeps = {
    sleep: async () => {},
    now: () => WED_18,
    runStep: async (r) => {
      if (!withWork.includes(r.name)) return { kind: "skip" } as StepDecision;
      started.push(r.name);
      active.add(r.name);
      maxActive = Math.max(maxActive, active.size);
      const n = (perRepo.get(r.name) ?? 0) + 1;
      perRepo.set(r.name, n);
      maxPerRepo = Math.max(maxPerRepo, n);
      const decision = await new Promise<StepDecision>((resolve) => {
        waiting.set(r.name, [...(waiting.get(r.name) ?? []), resolve]);
      });
      perRepo.set(r.name, (perRepo.get(r.name) ?? 1) - 1);
      active.delete(r.name);
      return decision;
    },
    setRunningStep: async () => {},
    clearRunningStep: async () => {},
    setPauseUntil: async () => {},
    updatePreview: async () => {},
    getPauseUntil: async () => null,
    isEnabled: async () => true,
    ...over,
  };

  /** Finish the step `name` is currently on with the given outcome. */
  const finish = (
    name: string,
    decision: StepDecision = { kind: "success", message: "ok" },
  ) => {
    const queue = waiting.get(name) ?? [];
    const next = queue.shift();
    if (!next) throw new Error(`${name} has no step running`);
    waiting.set(name, queue);
    next(decision);
  };

  /** Let every run that is still going finish all of its steps successfully. */
  const drain = async (pass: Promise<unknown>) => {
    let done = false;
    void pass.finally(() => (done = true));
    while (!done) {
      for (const name of [...waiting.keys()]) {
        if ((waiting.get(name) ?? []).length > 0) finish(name);
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    return pass;
  };

  return {
    deps,
    finish,
    drain,
    active: () => [...active].sort(),
    started: () => [...started],
    maxActive: () => maxActive,
    maxPerRepo: () => maxPerRepo,
  };
}

describe("req-061: mehrere Repos gleichzeitig", () => {
  it("AC1: drei Repos mit Arbeit, Obergrenze 3 → an allen drei gleichzeitig", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 3)));
    const r = rig(["A", "B", "C"]);
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));
    await r.drain(pass);
    expect(r.maxActive()).toBe(3);
  });

  it("AC3: fünf Repos mit Arbeit, Obergrenze 3 → laufen genau 3", async () => {
    const r = rig(["A", "B", "C", "D", "E"]);
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toHaveLength(3));
    // Give the loop every chance to start a fourth one — it must not.
    for (let i = 0; i < 20; i++) await new Promise((res) => setTimeout(res, 0));
    expect(r.active()).toHaveLength(3);
    await r.drain(pass);
    expect(r.maxActive()).toBe(3);
  });

  it("AC4: ein Lauf ist fertig → der Worker arbeitet am vierten Repo", async () => {
    // One step per repo, so finishing it ends the run.
    setTaskStore(createMemoryTaskStore(urgentTypes().filter((t) => t.id === "requirement")));
    const r = rig(["A", "B", "C", "D", "E"]);
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));
    r.finish("B");
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "C", "D"]));
    await r.drain(pass);
    expect(r.started()).toEqual(["A", "B", "C", "D", "E"]);
  });

  it("AC5: Reihenfolge A, B, C, D und Obergrenze 2 → laufen A und B, nicht C oder D", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 4)));
    await setMaxParallel(2);
    const r = rig(["A", "B", "C", "D"]);
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B"]));
    for (let i = 0; i < 20; i++) await new Promise((res) => setTimeout(res, 0));
    expect(r.active()).toEqual(["A", "B"]);
    await r.drain(pass);
  });

  it("AC6: nur ein Repo hat Arbeit → läuft genau einer", async () => {
    const r = rig(["C"]);
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["C"]));
    await r.drain(pass);
    expect(r.maxActive()).toBe(1);
    const entries = await logStore.list(0, 50);
    expect(new Set(entries.map((e) => e.repo))).toEqual(new Set(["C"]));
  });

  it("AC7: kein Repo hat Arbeit → kein Lauf, nur die Leerlauf-Zeile", async () => {
    const r = rig([]);
    const result = await runOnce({ n: 0 }, r.deps);
    expect(result.succeeded).toBe(0);
    expect(r.started()).toEqual([]);
    const entries = await logStore.list(0, 50);
    expect(entries).toHaveLength(1);
    expect(entries[0].repo).toBeNull();
    expect(entries[0].status).toBe("idle");
  });

  it("AC8: ein Repo mit mehreren offenen Paketen → genau EIN Lauf für dieses Repo", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 1)));
    const r = rig(["A"]);
    const pass = runOnce({ n: 0 }, r.deps);
    await r.drain(pass);
    // Bug and Requirement step both ran — one after the other, never side by side.
    expect(r.started()).toEqual(["A", "A"]);
    expect(r.maxPerRepo()).toBe(1);
  });

  it("AC8: steht ein Repo mehrfach im Plan, bekommt es trotzdem nur eine Gruppe", () => {
    const steps = planRun(FIVE.slice(0, 2), urgentTypes(), WED_18);
    const groups = groupByRepo(steps);
    expect(groups.map((g) => g.map((s) => `${s.repo.name}:${s.taskType.id}`))).toEqual([
      ["A:bug", "A:requirement"],
      ["B:bug", "B:requirement"],
    ]);
  });

  it("AC9: Obergrenze von 3 auf 1 → im nächsten Durchgang läuft genau einer", async () => {
    const first = rig(["A", "B", "C"]);
    await first.drain(runOnce({ n: 0 }, first.deps));
    expect(first.maxActive()).toBe(3);

    await setMaxParallel(1);
    const second = rig(["A", "B", "C"]);
    const pass = runOnce({ n: 0 }, second.deps);
    await vi.waitFor(() => expect(second.active()).toEqual(["A"]));
    await second.drain(pass);
    expect(second.maxActive()).toBe(1);
    expect(second.started()).toEqual(["A", "A", "B", "B", "C", "C"]);
  });

  it("ohne gesetzte Obergrenze arbeitet der Worker wie bisher nacheinander", async () => {
    setWorkerStore(createMemoryWorkerStore({ enabled: true }));
    const r = rig(["A", "B"]);
    await r.drain(runOnce({ n: 0 }, r.deps));
    expect(r.maxActive()).toBe(1);
    expect(r.started()).toEqual(["A", "A", "B", "B"]);
  });

  it("ein ausgeschalteter Worker beginnt auch parallel keinen Lauf", async () => {
    await setWorkerEnabled(false);
    const r = rig(["A", "B", "C"]);
    await runOnce({ n: 0 }, r.deps);
    expect(r.started()).toEqual([]);
  });
});

describe("req-061: die Aktivitätsanzeige zeigt alle laufenden", () => {
  it("AC2: drei Läufe gleichzeitig → alle drei stehen mit Repo und Aufgabe im Status", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 3)));
    setTaskStore(createMemoryTaskStore(urgentTypes().filter((t) => t.id === "requirement")));
    const r = rig(["A", "B", "C"], {
      // The real status mutators — what the Aktivität tab reads.
      setRunningStep,
      clearRunningStep,
    });
    const realRun = r.deps.runStep;
    r.deps.runStep = async (repo, type, log) => {
      // What a step publishes from deep inside lands on its own run.
      await setCurrentMd(`req-${repo.name}.md`);
      await setCurrentOutput(`Ausgabe ${repo.name}`);
      return realRun(repo, type, log);
    };

    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));
    const runs = runsOf(await getWorkerStatusStore().get());
    expect(runs.map((x) => [x.taskType, x.repo, x.md, x.output])).toEqual([
      ["Requirements", "A", "req-A.md", "Ausgabe A"],
      ["Requirements", "B", "req-B.md", "Ausgabe B"],
      ["Requirements", "C", "req-C.md", "Ausgabe C"],
    ]);

    r.finish("B");
    await vi.waitFor(async () =>
      expect(runsOf(await getWorkerStatusStore().get()).map((x) => x.repo)).toEqual(["A", "C"]),
    );
    await r.drain(pass);
    expect(runsOf(await getWorkerStatusStore().get())).toEqual([]);
  });
});

describe("req-061: ein Lauf trifft das Rate-Limit — der Worker pausiert als Ganzes", () => {
  const RESET = WED_18.getTime() + 60 * 60_000;

  it("AC10: kein weiterer Lauf beginnt, und die App zeigt sofort die Pause", async () => {
    const r = rig(["A", "B", "C", "D", "E"], {
      setRunningStep,
      clearRunningStep,
      announcePause,
    });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));

    r.finish("B", { kind: "rate-limited", message: "Rate-Limit erreicht", pauseUntil: RESET });

    // Right away — while A and C still finish their step — the worker reads as paused.
    await vi.waitFor(async () =>
      expect(derivePhase(true, await getWorkerStatusStore().get(), WED_18)).toBe("pause"),
    );
    const status = await getWorkerStatusStore().get();
    expect(status.pauseReason).toMatch(/Rate-Limit/);
    expect(runsOf(status).map((x) => x.repo)).toEqual(["A", "C"]);

    // No new run took B's slot.
    for (let i = 0; i < 20; i++) await new Promise((res) => setTimeout(res, 0));
    expect(r.active()).toEqual(["A", "C"]);

    r.finish("A");
    r.finish("C");
    const result = await pass;

    // A and C ended the step they were on — and started no further one; D and
    // E never got a run.
    expect(r.started()).toEqual(["A", "B", "C"]);
    expect(result.pauseUntil).toBe(RESET);
    expect(result.pauseReason).toMatch(/Rate-Limit/);
  });

  it("eine abgelaufene Anmeldung hält den Worker genauso an", async () => {
    const r = rig(["A", "B", "C", "D"]);
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));
    r.finish("A", { kind: "auth-expired", message: "Anmeldung abgelaufen", pauseUntil: RESET });
    r.finish("B");
    r.finish("C");
    const result = await pass;
    expect(r.started()).toEqual(["A", "B", "C"]);
    expect(result.pauseReason).toMatch(/Anmeldung/);
  });
});

describe("req-061: ein Lauf schlägt fehl — die anderen arbeiten weiter", () => {
  it("AC11: ein Fehler in B bricht A und C nicht ab, und D rückt nach", async () => {
    const r = rig(["A", "B", "C", "D"]);
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));

    r.finish("B", { kind: "error", message: "Tests rot" });
    // B goes on with its own next step; A and C were never touched.
    await vi.waitFor(() => expect(r.started().filter((n) => n === "B")).toHaveLength(2));
    expect(r.active()).toEqual(["A", "B", "C"]);
    r.finish("B", { kind: "error", message: "Tests rot" });
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "C", "D"]));

    await r.drain(pass);
    const entries = await logStore.list(0, 50);
    const byRepo = (name: string) => entries.filter((e) => e.repo === name).map((e) => e.status);
    expect(byRepo("A")).toEqual(["success", "success"]);
    expect(byRepo("B")).toEqual(["error", "error"]);
    expect(byRepo("C")).toEqual(["success", "success"]);
    expect(byRepo("D")).toEqual(["success", "success"]);
  });

  it("auch ein abstürzender Schritt reißt die anderen nicht mit", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 3)));
    const r = rig(["A", "C"]);
    const realRun = r.deps.runStep;
    r.deps.runStep = async (repo, type, log) => {
      if (repo.name === "B") throw new Error("kaputt");
      return realRun(repo, type, log);
    };
    await r.drain(runOnce({ n: 0 }, r.deps));
    const entries = await logStore.list(0, 50);
    expect(entries.filter((e) => e.repo === "B").every((e) => e.status === "error")).toBe(true);
    expect(entries.filter((e) => e.repo === "A" && e.status === "success")).toHaveLength(2);
    expect(entries.filter((e) => e.repo === "C" && e.status === "success")).toHaveLength(2);
  });
});

describe("req-061: der Verlauf zeigt, welche gleichzeitig liefen", () => {
  it("AC12: drei überlappende Läufe — ihre Einträge überlappen zeitlich und nennen einander", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 4)));
    setTaskStore(createMemoryTaskStore(urgentTypes().filter((t) => t.id === "requirement")));
    let clock = WED_18.getTime();
    // Every look at the clock moves it on a second — like real time passing.
    const r = rig(["A", "B", "C", "D"], { now: () => new Date((clock += 1000)) });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));
    r.finish("A");
    r.finish("B");
    r.finish("C");
    await vi.waitFor(() => expect(r.active()).toEqual(["D"]));
    clock += 60 * 60_000; // D runs well after the others ended
    r.finish("D");
    await pass;

    const entries = await logStore.list(0, 50);
    const m = concurrentRepos(entries);
    const of = (repo: string) => m.get(entries.find((e) => e.repo === repo)!.id);
    expect(of("A")).toEqual(["B", "C"]);
    expect(of("B")).toEqual(["A", "C"]);
    expect(of("C")).toEqual(["A", "B"]);
  });
});

describe("req-061: Wochenbudget je Repo gilt unverändert", () => {
  it("AC13: aufgebrauchtes Budget → für dieses Repo kein Lauf, die anderen laufen unverändert", async () => {
    setStore(
      createMemoryStore([{ ...FIVE[0], weeklyBudget: 1 }, ...FIVE.slice(1, 4)]),
    );
    // A already worked off its one package this week.
    const earlier = new Date(WED_18.getTime() - 60 * 60_000).toISOString();
    await logStore.append({
      startedAt: earlier,
      endedAt: earlier,
      repo: "A",
      taskType: "Requirements",
      status: "success",
      message: "erledigt",
      md: "req-001.md",
    });

    const r = rig(["A", "B", "C", "D"]);
    const pass = runOnce({ n: 0 }, r.deps);
    // A's slot is not held: B, C and D take the three places.
    await vi.waitFor(() => expect(r.active()).toEqual(["B", "C", "D"]));
    await r.drain(pass);

    expect(r.started()).not.toContain("A");
    const entries = await logStore.list(0, 50);
    expect(entries.some((e) => e.repo === "A" && /Wochenbudget/.test(e.message))).toBe(true);
    for (const name of ["B", "C", "D"]) {
      expect(entries.filter((e) => e.repo === name && e.status === "success")).toHaveLength(2);
    }
  });
});

describe("req-061: Ausschalten während mehrere laufen", () => {
  it("AC14: Worker aus, während drei Läufe laufen → kein neuer Lauf beginnt", async () => {
    const r = rig(["A", "B", "C", "D", "E"]);
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));

    await setWorkerEnabled(false);
    // The three end the step they are on — a step is never cut off midway.
    r.finish("A");
    r.finish("B");
    r.finish("C");
    await pass;

    // No further step in A, B or C, and D and E never got a run.
    expect(r.started()).toEqual(["A", "B", "C"]);

    // The next pass does not start anything either.
    await runOnce({ n: 0 }, r.deps);
    expect(r.started()).toEqual(["A", "B", "C"]);
  });
});

// bug-046: Ein Repo, das erst WÄHREND eines Durchgangs Arbeit bekommt, stand
// nicht in dessen Plan — der freie Platz blieb leer, bis die langen Läufe
// fertig waren. Der Worker schaut jetzt in Abständen nach, solange ein Platz
// frei ist, und plant dabei neu.
describe("bug-046: ein freier Platz wird noch im laufenden Durchgang besetzt", () => {
  /** A refill tick the test releases by hand, instead of a real 5-minute wait. */
  function ticker() {
    let release: (() => void) | null = null;
    let calls = 0;
    return {
      refillTick: () => {
        calls += 1;
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      },
      tick: async () => {
        await vi.waitFor(() => expect(release).not.toBeNull());
        const r = release as unknown as () => void;
        release = null;
        r();
      },
      calls: () => calls,
    };
  }

  it("Arbeit kommt während zwei langer Läufe dazu → der dritte Platz wird belegt, ohne das Ende abzuwarten", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 3)));
    const withWork = ["A", "B"];
    const t = ticker();
    const r = rig(withWork, { refillTick: t.refillTick });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B"]));

    withWork.push("C"); // req nach C ready/ gepusht, während A und B laufen
    await t.tick();
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));
    expect(r.maxPerRepo()).toBe(1); // A und B bekamen keinen zweiten Lauf

    withWork.length = 0;
    await r.drain(pass);
    expect(r.maxActive()).toBe(3);
  });

  it("ein Platz frei, zwei Repos bekommen Arbeit → das vordere in der Reihenfolge bekommt ihn", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 4)));
    const withWork = ["A", "B"];
    const t = ticker();
    const r = rig(withWork, { refillTick: t.refillTick });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B"]));

    withWork.push("D", "C");
    await t.tick();
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B", "C"]));
    for (let i = 0; i < 20; i++) await new Promise((res) => setTimeout(res, 0));
    expect(r.active()).toEqual(["A", "B", "C"]);

    withWork.length = 0;
    await r.drain(pass);
  });

  it("alle Plätze belegt → die Nachschau startet nichts", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 4)));
    await setMaxParallel(2);
    const withWork = ["A", "B"];
    const t = ticker();
    const r = rig(withWork, { refillTick: t.refillTick });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B"]));
    // C und D sind schon im ersten Plan geprüft worden (nichts zu tun).
    const startedBefore = r.started().length;

    withWork.push("C");
    expect(t.calls()).toBe(0); // kein Platz frei: es wird gar nicht nachgeschaut
    for (let i = 0; i < 20; i++) await new Promise((res) => setTimeout(res, 0));
    expect(r.started()).toHaveLength(startedBefore);

    withWork.length = 0;
    await r.drain(pass);
  });

  it("das Wochenbudget gilt auch für ein nachgerücktes Repo", async () => {
    setStore(
      createMemoryStore([...FIVE.slice(0, 2), { ...FIVE[2], weeklyBudget: 1 }]),
    );
    const earlier = new Date(WED_18.getTime() - 60 * 60_000).toISOString();
    await logStore.append({
      startedAt: earlier,
      endedAt: earlier,
      repo: "C",
      taskType: "Requirements",
      status: "success",
      message: "erledigt",
      md: "req-001.md",
    });
    const withWork = ["A", "B"];
    const t = ticker();
    const r = rig(withWork, { refillTick: t.refillTick });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B"]));

    withWork.push("C");
    await t.tick();
    // Die Nachschau lief durch und wartet auf die nächste — C ist nicht dabei.
    await vi.waitFor(() => expect(t.calls()).toBe(2));
    expect(r.started()).not.toContain("C");

    withWork.length = 0;
    await r.drain(pass);
  });

  it("ist der Worker ausgeschaltet, startet auch die Nachschau nichts", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 3)));
    const withWork = ["A", "B"];
    const t = ticker();
    const r = rig(withWork, { refillTick: t.refillTick });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B"]));

    await setWorkerEnabled(false);
    withWork.push("C");
    await t.tick();
    r.finish("A");
    r.finish("B");
    await pass;
    expect(r.started()).toEqual(["A", "B"]);
  });
});

// bug-052: Die Nachschau aus bug-046 frischt auch die Vorschau auf — und die
// setzte jedes aktive Repo auf den Serverstand zurück, auch das, in dem gerade
// ein Lauf arbeitete. Weg waren die Übernahme nach in-progress/ und alles, was
// der Lauf noch nicht committet hatte.
describe("bug-052: die Nachschau lässt laufende Repos in Ruhe", () => {
  it("Repro: die Vorschau während laufender Läufe bekommt genau deren Repos als belegt mit", async () => {
    setStore(createMemoryStore(FIVE.slice(0, 3)));
    const withWork = ["A", "B"];
    let release: (() => void) | null = null;
    const busyAtPreview: string[][] = [];
    const r = rig(withWork, {
      refillTick: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      updatePreview: async (busy) => {
        busyAtPreview.push(busy ? [...busy].sort() : []);
      },
    });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B"]));
    await vi.waitFor(() => expect(release).not.toBeNull());
    (release as unknown as () => void)();
    await vi.waitFor(() => expect(busyAtPreview.length).toBeGreaterThanOrEqual(2));
    // Die erste Vorschau lief vor jedem Lauf; die der Nachschau kennt A und B.
    expect(busyAtPreview[1]).toEqual([FIVE[0].id, FIVE[1].id].sort());
    withWork.length = 0;
    await r.drain(pass);
  });
});
