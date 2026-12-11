import { describe, it, expect, vi } from "vitest";
import { executeStep, type ExecuteDeps } from "./execute-step";
import { defaultTaskTypes, DEPENDENCIES_TASK_ID } from "./task-types";
import type { Repo } from "./repos";
import type { ClaudeOutcome } from "./claude-runner";
import { bautAufOf, frontmatterValue, withBautAuf } from "./business-requirements";
import { DEPENDENCIES_CLAUDE_LIMIT_MS, parseDependencyAnswer } from "./dependencies-step";
import { RECURRING_MD, type RunLogEntry } from "./run-log";
import { runsOncePerDay, sourceFor } from "./task-source";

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

describe("Abhängigkeiten: baut_auf ergänzen, nie entfernen (req-072)", () => {
  it("AC5: baut eine Anforderung auf etwas Dazugekommenes auf, steht die Kennung danach in baut_auf — mit Grund im Verlauf", async () => {
    const { repoFs, decision } = await run(
      {
        [`${BR}/done/KAR-01-a.md`]: brFile("KAR-01", []),
        [`${READY}/KAR-07-export.md`]: brFile("KAR-07", ["KAR-01"]),
        [`${BR}/planning/KAR-09-varianten.md`]: brFile("KAR-09", ["KAR-01"]),
      },
      answering("ERGÄNZUNG: KAR-07 baut auf KAR-09 — der Export muss die Varianten mit ausgeben"),
    );
    const md = repoFs.tree.get(`${PLANNING}/KAR-07-export.md`)!;
    expect(bautAufOf(md)).toEqual(["KAR-01", "KAR-09"]);
    expect(md).toContain("Volltext von KAR-07."); // der Text bleibt
    expect(frontmatterValue(md, "schicht")).toBe("funktion"); // die Schicht auch
    expect(message(decision)).toContain(
      "baut_auf ergänzt: KAR-07 baut auf KAR-09 — der Export muss die Varianten mit ausgeben",
    );
  });

  it("AC5: eine Ergänzung auf etwas noch nicht Geplantes hält die Anforderung in ready/", async () => {
    const { repoFs, decision } = await run(
      {
        [`${READY}/KAR-07-export.md`]: brFile("KAR-07", []),
        [`${BR}/draft/KAR-09-varianten.md`]: brFile("KAR-09", []),
      },
      answering("- **ERGÄNZUNG:** KAR-07 baut auf KAR-09 — Varianten"),
    );
    expect(bautAufOf(repoFs.tree.get(`${READY}/KAR-07-export.md`)!)).toEqual(["KAR-09"]);
    expect(repoFs.pushes).toBe(1); // die Ergänzung ist gesichert, auch ohne Verschieben
    expect(message(decision)).toContain("bleibt in ready/: KAR-07 wartet auf KAR-09 (draft/)");
  });

  it("eine Ergänzung mit unbekannter oder eigener Kennung wird verworfen und genannt", async () => {
    const { repoFs, decision } = await run(
      { [`${READY}/KAR-07-export.md`]: brFile("KAR-07", []) },
      answering("ERGÄNZUNG: KAR-07 baut auf KAR-99 — gibt es nicht\nERGÄNZUNG: KAR-07 baut auf KAR-07 — sich selbst"),
    );
    expect(bautAufOf(repoFs.tree.get(`${PLANNING}/KAR-07-export.md`)!)).toEqual([]);
    const msg = message(decision);
    expect(msg).toContain("Ergänzung KAR-99 für KAR-07 verworfen: diese Kennung gibt es nicht");
    expect(msg).toContain("Ergänzung für KAR-07 verworfen: nennt die eigene Kennung");
  });

  it("AC6: eine eingetragene Kennung bleibt — auch wenn Claude an ihr zweifelt; der Zweifel steht im Verlauf", async () => {
    const { repoFs, decision } = await run(
      {
        [`${BR}/done/KAR-01-a.md`]: brFile("KAR-01", []),
        [`${BR}/done/KAR-02-b.md`]: brFile("KAR-02", []),
        [`${READY}/KAR-07-export.md`]: brFile("KAR-07", ["KAR-01", "KAR-02"]),
      },
      answering("ZWEIFEL: KAR-07 — KAR-02 scheint nicht nötig, der Export braucht nur die Karte"),
    );
    expect(bautAufOf(repoFs.tree.get(`${PLANNING}/KAR-07-export.md`)!)).toEqual(["KAR-01", "KAR-02"]);
    expect(message(decision)).toContain(
      "Zweifel an baut_auf von KAR-07: KAR-02 scheint nicht nötig, der Export braucht nur die Karte — bleibt, wie es ist",
    );
  });

  it("AC6: auch eine unbekannte Kennung, die ich gesetzt habe, bleibt stehen", async () => {
    const { repoFs } = await run(
      { [`${READY}/KAR-07-export.md`]: brFile("KAR-07", ["GIBTSNICHT-99"]) },
      answering("ZWEIFEL: KAR-07 — GIBTSNICHT-99 gibt es nicht"),
    );
    expect(bautAufOf(repoFs.tree.get(`${READY}/KAR-07-export.md`)!)).toEqual(["GIBTSNICHT-99"]);
  });

  it("AC7: ohne baut_auf-Feld wird geprüft, das Feld nachgetragen und die Datei im Verlauf genannt", async () => {
    const { repoFs, decision, runClaude } = await run(
      {
        [`${BR}/done/KAR-01-a.md`]: brFile("KAR-01", []),
        [`${READY}/KAR-03-alt.md`]: brFile("KAR-03", null),
        [`${READY}/KAR-04-alt.md`]: brFile("KAR-04", null),
      },
      answering("ERGÄNZUNG: KAR-04 baut auf KAR-01 — braucht die Karte"),
    );
    expect(bautAufOf(repoFs.tree.get(`${PLANNING}/KAR-03-alt.md`)!)).toEqual([]);
    expect(bautAufOf(repoFs.tree.get(`${PLANNING}/KAR-04-alt.md`)!)).toEqual(["KAR-01"]);
    const msg = message(decision);
    expect(msg).toContain("baut_auf nachgetragen in KAR-03-alt.md");
    expect(msg).toContain("baut_auf nachgetragen in KAR-04-alt.md");
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain(`${READY}/KAR-03-alt.md (baut_auf: fehlt)`);
  });

  it("AC7: scheitert die Prüfung, bleibt eine Datei ohne baut_auf in ready/ — die übrigen gehen trotzdem weiter", async () => {
    const failing = vi.fn(async (): Promise<ClaudeOutcome> => ({ ok: false, summary: "Zeitlimit erreicht", report: "" }));
    const { repoFs, decision } = await run(
      {
        [`${READY}/KAR-03-alt.md`]: brFile("KAR-03", null),
        [`${READY}/KAR-05-neu.md`]: brFile("KAR-05", []),
      },
      failing,
    );
    expect(repoFs.files(READY)).toEqual([`${READY}/KAR-03-alt.md`]);
    expect(bautAufOf(repoFs.tree.get(`${READY}/KAR-03-alt.md`)!)).toBeNull();
    expect(repoFs.files(PLANNING)).toEqual([`${PLANNING}/KAR-05-neu.md`]);
    const msg = message(decision);
    expect(msg).toContain("Prüfung durch Claude nicht abgeschlossen (Zeitlimit erreicht)");
    expect(msg).toContain("bleibt in ready/: KAR-03-alt.md hat kein baut_auf und wurde nicht geprüft");
  });

  it("ein Rate-Limit ist eine Pause: nichts wird verschoben", async () => {
    const limited = vi.fn(async (): Promise<ClaudeOutcome> => ({
      ok: false,
      summary: "Claude AI usage limit reached|1765465200",
      report: "",
    }));
    const { repoFs, decision } = await run({ [`${READY}/KAR-05-neu.md`]: brFile("KAR-05", []) }, limited);
    expect(decision.kind).toBe("rate-limited");
    expect(repoFs.files(READY)).toEqual([`${READY}/KAR-05-neu.md`]);
  });
});

