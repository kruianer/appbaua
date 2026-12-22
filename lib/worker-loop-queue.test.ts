import { describe, it, expect, beforeEach, vi } from "vitest";
import { runOnce, type LoopDeps } from "./worker-loop";
import { setStore, createMemoryStore } from "./store";
import { setTaskStore, createMemoryTaskStore } from "./task-store";
import { setWorkerStore, createMemoryWorkerStore } from "./worker-state";
import { setWorkerStatusStore, createMemoryWorkerStatusStore } from "./worker-status";
import { setRunLogStore, createMemoryRunLogStore } from "./run-log-store";
import { defaultTaskTypes, type TaskType } from "./task-types";
import type { Repo } from "./repos";
import type { StepDecision } from "./execute-step";
import type { PreviewRow } from "./preview";

// req-079: Dringendes zuerst über alle Repos — der Worker arbeitet je Lauf
// genau eine Position der Folge ab und bildet sie neu, sobald ein Lauf fertig
// ist. Die Warteliste ist dieselbe Folge.

const WED_18 = new Date(2026, 6, 22, 18, 0, 0);

const repo = (name: string): Repo => ({
  id: `id-${name}`,
  name,
  url: `https://github.com/x/${name}`,
  active: true,
  model: "sonnet",
  monitored: false,
});

const fileTypes = (): TaskType[] =>
  defaultTaskTypes().filter((t) => t.id === "bug" || t.id === "requirement");

beforeEach(() => {
  setTaskStore(createMemoryTaskStore(fileTypes()));
  setWorkerStore(createMemoryWorkerStore({ enabled: true, maxParallel: 1 }));
  setWorkerStatusStore(createMemoryWorkerStatusStore());
  setRunLogStore(createMemoryRunLogStore());
});

/**
 * The repos' ready/ folders as a mutable map ("repo:typeId" → files), and a
 * step that holds until the test finishes it. A finished step takes its file
 * out of ready/, like execute-step does (oldest first).
 */
