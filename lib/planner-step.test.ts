import { describe, it, expect, vi } from "vitest";
import { executeStep, type ExecuteDeps } from "./execute-step";
import { defaultTaskTypes, PLANNER_TASK_ID } from "./task-types";
import type { Repo } from "./repos";
import type { ClaudeOutcome } from "./claude-runner";
import { frontmatterValue } from "./business-requirements";
import {
  PLANNER_CLAUDE_LIMIT_MS,
  PLANNER_LABEL,
  PLANNER_MAX_PER_RUN,
  PLANNER_WAIT_PREFIX,
  highestRequirementNumber,
  requirementFileName,
} from "./planner-step";
import { RECURRING_MD, type RunLogEntry } from "./run-log";

// req-073 durch den echten executeStep: git, Claude und das Dateisystem sind
// gefälscht — als ein Repo im Speicher, das schreibt, verschiebt, committet
// und pusht.

const repo: Repo = { id: "r1", name: "ischenka", url: "github.com/kruianer/ischenka", active: true, model: "sonnet", monitored: false };
const plannerTask = { ...defaultTaskTypes().find((t) => t.id === PLANNER_TASK_ID)!, active: true };
const now = new Date(2026, 11, 11, 15, 0, 0);

const BR = "delivery/business-requirements";
const PLANNING = `${BR}/planning`;
const REQ = "delivery/requirements";
const READY = `${REQ}/ready`;

/** Eine Business-Requirement-Datei; `bautAuf` null lässt das Feld weg. */
function brFile(id: string, titel: string, bautAuf: string[] | null, schicht = "funktion"): string {
  const head = ["---", `id: "${id}"`, `titel: "${titel}"`, `schicht: ${schicht}`];
  if (bautAuf !== null) head.push(`baut_auf: [${bautAuf.map((x) => JSON.stringify(x)).join(", ")}]`);
  head.push("---", "", `## ${titel}`, "", `Volltext von ${id}.`, "");
  return head.join("\n");
}

/** Ein Functional Requirement, wie Claude es schreibt. */
function frContent(key: string): string {
  return [
    "---",
    "id: req-999",
    `title: "FR zu ${key}"`,
    "app: ischenka",
    "---",
    "",
    "# Goal (Why)",
    "",
    "# Acceptance Criteria",
    "",
    `- [ ] Gegeben ${key}, wenn etwas, dann etwas.`,
    "",
    "# Annahmen",
    "",
    "- Annahme: keine weiteren.",
    "",
  ].join("\n");
}

function memoryRepo(initial: Record<string, string>) {
  let tree = new Map(Object.entries(initial));
  let committed = new Map(tree);
  let pushed = new Map(tree);
  let commits = 0;
  let unpushed = 0;
  const repoFs = {
    get tree() {
      return tree;
    },
    get pushed() {
      return pushed;
    },
    get commits() {
      return commits;
    },
    files(prefix: string) {
      return [...tree.keys()].filter((k) => k.startsWith(`${prefix}/`)).sort();
    },
    names(prefix: string) {
      return repoFs.files(prefix).map((k) => k.slice(prefix.length + 1));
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
    commitLocal: vi.fn(async () => {
      committed = new Map(tree);
      commits += 1;
      unpushed += 1;
      return { committed: true, detail: "committet" };
    }),
    pushStages: vi.fn(async () => {
      const n = unpushed;
      unpushed = 0;
      pushed = new Map(committed);
      return { pushed: n, detail: n ? `${n} Etappe(n) gesichert` : "" };
    }),
  };
  return { repoFs, deps };
}

/**
 * Ein Claude, das die vorgegebene Datei schreibt — und nebenbei etwas, das
 * nicht mitgehen darf. `fail` nennt Kennungen, bei denen es nichts schreibt.
 */
function writingClaude(tree: () => Map<string, string>, fail: Record<string, string> = {}) {
  return vi.fn(async (_dir: string, prompt: string, _opts?: unknown): Promise<ClaudeOutcome> => {
    const key = prompt.match(/Business Requirement "([^"]+)"/)![1];
    const target = prompt.match(/GENAU diese Datei: (\S+)/)![1];
    tree().set("app/MUELL.ts", "von Claude angelegt");
    if (key in fail) return { ok: true, summary: fail[key], report: fail[key] };
    tree().set(target, frContent(key));
    return { ok: true, summary: "geschrieben", report: "geschrieben" };
  });
}

