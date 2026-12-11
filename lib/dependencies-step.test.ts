import { describe, it, expect, vi } from "vitest";
import { executeStep, type ExecuteDeps } from "./execute-step";
import { defaultTaskTypes, DEPENDENCIES_TASK_ID } from "./task-types";
import type { Repo } from "./repos";
import type { ClaudeOutcome } from "./claude-runner";
import { bautAufOf, frontmatterValue } from "./business-requirements";

// req-072 durch den echten executeStep: git, Claude und das Dateisystem sind
// gefälscht — als ein Repo im Speicher, das schreibt, verschiebt und pusht.

const repo: Repo = { id: "r1", name: "ischenka", url: "github.com/kruianer/ischenka", active: true, model: "sonnet", monitored: false };
const depTask = { ...defaultTaskTypes().find((t) => t.id === DEPENDENCIES_TASK_ID)!, active: true };
const now = new Date(2026, 11, 11, 15, 0, 0);

const BR = "delivery/business-requirements";
const READY = `${BR}/ready`;
const PLANNING = `${BR}/planning`;

/** Eine Business-Requirement-Datei; `bautAuf` null lässt das Feld weg. */
function brFile(id: string, bautAuf: string[] | null, schicht = "funktion"): string {
  const head = ["---", `id: "${id}"`, `titel: "${id} Titel"`, `schicht: ${schicht}`];
  if (bautAuf !== null) head.push(`baut_auf: [${bautAuf.map((x) => JSON.stringify(x)).join(", ")}]`);
  head.push("---", "", `## ${id} Titel`, "", `Volltext von ${id}.`, "");
  return head.join("\n");
}

function memoryRepo(initial: Record<string, string>) {
  let tree = new Map(Object.entries(initial));
  let committed = new Map(tree);
  let pushes = 0;
  const repoFs = {
    get tree() {
      return tree;
    },
    get pushes() {
      return pushes;
    },
    files(prefix: string) {
      return [...tree.keys()].filter((k) => k.startsWith(`${prefix}/`)).sort();
    },
  };
  const deps: Partial<ExecuteDeps> = {
    listReady: vi.fn(async (_dir: string, rel: string) => {
      const names = new Set<string>();
      for (const key of tree.keys()) {
        if (key.startsWith(`${rel}/`)) names.add(key.slice(rel.length + 1).split("/")[0]);
      }
      return [...names];
    }),
    readRepoFile: vi.fn(async (_dir: string, rel: string) => tree.get(rel) ?? null),
    moveMd: vi.fn(async (_dir: string, from: string, to: string) => {
      const content = tree.get(from);
      if (content === undefined) throw new Error(`ENOENT ${from}`);
      tree.delete(from);
      tree.set(to, content);
    }),
    writeRepoFile: vi.fn(async (_dir: string, rel: string, content: string) => {
      tree.set(rel, content);
    }),
    discardChanges: vi.fn(async () => {
      tree = new Map(committed);
    }),
    commitAndPush: vi.fn(async () => {
      committed = new Map(tree);
      pushes += 1;
      return { pushed: true, detail: "auf dev gepusht" };
    }),
  };
  return { repoFs, deps };
}

/** Ein Claude, das mit `answer` antwortet (und dabei eine Datei verändert, die nicht mitgehen darf). */
function answering(answer = "Geprüft.", tree?: Map<string, string>) {
  return vi.fn(async (): Promise<ClaudeOutcome> => {
    tree?.set(`${BR}/ready/MUELL.md`, "von Claude angelegt");
    return { ok: true, summary: answer, report: answer };
  });
}

function baseDeps(over: Partial<ExecuteDeps>): Partial<ExecuteDeps> {
  return {
    token: "tok",
    now: () => now,
    prepareRepo: vi.fn(async () => ({ dir: "/work/ischenka", branch: "dev" })),
    getRunTimeoutMs: vi.fn(async () => 4 * 60 * 60 * 1000),
    setCurrentMd: vi.fn(async () => {}),
    setCurrentOutput: vi.fn(async () => {}),
    setCurrentModel: vi.fn(async () => {}),
    ...over,
  };
}

async function run(files: Record<string, string>, runClaude = answering()) {
  const { repoFs, deps } = memoryRepo(files);
  const decision = await executeStep(repo, depTask, [], baseDeps({ ...deps, runClaude }));
  return { repoFs, decision, runClaude, deps };
}

function message(d: Awaited<ReturnType<typeof executeStep>>): string {
  if (d.kind !== "success") throw new Error(`${d.kind}: ${"message" in d ? d.message : ""}`);
  return d.message;
}