function rig(files: Record<string, string[]>) {
  const started: string[] = [];
  const active = new Set<string>();
  const holds = new Map<string, () => void>();
  const busyAtPlan: string[][] = [];
  const previews: PreviewRow[][] = [];
  const deps: LoopDeps = {
    sleep: async () => {},
    now: () => WED_18,
    runStep: async (r, t) => {
      const key = `${r.name}:${t.id}`;
      const waiting = [...(files[key] ?? [])].sort();
      if (waiting.length === 0) return { kind: "skip" } as StepDecision;
      started.push(`${key}:${waiting[0]}`);
      active.add(r.name);
      await new Promise<void>((resolve) => holds.set(r.name, resolve));
      files[key] = waiting.slice(1);
      active.delete(r.name);
      return { kind: "success", message: "ok", md: waiting[0] };
    },
    setRunningStep: async () => {},
    clearRunningStep: async () => {},
    setPauseUntil: async () => {},
    readWaiting: async (_repos, _types, busy) => {
      busyAtPlan.push([...busy].sort());
      return (r, t) => [...(files[`${r.name}:${t.id}`] ?? [])].sort();
    },
    storePreview: async (rows) => void previews.push(rows),
    getPauseUntil: async () => null,
    isEnabled: async () => true,
  };
  const finish = async (name: string) => {
    await vi.waitFor(() => expect(holds.has(name)).toBe(true));
    const release = holds.get(name)!;
    holds.delete(name);
    release();
  };
  const drain = async (pass: Promise<unknown>) => {
    let done = false;
    void pass.finally(() => (done = true));
    while (!done) {
      for (const [name, release] of [...holds]) {
        holds.delete(name);
        release();
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    return pass;
  };
  return {
    deps,
    finish,
    drain,
    started: () => [...started],
    active: () => [...active].sort(),
    busyAtPlan,
    previews,
  };
}

describe("req-079: die Folge wird nach jedem Lauf neu gebildet", () => {
  it("AC6: zwischenzeitlich gemeldeter Fehler in wegfara kommt vor dem vorher geplanten Requirement", async () => {
    setStore(createMemoryStore(["appbaua", "knipsa", "wegfara"].map(repo)));
    const files: Record<string, string[]> = {
      "appbaua:requirement": ["req-001.md"],
      "knipsa:requirement": ["req-002.md"],
    };
    const r = rig(files);
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["appbaua"]));
    // Geplant war als Nächstes das Requirement aus knipsa …
    expect(r.previews[0].map((p) => `${p.repo}:${p.mdName}`)).toEqual([
      "appbaua:req-001.md",
      "knipsa:req-002.md",
    ]);
    // … da meldet jemand einen Fehler in wegfara.
    files["wegfara:bug"] = ["bug-009.md"];
    await r.finish("appbaua");
    await vi.waitFor(() => expect(r.started()).toHaveLength(2));
    expect(r.started()[1]).toBe("wegfara:bug:bug-009.md");
    await r.drain(pass);
    expect(r.started()).toEqual([
      "appbaua:requirement:req-001.md",
      "wegfara:bug:bug-009.md",
      "knipsa:requirement:req-002.md",
    ]);
  });

  it("AC7: zwei Läufe gleichzeitig — der erste wird fertig und bildet die Folge neu, während der zweite weiterläuft", async () => {
    setWorkerStore(createMemoryWorkerStore({ enabled: true, maxParallel: 2 }));
    setStore(createMemoryStore(["A", "B"].map(repo)));
    const r = rig({ "A:bug": ["bug-1.md"], "B:bug": ["bug-2.md"] });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["A", "B"]));
    const plansBefore = r.busyAtPlan.length;
    await r.finish("A");
    await vi.waitFor(() => expect(r.busyAtPlan.length).toBe(plansBefore + 1));
    // Neu geplant mit B als belegt — B läuft noch.
    expect(r.busyAtPlan.at(-1)).toEqual(["id-B"]);
    expect(r.active()).toEqual(["B"]);
    await r.drain(pass);
  });

  it("AC8: in der Fehler-Stufe ist nur noch ischenka offen und belegt → der zweite Lauf beginnt mit einem Requirement", async () => {
    setWorkerStore(createMemoryWorkerStore({ enabled: true, maxParallel: 2 }));
    setStore(createMemoryStore(["appbaua", "ischenka"].map(repo)));
    const r = rig({
      "ischenka:bug": ["bug-001.md", "bug-002.md"],
      "appbaua:requirement": ["req-001.md"],
    });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["appbaua", "ischenka"]));
    expect(r.started()).toEqual([
      "ischenka:bug:bug-001.md",
      "appbaua:requirement:req-001.md",
    ]);
    await r.drain(pass);
  });

  it("AC9: zwei Läufe gleichzeitig bearbeiten zwei verschiedene Repos — auch wenn eines mehr Fehler hat", async () => {
    setWorkerStore(createMemoryWorkerStore({ enabled: true, maxParallel: 2 }));
    setStore(createMemoryStore(["knipsa", "wegfara"].map(repo)));
    const r = rig({
      "knipsa:bug": ["bug-001.md", "bug-002.md"],
      "wegfara:bug": ["bug-003.md"],
    });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["knipsa", "wegfara"]));
    await r.finish("wegfara");
    // knipsa's zweiter Fehler wartet, bis knipsa frei ist — kein zweiter Lauf daneben.
    for (let i = 0; i < 20; i++) await new Promise((res) => setTimeout(res, 0));
    expect(r.active()).toEqual(["knipsa"]);
    await r.drain(pass);
    expect(r.started()).toHaveLength(3);
  });
});