function baseDeps(over: Partial<ExecuteDeps>): Partial<ExecuteDeps> {
  return {
    token: "tok",
    now: () => now,
    prepareRepo: vi.fn(async () => ({ dir: "/work/ischenka", branch: "dev" })),
    getRunTimeoutMs: vi.fn(async () => 4 * 60 * 60 * 1000),
    getPlannerLimit: vi.fn(async () => 5),
    setCurrentMd: vi.fn(async () => {}),
    setCurrentOutput: vi.fn(async () => {}),
    setCurrentModel: vi.fn(async () => {}),
    ...over,
  };
}

async function run(
  files: Record<string, string>,
  opts: { limit?: number; fail?: Record<string, string>; log?: RunLogEntry[]; over?: Partial<ExecuteDeps> } = {},
) {
  const mem = memoryRepo(files);
  const runClaude = writingClaude(() => mem.repoFs.tree, opts.fail);
  const decision = await executeStep(
    repo,
    plannerTask,
    opts.log ?? [],
    baseDeps({ ...mem.deps, runClaude, getPlannerLimit: vi.fn(async () => opts.limit ?? 5), ...opts.over }),
  );
  return { ...mem, decision, runClaude };
}

function message(d: Awaited<ReturnType<typeof executeStep>>): string {
  if (d.kind !== "success") throw new Error(`${d.kind}: ${"message" in d ? d.message : ""}`);
  return d.message;
}

/** Aus welchem Business Requirement stammt das Functional Requirement? */
function originIn(repoFs: { tree: Map<string, string> }, rel: string): string | null {
  return frontmatterValue(repoFs.tree.get(rel) ?? "", "business_requirement");
}