describe("parseDependencyAnswer / withBautAuf (req-072)", () => {
  it("liest Ergänzungen auch als ERGAENZUNG und mit Anführungszeichen", () => {
    const a = parseDependencyAnswer('ERGAENZUNG: "KAR-07" baut auf "KAR-09" — Grund');
    expect(a.additions).toEqual([{ id: "KAR-07", dep: "KAR-09", grund: "Grund" }]);
  });

  it("withBautAuf ersetzt eine YAML-Liste und lässt alles andere stehen", () => {
    const md = '---\nid: "A-1"\ntitel: "A"\nschicht: funktion\nbaut_auf:\n  - B-1\nherkunft: "x.md"\n---\n\nText\n';
    expect(withBautAuf(md, ["B-1", "C-1"])).toBe(
      '---\nid: "A-1"\ntitel: "A"\nschicht: funktion\nbaut_auf: ["B-1", "C-1"]\nherkunft: "x.md"\n---\n\nText\n',
    );
  });

  it("withBautAuf fügt das fehlende Feld nach der Schicht ein", () => {
    const md = '---\nid: "A-1"\ntitel: "A"\nschicht: funktion\nherkunft: "x.md"\n---\n\nText\n';
    expect(withBautAuf(md, [])).toBe('---\nid: "A-1"\ntitel: "A"\nschicht: funktion\nbaut_auf: []\nherkunft: "x.md"\n---\n\nText\n');
  });
});