describe("Abhängigkeiten: ready/ → planning/ (req-072)", () => {
  it("AC1: baut_auf: [] → liegt danach in planning/", async () => {
    const { repoFs, decision } = await run({ [`${READY}/KAR-01-a.md`]: brFile("KAR-01", []) });
    expect(repoFs.files(PLANNING)).toEqual([`${PLANNING}/KAR-01-a.md`]);
    expect(repoFs.files(READY)).toEqual([]);
    expect(repoFs.pushes).toBe(1);
    expect(message(decision)).toContain("1 von 1 Business Requirements nach planning/: KAR-01");
  });

  it("AC2: Grundlage in done/ oder planning/ → liegt danach in planning/", async () => {
    for (const folder of ["done", "planning"]) {
      const { repoFs } = await run({
        [`${BR}/${folder}/KAR-01-a.md`]: brFile("KAR-01", []),
        [`${READY}/KAR-02-b.md`]: brFile("KAR-02", ["KAR-01"]),
      });
      expect(repoFs.files(PLANNING)).toContain(`${PLANNING}/KAR-02-b.md`);
      expect(repoFs.files(READY)).toEqual([]);
    }
  });

  it("AC3: Grundlage noch in ready/ oder draft/ → bleibt in ready/, der Verlauf nennt, worauf es wartet", async () => {
    // KAR-01 in ready/ wartet selbst auf KAR-00 im Entwurf — es geht nicht weiter.
    const { repoFs, decision } = await run({
      [`${BR}/draft/KAR-00-x.md`]: brFile("KAR-00", []),
      [`${READY}/KAR-01-a.md`]: brFile("KAR-01", ["KAR-00"]),
      [`${READY}/KAR-02-b.md`]: brFile("KAR-02", ["KAR-01"]),
    });
    expect(repoFs.files(READY)).toEqual([`${READY}/KAR-01-a.md`, `${READY}/KAR-02-b.md`]);
    expect(repoFs.files(PLANNING)).toEqual([]);
    const msg = message(decision);
    expect(msg).toContain("bleibt in ready/: KAR-01 wartet auf KAR-00 (draft/)");
    expect(msg).toContain("bleibt in ready/: KAR-02 wartet auf KAR-01 (ready/)");
    expect(repoFs.pushes).toBe(0); // nichts geändert, nichts gepusht
  });

  it("eine Grundlage, die im selben Lauf nach planning/ geht, gilt schon als geplant", async () => {
    const { repoFs, decision } = await run({
      [`${READY}/KAR-01-a.md`]: brFile("KAR-01", []),
      [`${READY}/KAR-02-b.md`]: brFile("KAR-02", ["KAR-01"]),
    });
    expect(repoFs.files(PLANNING)).toEqual([`${PLANNING}/KAR-01-a.md`, `${PLANNING}/KAR-02-b.md`]);
    expect(message(decision)).toContain("nach planning/: KAR-01, KAR-02");
  });

  it("AC4: unbekannte Kennung → bleibt in ready/, Verlauf nennt sie, der Lauf bricht nicht ab", async () => {
    const { repoFs, decision } = await run({
      [`${READY}/KAR-01-a.md`]: brFile("KAR-01", ["GIBTSNICHT-99"]),
      [`${READY}/KAR-02-b.md`]: brFile("KAR-02", []),
    });
    expect(repoFs.files(READY)).toEqual([`${READY}/KAR-01-a.md`]);
    expect(repoFs.files(PLANNING)).toEqual([`${PLANNING}/KAR-02-b.md`]);
    expect(message(decision)).toContain("bleibt in ready/: KAR-01 baut_auf nennt GIBTSNICHT-99 — diese Kennung gibt es nicht");
  });

  it("AC10: planning/ gibt es im Ziel-Repo nicht → der Ordner entsteht, statt zu scheitern", async () => {
    const { repoFs, decision } = await run({ [`${READY}/KAR-01-a.md`]: brFile("KAR-01", []) });
    expect([...repoFs.tree.keys()].some((k) => k.startsWith(`${PLANNING}/`))).toBe(true);
    expect(decision.kind).toBe("success");
  });

  it("AC10: der echte moveMd legt den fehlenden Ordner an", async () => {
    const { promises: fs } = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const { moveMd } = await import("./workspace");
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "req072-"));
    await fs.mkdir(path.join(dir, READY), { recursive: true });
    await fs.writeFile(path.join(dir, READY, "KAR-01-a.md"), brFile("KAR-01", []));
    await moveMd(dir, `${READY}/KAR-01-a.md`, `${PLANNING}/KAR-01-a.md`);
    expect(await fs.readFile(path.join(dir, PLANNING, "KAR-01-a.md"), "utf8")).toContain("KAR-01");
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("nichts in ready/ → kein Lauf, keine Zeile im Verlauf", async () => {
    const { decision, runClaude } = await run({ [`${BR}/done/KAR-01-a.md`]: brFile("KAR-01", []) });
    expect(decision.kind).toBe("skip");
    expect(runClaude).not.toHaveBeenCalled();
  });

  it("was Claude im Repo anfasst, geht nicht mit — der Task schreibt nur Business-Requirement-Dateien", async () => {
    const { repoFs, deps } = memoryRepo({ [`${READY}/KAR-01-a.md`]: brFile("KAR-01", []) });
    await executeStep(repo, depTask, [], baseDeps({ ...deps, runClaude: answering("ok", repoFs.tree) }));
    expect(repoFs.tree.has(`${READY}/MUELL.md`)).toBe(false);
    for (const key of repoFs.tree.keys()) expect(key.startsWith(`${BR}/`)).toBe(true);
  });

  it("der Inhalt einer verschobenen Datei bleibt, wie er war", async () => {
    const content = brFile("KAR-01", []);
    const { repoFs } = await run({ [`${READY}/KAR-01-a.md`]: content });
    expect(repoFs.tree.get(`${PLANNING}/KAR-01-a.md`)).toBe(content);
    expect(frontmatterValue(content, "schicht")).toBe("funktion");
    expect(bautAufOf(content)).toEqual([]);
  });
});