describe("Planer: Übergabe in Baureihenfolge (req-073)", () => {
  it("AC1: exportieren baut auf anlegen → anlegen bekommt die niedrigere Nummer in ready/", async () => {
    // Dateinamen absichtlich so, dass "exportieren" alphabetisch vorn läge.
    const { repoFs, decision } = await run({
      [`${PLANNING}/DRK-01-a-exportieren.md`]: brFile("DRK-02", "Drink exportieren", ["DRK-01"]),
      [`${PLANNING}/DRK-02-z-anlegen.md`]: brFile("DRK-01", "Drink anlegen", []),
      [`${REQ}/done/req-072-vorher.md`]: "---\nid: req-072\n---\n",
    });
    expect(repoFs.names(READY)).toEqual(["req-073-drink-anlegen.md", "req-074-drink-exportieren.md"]);
    expect(originIn(repoFs, `${READY}/req-073-drink-anlegen.md`)).toBe("DRK-01");
    expect(originIn(repoFs, `${READY}/req-074-drink-exportieren.md`)).toBe("DRK-02");
    // Der Worker vergibt die Nummer, nicht Claude.
    expect(frontmatterValue(repoFs.tree.get(`${READY}/req-073-drink-anlegen.md`)!, "id")).toBe("req-073");
    // Die Business Requirements liegen danach in done/, auf dem Server.
    expect(repoFs.names(`${BR}/done`)).toEqual(["DRK-01-a-exportieren.md", "DRK-02-z-anlegen.md"]);
    expect(repoFs.files(PLANNING)).toEqual([]);
    expect([...repoFs.pushed.keys()]).toContain(`${READY}/req-074-drink-exportieren.md`);
    expect(decision.kind).toBe("success");
  });

  it("AC1: das Functional Requirement trägt Herkunft, Abnahmekriterien und Annahmen wie ein Entwurf (req-060)", async () => {
    const { repoFs } = await run({ [`${PLANNING}/DRK-01.md`]: brFile("DRK-01", "Drink anlegen", []) });
    const fr = repoFs.tree.get(`${READY}/req-001-drink-anlegen.md`)!;
    expect(frontmatterValue(fr, "business_requirements_dokument")).toBe("DRK-01.md");
    expect(fr).toContain("- [ ] Gegeben DRK-01");
    expect(fr).toContain("Annahme:");
    expect(fr).toContain(`${BR}/done/DRK-01.md`);
  });

  it("AC1: der Prompt öffnet nur den Kandidaten und nennt die Grundlage samt ihrem Functional Requirement", async () => {
    const { runClaude } = await run({
      [`${PLANNING}/DRK-01.md`]: brFile("DRK-01", "Drink anlegen", []),
      [`${PLANNING}/DRK-02.md`]: brFile("DRK-02", "Drink exportieren", ["DRK-01"]),
    });
    const second = runClaude.mock.calls[1][1] as string;
    expect(second).toContain(`${PLANNING}/DRK-02.md`);
    expect(second).not.toContain(`${PLANNING}/DRK-01.md`);
    expect(second).toContain(`DRK-01 (${READY}/req-001-drink-anlegen.md)`);
  });

  it("was Claude sonst anfasst, geht nicht mit — der Planer ändert keinen Code", async () => {
    const { repoFs } = await run({ [`${PLANNING}/DRK-01.md`]: brFile("DRK-01", "Drink anlegen", []) });
    expect(repoFs.tree.has("app/MUELL.ts")).toBe(false);
  });

  it("eine Kette über mehrere Stufen kommt in Reihenfolge — Schicht vor Dateiname, Grundlage vor beidem", async () => {
    const { repoFs } = await run({
      [`${PLANNING}/A.md`]: brFile("A", "Alpha", ["C"], "fundament"),
      [`${PLANNING}/B.md`]: brFile("B", "Beta", [], "funktion"),
      [`${PLANNING}/C.md`]: brFile("C", "Gamma", [], "grundobjekt"),
    });
    expect(repoFs.names(READY)).toEqual(["req-001-gamma.md", "req-002-alpha.md", "req-003-beta.md"]);
  });

  it("AC5: A baut auf B, B auf A → keines übergeben, der Kreis steht im Verlauf, die übrigen gehen weiter", async () => {
    const { repoFs, decision } = await run({
      [`${PLANNING}/A.md`]: brFile("A", "Alpha", ["B"]),
      [`${PLANNING}/B.md`]: brFile("B", "Beta", ["A"]),
      [`${PLANNING}/C.md`]: brFile("C", "Gamma", ["A"]),
      [`${PLANNING}/D.md`]: brFile("D", "Delta", []),
    });
    expect(repoFs.names(PLANNING)).toEqual(["A.md", "B.md", "C.md"]);
    expect(repoFs.names(READY)).toEqual(["req-001-delta.md"]);
    const msg = message(decision);
    expect(msg).toContain("Kreis: A → B → A — keines davon übergeben");
    expect(msg).toContain("bleibt in planning/: C: wartet auf A, das nicht übergeben werden kann");
  });

  it("AC5: auch ein Kreis auf sich selbst bricht den Lauf nicht ab", async () => {
    const { repoFs, decision } = await run({
      [`${PLANNING}/A.md`]: brFile("A", "Alpha", ["A"]),
      [`${PLANNING}/D.md`]: brFile("D", "Delta", []),
    });
    expect(repoFs.names(READY)).toEqual(["req-001-delta.md"]);
    expect(message(decision)).toContain("Kreis: A → A");
  });

  it("AC6: baut_auf zeigt auf etwas in ready/ oder draft/ → nicht übergeben, der Verlauf sagt warum", async () => {
    const { repoFs, decision, runClaude } = await run({
      [`${BR}/ready/X.md`]: brFile("X", "Ex", []),
      [`${BR}/draft/Y.md`]: brFile("Y", "Ypsilon", []),
      [`${PLANNING}/A.md`]: brFile("A", "Alpha", ["X"]),
      [`${PLANNING}/B.md`]: brFile("B", "Beta", ["Y"]),
    });
    expect(runClaude).not.toHaveBeenCalled();
    expect(repoFs.names(PLANNING)).toEqual(["A.md", "B.md"]);
    expect(repoFs.files(READY)).toEqual([]);
    const msg = message(decision);
    expect(msg).toContain("bleibt in planning/: A: Grundlage X liegt noch in ready/ — noch nicht einmal geplant");
    expect(msg).toContain("bleibt in planning/: B: Grundlage Y liegt noch in draft/ — noch nicht einmal geplant");
  });

  it("AC6: eine Grundlage in done/ gilt als übergeben", async () => {
    const { repoFs, decision } = await run({
      [`${BR}/done/X.md`]: brFile("X", "Ex", []),
      [`${PLANNING}/A.md`]: brFile("A", "Alpha", ["X"]),
    });
    expect(repoFs.names(READY)).toEqual(["req-001-alpha.md"]);
    expect(message(decision)).toContain("baut auf X (schon übergeben)");
  });

  it("AC9: der Verlauf nennt, was übergeben wurde, in welcher Reihenfolge und warum", async () => {
    const { decision } = await run(
      {
        [`${PLANNING}/DRK-02.md`]: brFile("DRK-02", "Drink exportieren", ["DRK-01"]),
        [`${PLANNING}/DRK-01.md`]: brFile("DRK-01", "Drink anlegen", [], "grundobjekt"),
        [`${READY}/req-010-schon-da.md`]: frContent("ALT"),
      },
      { limit: 5 },
    );
    const msg = message(decision);
    expect(msg).toContain("2 Business Requirements übergeben (Vorzugslimit 5, 1 unbearbeitet in ready/ → 4 frei)");
    expect(msg).toContain(
      "1. DRK-01 → req-011-drink-anlegen.md (hängt von nichts ab, Schicht grundobjekt); " +
        "2. DRK-02 → req-012-drink-exportieren.md (baut auf DRK-01 (davor), Schicht funktion)",
    );
    expect(msg).toContain("warum diese: die ersten in Baureihenfolge");
    expect(msg).toContain("noch in planning/: 0");
  });

  it("AC10: ohne baut_auf-Feld → hängt von nichts ab, die Datei steht im Verlauf", async () => {
    const { repoFs, decision } = await run({
      [`${PLANNING}/ALT-01-bestand.md`]: brFile("ALT-01", "Alter Bestand", null),
    });
    expect(repoFs.names(READY)).toEqual(["req-001-alter-bestand.md"]);
    const msg = message(decision);
    expect(msg).toContain('ALT-01-bestand.md hat kein baut_auf — behandelt als "hängt von nichts ab"');
    expect(msg).toContain("ALT-01 → req-001-alter-bestand.md (kein baut_auf — hängt von nichts ab");
  });

  it("nichts in planning/ → kein Lauf, keine Zeile im Verlauf", async () => {
    const { decision, runClaude } = await run({ [`${BR}/ready/A.md`]: brFile("A", "Alpha", []) });
    expect(decision.kind).toBe("skip");
    expect(runClaude).not.toHaveBeenCalled();
  });
});