describe("Abhängigkeiten: Takt und Dauer (req-072)", () => {
  const entry = (startedAt: Date): RunLogEntry => ({
    id: 1,
    startedAt: startedAt.toISOString(),
    endedAt: startedAt.toISOString(),
    repo: repo.name,
    taskType: depTask.label,
    status: "success",
    message: "1 von 1 Business Requirements nach planning/: KAR-01",
    md: RECURRING_MD,
  });

  it("AC8: lief heute schon für dieses Repo → läuft nicht wieder, holt nicht einmal das Repo", async () => {
    const { deps } = memoryRepo({ [`${READY}/KAR-01-a.md`]: brFile("KAR-01", []) });
    const runClaude = answering();
    const prepareRepo = vi.fn(async () => ({ dir: "/work/ischenka", branch: "dev" }));
    const morning = new Date(2026, 11, 11, 6, 0, 0);
    const d = await executeStep(repo, depTask, [entry(morning)], baseDeps({ ...deps, runClaude, prepareRepo }));
    expect(d.kind).toBe("skip");
    expect(runClaude).not.toHaveBeenCalled();
    expect(prepareRepo).not.toHaveBeenCalled();
  });

  it("AC8: lief gestern oder für ein anderes Repo → läuft heute", async () => {
    const { deps } = memoryRepo({ [`${READY}/KAR-01-a.md`]: brFile("KAR-01", []) });
    const yesterday = entry(new Date(2026, 11, 10, 23, 0, 0));
    const other = { ...entry(new Date(2026, 11, 11, 6, 0, 0)), repo: "anderes" };
    const d = await executeStep(repo, depTask, [yesterday, other], baseDeps({ ...deps, runClaude: answering() }));
    expect(d.kind).toBe("success");
  });

  it("AC8: der Task gehört zu den Typen, die einmal am Tag laufen", () => {
    expect(runsOncePerDay(sourceFor(DEPENDENCIES_TASK_ID))).toBe(true);
  });

  it("AC9: 262 Business Requirements in ready/ → ein Claude-Lauf mit Übersicht, höchstens 20 Minuten, Rest in Sekunden", async () => {
    const files: Record<string, string> = {};
    for (let i = 1; i <= 262; i++) {
      const id = `KAR-${String(i).padStart(3, "0")}`;
      files[`${READY}/${id}-x.md`] = brFile(id, i === 1 ? [] : [`KAR-${String(i - 1).padStart(3, "0")}`]);
    }
    const started = Date.now();
    const { repoFs, decision, runClaude } = await run(files);
    const workerMs = Date.now() - started;

    expect(runClaude).toHaveBeenCalledTimes(1);
    const [, prompt, opts] = runClaude.mock.calls[0] as unknown as [string, string, { timeoutMs: number }];
    // Die Grenze liegt unter dem eingestellten Zeitlimit (hier vier Stunden) …
    expect(opts.timeoutMs).toBe(DEPENDENCIES_CLAUDE_LIMIT_MS);
    // … und mit Luft unter dreißig Minuten.
    expect(DEPENDENCIES_CLAUDE_LIMIT_MS).toBeLessThanOrEqual(20 * 60 * 1000);
    // Übersicht statt Volltext: keine Datei steht ganz im Prompt.
    expect(prompt).toContain("KAR-262 | KAR-262 Titel | funktion | ready/");
    expect(prompt).not.toContain("Volltext von");
    // Was der Worker selbst tut, kostet Sekunden — hier die ganze Kette nach planning/.
    expect(workerMs).toBeLessThan(10_000);
    expect(repoFs.files(PLANNING)).toHaveLength(262);
    expect(decision.kind).toBe("success");
  });

  it("AC9: ein kürzeres eingestelltes Zeitlimit gilt weiter", async () => {
    const { deps } = memoryRepo({ [`${READY}/KAR-01-a.md`]: brFile("KAR-01", []) });
    const runClaude = answering();
    await executeStep(
      repo,
      depTask,
      [],
      baseDeps({ ...deps, runClaude, getRunTimeoutMs: vi.fn(async () => 5 * 60 * 1000) }),
    );
    const [, , opts] = runClaude.mock.calls[0] as unknown as [string, string, { timeoutMs: number }];
    expect(opts.timeoutMs).toBe(5 * 60 * 1000);
  });
});