describe("req-079: die Warteliste zeigt die Folge, in der gearbeitet wird", () => {
  it("AC13: die Reihenfolge der Warteliste ist die, in der die Läufe beginnen", async () => {
    setStore(createMemoryStore(["appbaua", "knipsa", "wegfara"].map(repo)));
    const r = rig({
      "appbaua:requirement": ["req-001.md", "req-004.md"],
      "knipsa:bug": ["bug-002.md", "bug-001.md"],
      "wegfara:bug": ["bug-007.md"],
      "wegfara:requirement": ["req-003.md"],
    });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.previews.length).toBeGreaterThan(0));
    const shown = r.previews[0].map((p) => `${p.repo}:${p.mdName}`);
    await r.drain(pass);
    expect(r.started().map((s) => s.replace(/:(bug|requirement):/, ":"))).toEqual(shown);
    expect(r.previews[0].map((p) => p.due)).toEqual(
      shown.map((_, i) => ({ kind: "queue", position: i })),
    );
  });

  it("AC12: nach jedem fertigen Lauf liegt die neu gebildete Warteliste vor", async () => {
    setStore(createMemoryStore(["knipsa"].map(repo)));
    const r = rig({ "knipsa:bug": ["bug-001.md", "bug-002.md"] });
    const pass = runOnce({ n: 0 }, r.deps);
    await vi.waitFor(() => expect(r.active()).toEqual(["knipsa"]));
    await r.finish("knipsa");
    await vi.waitFor(() =>
      expect(r.previews.at(-1)?.map((p) => p.mdName)).toEqual(["bug-002.md"]),
    );
    await r.drain(pass);
    expect(r.previews.at(-1)).toEqual([]);
  });

  it("AC14: ein abgeschaltetes Repo taucht weder in der Folge noch in der Warteliste auf", async () => {
    setStore(createMemoryStore([repo("appbaua"), { ...repo("ischenka"), active: false }]));
    const r = rig({ "ischenka:bug": ["bug-001.md"], "appbaua:requirement": ["req-001.md"] });
    await r.drain(runOnce({ n: 0 }, r.deps));
    expect(r.started()).toEqual(["appbaua:requirement:req-001.md"]);
    for (const rows of r.previews) {
      expect(rows.some((p) => p.repo === "ischenka")).toBe(false);
    }
  });
});

// bug-061: Bei Mitdenka scheiterte req-097 im Nachweis und lag danach in
// failed/ — trotzdem fehlten req-098 bis req-100 in der Warteliste und liefen
// nicht, bis der Durchgang endete, weil der Fehler das ganze Repo × Requirements
// gesperrt hatte. Und der Durchgang endete nicht, weil andere Repos Arbeit
// hatten.
describe("bug-061: ein gescheitertes Paket sperrt nur sich selbst", () => {
  const failing = (
    files: Record<string, string[]>,
    message: (md: string) => string,
  ) => {
    const r = rig(files);
    const started: string[] = [];
    r.deps.runStep = async (rp, t) => {
      const key = `${rp.name}:${t.id}`;
      const waiting = [...(files[key] ?? [])].sort();
      if (waiting.length === 0) return { kind: "skip" } as StepDecision;
      const md = waiting[0];
      started.push(`${key}:${md}`);
      if (md === "req-097.md") {
        const msg = message(md);
        // Geparkt: die .md liegt danach in failed/, nicht mehr in ready/.
        if (msg.includes("nach failed/ verschoben (")) files[key] = waiting.slice(1);
        return { kind: "error", message: msg, md } as StepDecision;
      }
      files[key] = waiting.slice(1);
      return { kind: "success", message: "ok", md } as StepDecision;
    };
    return { r, started };
  };

  it("nach dem Fehler von req-097 laufen req-098 und req-099 im selben Durchgang und stehen in der Warteliste", async () => {
    setStore(createMemoryStore(["mitdenka"].map(repo)));
    const files = { "mitdenka:requirement": ["req-097.md", "req-098.md", "req-099.md"] };
    const { r, started } = failing(
      files,
      (md) => `Nachweis in dev misslungen — ${md} nach failed/ verschoben (gepusht)`,
    );
    await runOnce({ n: 0 }, r.deps);
    expect(started).toEqual([
      "mitdenka:requirement:req-097.md",
      "mitdenka:requirement:req-098.md",
      "mitdenka:requirement:req-099.md",
    ]);
    expect(r.previews[1].map((p) => p.mdName)).toEqual(["req-098.md", "req-099.md"]);
  });

  it("ein Fehler, bei dem die .md in ready/ bleibt, sperrt das Repo weiter für den Durchgang", async () => {
    setStore(createMemoryStore(["mitdenka"].map(repo)));
    const files = { "mitdenka:requirement": ["req-097.md", "req-098.md"] };
    const { r, started } = failing(
      files,
      (md) => `Repo vorbereiten fehlgeschlagen (mitdenka): ${md} bleibt in ready/`,
    );
    await runOnce({ n: 0 }, r.deps);
    expect(started).toEqual(["mitdenka:requirement:req-097.md"]);
  });
});