describe("Planer: Hilfen (req-073)", () => {
  it("die nächste Nummer kommt aus allen Ordnern, dreistellig", () => {
    expect(highestRequirementNumber(["req-009-a.md", "req-120-b.md", "README.md", "bug-500.md"])).toBe(120);
    expect(requirementFileName(7, "DRK-01 Drink anlegen")).toBe("req-007-drink-anlegen.md");
    expect(requirementFileName(74, "Größe ändern")).toBe("req-074-grosse-andern.md");
  });

  it("der Planer läuft nicht nur einmal am Tag — ihn bremst das Vorzugslimit", async () => {
    const { runsOncePerDay, sourceFor } = await import("./task-source");
    expect(runsOncePerDay(sourceFor(PLANNER_TASK_ID))).toBe(false);
    expect(plannerTask.label).toBe(PLANNER_LABEL);
  });
});

describe("Planer: Vorzugslimit (req-073)", () => {
  function twenty(): Record<string, string> {
    const files: Record<string, string> = {};
    for (let i = 1; i <= 20; i++) {
      const id = `BR-${String(i).padStart(2, "0")}`;
      files[`${PLANNING}/${id}.md`] = brFile(id, `Titel ${id}`, i % 2 === 0 ? [`BR-${String(i - 1).padStart(2, "0")}`] : []);
    }
    return files;
  }

  it("AC3: zwanzig in planning/, Limit 5 → danach höchstens 5 unbearbeitete in ready/", async () => {
    const { repoFs, runClaude, decision } = await run(twenty(), { limit: 5 });
    expect(repoFs.files(READY)).toHaveLength(5);
    expect(runClaude).toHaveBeenCalledTimes(5);
    expect(repoFs.files(PLANNING)).toHaveLength(15);
    expect(message(decision)).toContain("noch in planning/: 15");
  });

  it("AC3: was schon in ready/ liegt, zählt mit — es wird nur bis zum Limit aufgefüllt", async () => {
    const { repoFs, decision } = await run(
      { ...twenty(), [`${READY}/req-001-alt.md`]: frContent("ALT"), [`${READY}/req-002-alt.md`]: frContent("ALT2") },
      { limit: 5 },
    );
    expect(repoFs.files(READY)).toHaveLength(5);
    expect(message(decision)).toContain("3 Business Requirements übergeben (Vorzugslimit 5, 2 unbearbeitet in ready/ → 3 frei)");
  });

  it("AC3: das Limit kommt aus den Einstellungen", async () => {
    const { repoFs } = await run(twenty(), { limit: 2 });
    expect(repoFs.files(READY)).toHaveLength(2);
  });

  it("AC4: ready/ hat schon 5, Limit 5 → nichts übergeben, der Verlauf sagt, dass er auf den Worker wartet", async () => {
    const ready: Record<string, string> = {};
    for (let i = 1; i <= 5; i++) ready[`${READY}/req-00${i}-x.md`] = frContent(`X${i}`);
    const { repoFs, runClaude, decision } = await run({ ...twenty(), ...ready }, { limit: 5 });
    expect(runClaude).not.toHaveBeenCalled();
    expect(repoFs.files(READY)).toHaveLength(5);
    expect(repoFs.files(PLANNING)).toHaveLength(20);
    expect(repoFs.commits).toBe(0);
    const msg = message(decision);
    expect(msg.startsWith(PLANNER_WAIT_PREFIX)).toBe(true);
    expect(msg).toContain("5 unbearbeitete Requirements in ready/, Vorzugslimit 5 — nichts übergeben");
  });

  it("AC4: dasselbe Warten steht nicht alle fünf Minuten neu im Verlauf", async () => {
    const ready: Record<string, string> = {};
    for (let i = 1; i <= 5; i++) ready[`${READY}/req-00${i}-x.md`] = frContent(`X${i}`);
    const first = await run({ ...twenty(), ...ready }, { limit: 5 });
    const said: RunLogEntry = {
      id: 1,
      startedAt: new Date(2026, 11, 11, 14, 55).toISOString(),
      endedAt: new Date(2026, 11, 11, 14, 55).toISOString(),
      repo: repo.name,
      taskType: PLANNER_LABEL,
      status: "success",
      message: message(first.decision),
      md: RECURRING_MD,
    };
    const second = await run({ ...twenty(), ...ready }, { limit: 5, log: [said] });
    expect(second.decision.kind).toBe("skip");
  });
});

describe("Planer: Scheitern (req-073)", () => {
  it("AC7: kein Functional Requirement entstanden → das Business Requirement liegt in failed/, der Verlauf nennt den Grund", async () => {
    const { repoFs, decision } = await run(
      {
        [`${PLANNING}/A.md`]: brFile("A", "Alpha", []),
        [`${PLANNING}/B.md`]: brFile("B", "Beta", []),
      },
      { fail: { A: "Ich konnte das nicht schreiben." } },
    );
    expect(repoFs.names(`${BR}/failed`)).toEqual(["A.md"]);
    expect(repoFs.names(READY)).toEqual(["req-001-beta.md"]); // die Nummer wird nicht verschenkt
    expect([...repoFs.pushed.keys()]).toContain(`${BR}/failed/A.md`);
    expect(message(decision)).toContain("A nach failed/: kein Functional Requirement entstanden: Ich konnte das nicht schreiben.");
  });

  it("AC7: ein Functional Requirement ohne Abnahmekriterien zählt nicht", async () => {
    const mem = memoryRepo({ [`${PLANNING}/A.md`]: brFile("A", "Alpha", []) });
    const runClaude = vi.fn(async (_dir: string, prompt: string): Promise<ClaudeOutcome> => {
      mem.repoFs.tree.set(prompt.match(/GENAU diese Datei: (\S+)/)![1], "---\nid: req-1\n---\n\n# Goal\n");
      return { ok: true, summary: "ok", report: "ok" };
    });
    const decision = await executeStep(repo, plannerTask, [], baseDeps({ ...mem.deps, runClaude }));
    expect(mem.repoFs.names(`${BR}/failed`)).toEqual(["A.md"]);
    expect(mem.repoFs.files(READY)).toEqual([]);
    expect(message(decision)).toContain("A nach failed/: Functional Requirement ohne Abnahmekriterien verworfen");
  });

  it("AC7: ein Claude-Lauf, der abbricht, legt es nach failed/ — mit Grund", async () => {
    const mem = memoryRepo({ [`${PLANNING}/A.md`]: brFile("A", "Alpha", []) });
    const runClaude = vi.fn(async (): Promise<ClaudeOutcome> => ({ ok: false, summary: "exit code 1", report: "" }));
    const decision = await executeStep(repo, plannerTask, [], baseDeps({ ...mem.deps, runClaude }));
    expect(mem.repoFs.names(`${BR}/failed`)).toEqual(["A.md"]);
    expect(message(decision)).toContain("A nach failed/: Claude-Lauf: exit code 1");
  });

  it("AC7: widerspricht es der Vision, wird nichts übergeben — failed/, Grund im Verlauf", async () => {
    const { repoFs, decision } = await run(
      { [`${PLANNING}/A.md`]: brFile("A", "Alpha", []) },
      { fail: { A: "WIDERSPRUCH ZUR VISION: verlangt Werbung" } },
    );
    expect(repoFs.names(`${BR}/failed`)).toEqual(["A.md"]);
    expect(message(decision)).toContain("A nach failed/: widerspricht der Vision: verlangt Werbung");
  });

  it("scheitert eine Grundlage, bleibt was darauf aufbaut in planning/ — es bekommt keine Nummer ohne Grundlage davor", async () => {
    const { repoFs, decision } = await run(
      {
        [`${PLANNING}/A.md`]: brFile("A", "Alpha", []),
        [`${PLANNING}/B.md`]: brFile("B", "Beta", ["A"]),
      },
      { fail: { A: "nichts" } },
    );
    expect(repoFs.names(PLANNING)).toEqual(["B.md"]);
    expect(repoFs.files(READY)).toEqual([]);
    expect(message(decision)).toContain("B bleibt in planning/: Grundlage A wurde in diesem Lauf nicht übergeben");
  });

  it("schon gebaut → kein Functional Requirement, eine Notiz, das Business Requirement nach done/", async () => {
    const { repoFs, decision } = await run(
      { [`${PLANNING}/A.md`]: brFile("A", "Alpha", []) },
      { fail: { A: "SCHON GEBAUT: steht in req-012" } },
    );
    expect(repoFs.names(`${BR}/done`)).toEqual(["A.md"]);
    expect(repoFs.files(READY)).toEqual([]);
    expect(repoFs.files(`${BR}/schon-gebaut`)).toHaveLength(1);
    expect(message(decision)).toContain("A ist schon gebaut, kein Functional Requirement: steht in req-012");
  });

  it("ein Rate-Limit ist eine Pause: das Business Requirement bleibt in planning/, Übergebenes bleibt übergeben", async () => {
    const mem = memoryRepo({
      [`${PLANNING}/A.md`]: brFile("A", "Alpha", []),
      [`${PLANNING}/B.md`]: brFile("B", "Beta", []),
    });
    const writer = writingClaude(() => mem.repoFs.tree);
    let calls = 0;
    const runClaude = vi.fn(async (dir: string, prompt: string): Promise<ClaudeOutcome> => {
      calls += 1;
      if (calls === 2) return { ok: false, summary: "You've hit your usage limit · resets 6pm", report: "" };
      return writer(dir, prompt);
    });
    const decision = await executeStep(repo, plannerTask, [], baseDeps({ ...mem.deps, runClaude }));
    expect(decision.kind).toBe("rate-limited");
    expect(mem.repoFs.names(PLANNING)).toEqual(["B.md"]);
    expect([...mem.repoFs.pushed.keys()]).toContain(`${READY}/req-001-alpha.md`);
    expect(mem.repoFs.files(`${BR}/failed`)).toEqual([]);
  });

  it("ein fehlgeschlagener Push ist kein Erfolg — was nicht auf dem Server liegt, ist nicht übergeben", async () => {
    const { decision } = await run(
      { [`${PLANNING}/A.md`]: brFile("A", "Alpha", []) },
      { over: { pushStages: vi.fn(async () => ({ pushed: 0, detail: "Push abgelehnt" })) } },
    );
    expect(decision.kind).toBe("error");
    expect("message" in decision && decision.message).toContain("Push fehlgeschlagen: Push abgelehnt");
  });
});

describe("Planer: Größe und Dauer (req-073)", () => {
  function many(n: number): Record<string, string> {
    const files: Record<string, string> = {};
    for (let i = 1; i <= n; i++) {
      const id = `KAR-${String(i).padStart(3, "0")}`;
      files[`${PLANNING}/${id}-x.md`] = brFile(id, `Titel ${id}`, i === 1 ? [] : [`KAR-${String(i - 1).padStart(3, "0")}`]);
    }
    return files;
  }

  it("AC8: 262 in planning/ → höchstens zwanzig Dateien im Volltext, Claude zusammen unter zwanzig Minuten", async () => {
    const started = Date.now();
    // Selbst ein zu hoch gesetztes Limit öffnet nicht mehr als zwanzig.
    const { runClaude, repoFs, decision } = await run(many(262), { limit: 50 });
    const workerMs = Date.now() - started;

    expect(PLANNER_MAX_PER_RUN).toBeLessThanOrEqual(20);
    expect(runClaude.mock.calls.length).toBeLessThanOrEqual(20);
    for (const call of runClaude.mock.calls) {
      const prompt = call[1] as string;
      // Je Lauf genau eine Business-Requirement-Datei zum Öffnen — kein Volltext im Prompt.
      expect(prompt.match(new RegExp(`${PLANNING}/`, "g"))).toHaveLength(1);
      expect(prompt).not.toContain("Volltext von");
      const opts = call[2] as unknown as { timeoutMs: number };
      expect(opts.timeoutMs).toBeLessThanOrEqual(PLANNER_CLAUDE_LIMIT_MS);
    }
    expect(PLANNER_CLAUDE_LIMIT_MS).toBeLessThan(20 * 60 * 1000);
    // Was der Worker selbst tut (Übersicht, Reihenfolge), kostet Sekunden.
    expect(workerMs).toBeLessThan(10_000);
    expect(repoFs.names(READY)[0]).toBe("req-001-titel-kar-001.md");
    expect(message(decision)).toContain("noch in planning/: 242");
  });

  it("AC8: die Zeit gilt für alle Claude-Läufe zusammen — ist sie um, bleibt der Rest in planning/", async () => {
    let clock = now.getTime();
    const mem = memoryRepo(many(10));
    const writer = writingClaude(() => mem.repoFs.tree);
    const limits: number[] = [];
    const runClaude = vi.fn(async (dir: string, prompt: string, opts?: { timeoutMs?: number }): Promise<ClaudeOutcome> => {
      limits.push(opts?.timeoutMs ?? 0);
      clock += 7 * 60 * 1000; // jeder Lauf dauert sieben Minuten
      return writer(dir, prompt);
    });
    const decision = await executeStep(
      repo,
      plannerTask,
      [],
      baseDeps({ ...mem.deps, runClaude, now: () => new Date(clock), getPlannerLimit: vi.fn(async () => 10) }),
    );
    // 18 Minuten: nach drei Läufen (21 Minuten) ist Schluss.
    expect(runClaude).toHaveBeenCalledTimes(3);
    expect(limits).toEqual([PLANNER_CLAUDE_LIMIT_MS, PLANNER_CLAUDE_LIMIT_MS - 7 * 60_000, PLANNER_CLAUDE_LIMIT_MS - 14 * 60_000]);
    expect(mem.repoFs.files(READY)).toHaveLength(3);
    expect(mem.repoFs.files(PLANNING)).toHaveLength(7);
    expect(message(decision)).toContain("KAR-004 bleibt in planning/: Zeit des Laufs um — kommt im nächsten Lauf dran");
  });

  it("AC8: ein kürzeres eingestelltes Zeitlimit gilt weiter", async () => {
    const { runClaude } = await run(many(1), { over: { getRunTimeoutMs: vi.fn(async () => 5 * 60 * 1000) } });
    expect((runClaude.mock.calls[0][2] as unknown as { timeoutMs: number }).timeoutMs).toBe(5 * 60 * 1000);
  });
});

describe("Planer: der Worker baut in Übergabe-Reihenfolge (req-073)", () => {
  it("AC2: was der Planer übergibt, nimmt die Warteschlange des Workers in derselben Reihenfolge", async () => {
    const { oldestMd } = await import("./task-source");
    const { repoFs } = await run({
      [`${PLANNING}/A-exportieren.md`]: brFile("DRK-02", "Drink exportieren", ["DRK-01"]),
      [`${PLANNING}/B-anlegen.md`]: brFile("DRK-01", "Drink anlegen", []),
      [`${REQ}/done/req-099-alt.md`]: "---\nid: req-099\n---\n",
    });
    const queue = repoFs.names(READY);
    // Der Worker nimmt immer die älteste Datei aus ready/ (dieselbe Funktion wie
    // im Requirement-Schritt) — erst wenn "anlegen" fertig ist, ist "exportieren" dran.
    expect(oldestMd(queue)).toBe("req-100-drink-anlegen.md");
    expect(oldestMd(queue.filter((n) => n !== "req-100-drink-anlegen.md"))).toBe("req-101-drink-exportieren.md");
  });
});
