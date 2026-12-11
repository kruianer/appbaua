import { describe, it, expect, vi } from "vitest";
import { executeStep, type ExecuteDeps } from "./execute-step";
import { defaultTaskTypes } from "./task-types";
import type { Repo } from "./repos";
import type { ClaudeOutcome } from "./claude-runner";
import { RECURRING_MD, type RunLogEntry } from "./run-log";
import {
  ALREADY_BUILT_DIR,
  BR_FOLDERS,
  BR_DOC_FIELD,
  BR_KEY_FIELD,
  frontmatterValue,
} from "./business-requirements";

// req-060 durch den echten executeStep: nur git, Claude und das Dateisystem
// sind gefälscht — als ein Repo im Speicher, das committet, verwirft und
// pusht wie ein echtes. So zeigen die Tests, was zwei Läufe hintereinander
// wirklich im Repo hinterlassen.

const repo: Repo = { id: "r1", name: "ischenka", url: "github.com/kruianer/ischenka", active: true, model: "sonnet", monitored: false };
const brTask = defaultTaskTypes().find((t) => t.id === "business-requirements")!;
const now = new Date(2026, 11, 4, 15, 0, 0);

const BR_DIR = "delivery/business-requirements";
const DRAFT = "delivery/requirements/draft";

function brDoc(count: number, prefix = "BR"): string {
  const parts = ["# Business Requirements", ""];
  for (let i = 1; i <= count; i++) {
    parts.push(`## ${prefix}-${String(i).padStart(3, "0")} Funktion ${i}`, "", `Die App kann ${i}.`, "");
  }
  return parts.join("\n");
}

/** Ein Repo im Speicher: Arbeitskopie, letzter Commit, gepushter Stand. */
function memoryRepo(initial: Record<string, string>) {
  let tree = new Map(Object.entries(initial));
  let committed = new Map(tree);
  let commits = 0;
  let pushed = 0;
  const repoFs = {
    get tree() {
      return tree;
    },
    get pushedCommits() {
      return pushed;
    },
    /** Was auf dem Remote liegt, sobald alles Gepushte da ist. */
    files(prefix: string) {
      return [...tree.keys()].filter((k) => k.startsWith(`${prefix}/`)).sort();
    },
    write(rel: string, content: string) {
      tree.set(rel, content);
    },
  };
  const deps: Partial<ExecuteDeps> = {
    listReady: vi.fn(async (_dir: string, rel: string) => {
      const names = new Set<string>();
      for (const key of tree.keys()) {
        if (!key.startsWith(`${rel}/`)) continue;
        names.add(key.slice(rel.length + 1).split("/")[0]);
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
      return { committed: true, detail: "committet" };
    }),
    pushStages: vi.fn(async () => {
      const n = commits - pushed;
      pushed = commits;
      return n > 0 ? { pushed: n, detail: `${n} Etappe(n) gesichert` } : { pushed: 0, detail: "" };
    }),
  };
  return { repoFs, deps };
}

const DRAFT_MD = (n: number, extra = "") =>
  [
    "---",
    `id: req-${n}`,
    `title: Entwurf ${n}`,
    "---",
    "",
    "# Goal (Why)",
    "",
    "Weil.",
    "",
    "# Acceptance Criteria",
    "",
    "- [ ] Given x, when y, then z.",
    "",
    "# Annahmen",
    "",
    "- Annahme: die Liste ist privat.",
    extra,
  ].join("\n");

/**
 * Ein Claude, der für jedes BR einen Entwurf nach draft/ schreibt — mit einer
 * fortlaufenden Nummer, wie es der Prompt verlangt.
 */
function writingClaude(
  repoFs: ReturnType<typeof memoryRepo>["repoFs"],
  per: (prompt: string, call: number) => ClaudeOutcome | "draft" = () => "draft",
) {
  // weiterzählen ab der höchsten Nummer, die schon im Repo liegt
  let n = Math.max(100, ...[...repoFs.tree.keys()].map((k) => Number(k.match(/req-(\d+)/)?.[1] ?? 0)));
  let call = 0;
  return vi.fn(async (_dir: string, prompt: string): Promise<ClaudeOutcome> => {
    call += 1;
    const what = per(prompt, call);
    if (what !== "draft") return what;
    n += 1;
    repoFs.write(`${DRAFT}/req-${n}-entwurf.md`, DRAFT_MD(n));
    return { ok: true, summary: "Entwurf angelegt", report: "Entwurf angelegt" };
  });
}

function baseDeps(over: Partial<ExecuteDeps>): Partial<ExecuteDeps> {
  return {
    token: "tok",
    now: () => now,
    prepareRepo: vi.fn(async () => ({ dir: "/work/ischenka", branch: "dev" })),
    commitAndPush: vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" })),
    moveMd: vi.fn(async () => {}),
    setCurrentMd: vi.fn(async () => {}),
    setCurrentOutput: vi.fn(async () => {}),
    setCurrentModel: vi.fn(async () => {}),
    ...over,
  };
}

/** Welches BR ein Prompt bearbeiten lässt. */
const keyOf = (prompt: string) => prompt.match(/Business Requirement "([^"]+)"/)![1];

/** Aus welchem BR die Entwürfe in draft/ stammen, in Reihenfolge der Dateien. */
function draftOrigins(repoFs: ReturnType<typeof memoryRepo>["repoFs"]) {
  return repoFs
    .files(DRAFT)
    .map((rel) => frontmatterValue(repoFs.tree.get(rel)!, BR_KEY_FIELD));
}

describe("Business Requirements → Entwürfe (req-060)", () => {
  it("AC1: 208 BRs, keines bearbeitet → ein Lauf schreibt 10 Entwürfe", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(208) });
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(d.kind).toBe("success");
    expect(runClaude).toHaveBeenCalledTimes(10);
    expect(repoFs.files(DRAFT)).toHaveLength(10);
    expect(repoFs.pushedCommits).toBe(10); // alle zehn sind draußen
  });

  it("AC2: jeder Entwurf hat Abnahmekriterien — einer ohne wird nicht abgelegt, sein BR bleibt offen", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(2) });
    let n = 0;
    const runClaude = vi.fn(async (_dir: string, prompt: string): Promise<ClaudeOutcome> => {
      n += 1;
      const md = keyOf(prompt) === "BR-001" ? "---\nid: req-1\n---\n\n# Goal (Why)\n\nnur Text\n" : DRAFT_MD(n);
      repoFs.write(`${DRAFT}/req-${n}-x.md`, md);
      return { ok: true, summary: "ok", report: "ok" };
    });
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(draftOrigins(repoFs)).toEqual(["BR-002"]);
    for (const rel of repoFs.files(DRAFT)) {
      expect(repoFs.tree.get(rel)).toMatch(/# Acceptance Criteria\n\n- \[ \] /);
    }
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("kein Entwurf für BR-001: Entwurf ohne Abnahmekriterien verworfen — bleibt offen");
    expect(d.message).toContain("noch offen: 1 von 2");
  });

  it("AC3: im Entwurf steht, aus welchem Business Requirement er stammt", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(1) });
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude: writingClaude(repoFs) }));

    const md = repoFs.tree.get(repoFs.files(DRAFT)[0])!;
    expect(frontmatterValue(md, BR_KEY_FIELD)).toBe("BR-001");
    expect(frontmatterValue(md, BR_DOC_FIELD)).toBe("ischenka.md");
    expect(md).toContain('Business Requirement "BR-001" aus `delivery/business-requirements/ischenka.md`');
  });

  it("AC4: der Entwurf liegt in draft/, wo er auf die Freigabe wartet — nicht in ready/", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(1) });
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(repoFs.files(DRAFT)).toHaveLength(1);
    expect(repoFs.files("delivery/requirements/ready")).toEqual([]);
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain(`direkt in ${DRAFT}/`);
    expect(prompt).toContain("NICHT in ready/");
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain(`warten in ${DRAFT}/ auf Freigabe`);
  });

  it("AC5: Annahmen werden als solche verlangt — und überleben im Entwurf", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(1) });
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain('"# Annahmen"');
    expect(prompt).toContain('der mit "Annahme:" beginnt');
    expect(prompt).toContain("Frage nicht nach");
    expect(repoFs.tree.get(repoFs.files(DRAFT)[0])).toContain("# Annahmen\n\n- Annahme: die Liste ist privat.");
  });

  it("der Prompt trägt den Text des BR — und nur den", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(3) });
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    const prompt = (runClaude.mock.calls[1] as unknown as [string, string])[1];
    expect(prompt).toContain("## BR-002 Funktion 2\n\nDie App kann 2.");
    expect(prompt).not.toContain("Die App kann 3.");
    expect(prompt).toContain("delivery/vision.md");
  });
});

describe("Fortsetzen über Läufe hinweg (req-060)", () => {
  it("AC6: 10 bearbeitet, 198 offen → der nächste Lauf nimmt BR 11–20 und keines erneut", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(208) });
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    // Der Betreiber gibt zwei Entwürfe frei, einer ist schon umgesetzt — sie
    // bleiben bearbeitet, egal in welchem Ordner unter requirements/ sie liegen.
    const [first, second] = repoFs.files(DRAFT);
    repoFs.write(first.replace("/draft/", "/ready/"), repoFs.tree.get(first)!);
    repoFs.tree.delete(first);
    repoFs.write(second.replace("/draft/", "/done/"), repoFs.tree.get(second)!);
    repoFs.tree.delete(second);

    runClaude.mockClear();
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    const keys = runClaude.mock.calls.map((c) => keyOf((c as unknown as [string, string])[1]));
    expect(keys).toEqual(Array.from({ length: 10 }, (_, i) => `BR-${String(i + 11).padStart(3, "0")}`));
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("noch offen: 188 von 208");
  });

  it("AC7: bricht ein Lauf nach 4 Entwürfen ab, bleiben die 4 erhalten und der nächste setzt beim fünften fort", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(208) });
    const limited = writingClaude(repoFs, (_p, call) =>
      call === 5
        ? { ok: false, summary: "Claude AI usage limit reached|1900000000", report: "" }
        : "draft",
    );
    const first = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude: limited }));

    expect(first.kind).toBe("rate-limited");
    if (first.kind !== "rate-limited") return;
    expect(first.message).toContain("4 Entwürfe aus 4 Business Requirements");
    expect(first.message).toContain("4 Etappe(n) gesichert");
    expect(repoFs.pushedCommits).toBe(4);
    expect(draftOrigins(repoFs)).toEqual(["BR-001", "BR-002", "BR-003", "BR-004"]);

    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(keyOf((runClaude.mock.calls[0] as unknown as [string, string])[1])).toBe("BR-005");
    expect(draftOrigins(repoFs).slice(0, 4)).toEqual(["BR-001", "BR-002", "BR-003", "BR-004"]);
    expect(repoFs.files(DRAFT)).toHaveLength(14);
  });

  it("AC7: auch ein abgelaufenes Login oder ein echter Fehler nimmt das Fertige nicht mit", async () => {
    for (const summary of ["OAuth token has expired", "Claude-Lauf: Zeitlimit überschritten"]) {
      const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(20) });
      const runClaude = writingClaude(repoFs, (_p, call) =>
        call === 3 ? { ok: false, summary, report: "" } : "draft",
      );
      const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
      expect(d.kind).not.toBe("success");
      expect(repoFs.pushedCommits).toBe(2);
      expect(repoFs.files(DRAFT)).toHaveLength(2);
    }
  });

  it("ein von Hand gelöschter Entwurf macht sein BR wieder offen", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(12) });
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    repoFs.tree.delete(repoFs.files(DRAFT)[2]); // BR-003

    runClaude.mockClear();
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    const keys = runClaude.mock.calls.map((c) => keyOf((c as unknown as [string, string])[1]));
    expect(keys).toEqual(["BR-003", "BR-011", "BR-012"]);
  });

  // req-065: die Begrenzung auf einmal am Tag entfällt für diesen Task — wie
  // oft er am Tag läuft, entscheidet das eingestellte Tempo in der
  // Worker-Schleife (worker-loop.test.ts), nicht der Schritt selbst.
  it("ein Erfolg von heute lässt den Task NICHT mehr ruhen (req-065)", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(30) });
    const runClaude = writingClaude(repoFs);
    const today: RunLogEntry = {
      id: 1,
      startedAt: new Date(2026, 11, 4, 9, 0).toISOString(),
      endedAt: new Date(2026, 11, 4, 9, 30).toISOString(),
      repo: "ischenka",
      taskType: brTask.label,
      status: "success",
      message: "ok",
    } as RunLogEntry;
    const d = await executeStep(repo, brTask, [today], baseDeps({ ...deps, runClaude }));
    expect(d.kind).toBe("success");
    expect(runClaude).toHaveBeenCalled();
  });
});

describe("Verlauf und Entscheidungen (req-060)", () => {
  it("AC8: der Verlauf sagt, wie viele Entwürfe entstanden und wie viele BRs noch offen sind", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(208) });
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude: writingClaude(repoFs) }));

    expect(d).toMatchObject({ kind: "success", md: RECURRING_MD });
    if (d.kind !== "success") return;
    expect(d.message).toMatch(/^10 Entwürfe aus 10 Business Requirements/);
    expect(d.message).toContain("noch offen: 198 von 208 Business Requirements");
  });

  it("AC9: ein schon gebautes BR bekommt keinen Entwurf, der Verlauf sagt warum — und es bleibt bearbeitet", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(2) });
    const runClaude = writingClaude(repoFs, (prompt) =>
      keyOf(prompt) === "BR-001"
        ? { ok: true, summary: "SCHON GEBAUT: req-012 deckt die Liste ab", report: "Geprüft.\nSCHON GEBAUT: req-012 deckt die Liste ab" }
        : "draft",
    );
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(draftOrigins(repoFs)).toEqual(["BR-002"]);
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("kein Entwurf für BR-001, schon gebaut: req-012 deckt die Liste ab");
    expect(d.message).toContain("noch offen: 0 von 2");
    expect(repoFs.files(ALREADY_BUILT_DIR)).toHaveLength(1);

    // nicht erneut geprüft
    runClaude.mockClear();
    const again = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    expect(again.kind).toBe("skip");
    expect(runClaude).not.toHaveBeenCalled();
  });

  it("AC10: widerspricht ein BR der Vision, entsteht trotzdem ein Entwurf UND der Verlauf nennt den Widerspruch", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(1) });
    let n = 0;
    const runClaude = vi.fn(async (): Promise<ClaudeOutcome> => {
      n += 1;
      repoFs.write(`${DRAFT}/req-${n}-x.md`, DRAFT_MD(n));
      return {
        ok: true,
        summary: "angelegt",
        report: "Entwurf angelegt.\nWIDERSPRUCH ZUR VISION: verlangt Deploy nach prod ohne Freigabe",
      };
    });
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(repoFs.files(DRAFT)).toHaveLength(1);
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("Widerspruch zur Vision bei BR-001: verlangt Deploy nach prod ohne Freigabe");
  });

  it("AC11: mehrere unabhängig abnehmbare Funktionen → mehrere Entwürfe, alle mit demselben BR", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(1) });
    const runClaude = vi.fn(async (): Promise<ClaudeOutcome> => {
      repoFs.write(`${DRAFT}/req-101-liste-anlegen.md`, DRAFT_MD(101));
      repoFs.write(`${DRAFT}/req-102-liste-teilen.md`, DRAFT_MD(102));
      return { ok: true, summary: "zwei Entwürfe", report: "" };
    });
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(draftOrigins(repoFs)).toEqual(["BR-001", "BR-001"]);
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain("für jede einen eigenen Entwurf");
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toMatch(/^2 Entwürfe aus 1 Business Requirements/);
  });

  it("AC12: sind alle BRs bearbeitet, entsteht kein Entwurf", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(3) });
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude: writingClaude(repoFs) }));
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(d.kind).toBe("skip");
    expect(runClaude).not.toHaveBeenCalled();
    expect(repoFs.files(DRAFT)).toHaveLength(3);
  });

  it("AC13: ohne Dokument entsteht kein Entwurf und kein Fehler", async () => {
    const cases: Record<string, string>[] = [{}, { [`${BR_DIR}/README.md`]: "# So legst du ein Dokument ab" }];
    for (const initial of cases) {
      const { repoFs, deps } = memoryRepo(initial);
      const runClaude = writingClaude(repoFs);
      const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
      expect(d.kind).toBe("skip");
      expect(runClaude).not.toHaveBeenCalled();
      expect(repoFs.files(DRAFT)).toEqual([]);
    }
  });

  it("req-064 AC6: frisch umgestellt, nur die Anleitung im Ordner — mehrere Läufe bleiben still", async () => {
    // So sieht ein umgestelltes Repo aus: die echte Anleitung von appbaua und
    // leere Ordner mit Platzhalter, aber kein Dokument.
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const guide = readFileSync(path.resolve(__dirname, "..", BR_DIR, "README.md"), "utf8");
    const { repoFs, deps } = memoryRepo({
      [`${BR_DIR}/README.md`]: guide,
      [`${DRAFT}/.gitkeep`]: "",
      ["delivery/requirements/ready/.gitkeep"]: "",
    });
    const runClaude = writingClaude(repoFs);
    const commitAndPush = vi.fn(async () => ({ pushed: true, detail: "auf dev gepusht" }));
    for (const day of [4, 5, 6]) {
      const d = await executeStep(
        repo,
        brTask,
        [],
        baseDeps({ ...deps, runClaude, commitAndPush, now: () => new Date(2026, 11, day, 15, 0, 0) }),
      );
      expect(d.kind).toBe("skip");
    }
    expect(runClaude).not.toHaveBeenCalled();
    expect(commitAndPush).not.toHaveBeenCalled();
    expect(repoFs.pushedCommits).toBe(0);
    expect(repoFs.files(DRAFT)).toEqual([`${DRAFT}/.gitkeep`]);
    expect(repoFs.tree.get(`${BR_DIR}/README.md`)).toBe(guide);
  });

  it("AC15: zwei Dokumente werden in fester Reihenfolge abgearbeitet — nach Dateiname, jedes von vorn nach hinten", async () => {
    const { repoFs, deps } = memoryRepo({
      [`${BR_DIR}/zweites.md`]: brDoc(3, "ZW"),
      [`${BR_DIR}/erstes.md`]: brDoc(3, "ER"),
    });
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    const keys = runClaude.mock.calls.map((c) => keyOf((c as unknown as [string, string])[1]));
    expect(keys).toEqual(["ER-001", "ER-002", "ER-003", "ZW-001", "ZW-002", "ZW-003"]);
    const docs = repoFs.files(DRAFT).map((rel) => frontmatterValue(repoFs.tree.get(rel)!, BR_DOC_FIELD));
    expect(docs).toEqual(["erstes.md", "erstes.md", "erstes.md", "zweites.md", "zweites.md", "zweites.md"]);
  });

  it("nur die Entwürfe gehen mit — was Claude sonst anfasst, wird verworfen", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/ischenka.md`]: brDoc(1), "app/page.tsx": "alt" });
    const runClaude = vi.fn(async (): Promise<ClaudeOutcome> => {
      repoFs.write(`${DRAFT}/req-101-x.md`, DRAFT_MD(101));
      repoFs.write("app/page.tsx", "neu");
      repoFs.write(`${BR_DIR}/ischenka.md`, "umgeschrieben");
      return { ok: true, summary: "ok", report: "" };
    });
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(repoFs.tree.get("app/page.tsx")).toBe("alt");
    expect(repoFs.tree.get(`${BR_DIR}/ischenka.md`)).toBe(brDoc(1));
    expect(repoFs.files(DRAFT)).toHaveLength(1);
  });
});

// bug-050: Bei Landhus stand im Verlauf "21 Entwürfe … warten auf Freigabe",
// auf GitHub lagen 10. Ein Lauf, der nicht pushen konnte, darf seine Entwürfe
// nicht als entstanden melden — was nicht auf dem Server liegt, gibt es für
// den Betreiber nicht.
describe("Nicht gepushte Entwürfe (bug-050)", () => {
  const failingPush = vi.fn(async () => ({
    pushed: 0,
    detail: "2 Etappe(n) liegen lokal, Push fehlgeschlagen: protected branch",
  }));

  it("Repro: scheitert der Push am Ende, ist der Lauf ein Fehler und sagt, dass die Entwürfe NICHT auf dem Server sind", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/landhus.md`]: brDoc(2) });
    const d = await executeStep(
      repo,
      brTask,
      [],
      baseDeps({ ...deps, pushStages: failingPush, runClaude: writingClaude(repoFs) }),
    );

    expect(d.kind).toBe("error");
    if (d.kind !== "error") throw new Error(d.kind);
    expect(d.message).toContain("Push fehlgeschlagen");
    expect(d.message).toContain("NICHT auf dem Server");
    expect(d.message).not.toContain("auf Freigabe");
  });

  it("bricht der Lauf ab und der Push scheitert, heißt es ebenfalls NICHT auf dem Server", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/landhus.md`]: brDoc(5) });
    const limited = writingClaude(repoFs, (_p, call) =>
      call === 3
        ? { ok: false, summary: "Claude AI usage limit reached|1900000000", report: "" }
        : "draft",
    );
    const d = await executeStep(
      repo,
      brTask,
      [],
      baseDeps({ ...deps, pushStages: failingPush, runClaude: limited }),
    );

    if (d.kind === "skip") throw new Error("skip");
    expect(d.message).toContain("NICHT auf dem Server");
    expect(d.message).not.toContain("auf Freigabe");
  });
});

// req-070: ein Business Requirement je Datei. Der Ordner ist der Fortschritt.
describe("Business Requirements als eigene Dateien (req-070)", () => {
  const brFile = (i: number, prefix = "EVT") => {
    const key = `${prefix}-${String(i).padStart(2, "0")}`;
    return {
      name: `${key}-funktion-${i}.md`,
      content: `---\nid: "${key}"\ntitel: "${key} Funktion ${i}"\n---\n\n## ${key} Funktion ${i}\n\nDie App kann ${i}.\n`,
    };
  };
  const inFolder = (folder: string, ids: number[], prefix = "EVT") =>
    Object.fromEntries(
      ids.map((i) => {
        const f = brFile(i, prefix);
        return [`${folder}/${f.name}`, f.content];
      }),
    );
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const names = (repoFs: ReturnType<typeof memoryRepo>["repoFs"], folder: string) =>
    repoFs.files(folder).map((rel) => rel.split("/").pop());

  it("AC1: acht Dateien in ready/ → je Datei ein Entwurf in draft/, alle Dateien danach in done/", async () => {
    const { repoFs, deps } = memoryRepo(inFolder(BR_FOLDERS.ready, range(1, 8)));
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(d.kind).toBe("success");
    expect(runClaude).toHaveBeenCalledTimes(8);
    expect(draftOrigins(repoFs)).toEqual(range(1, 8).map((i) => `EVT-0${i}`));
    expect(repoFs.files(BR_FOLDERS.ready)).toEqual([]);
    expect(repoFs.files(BR_FOLDERS.inProgress)).toEqual([]);
    expect(names(repoFs, BR_FOLDERS.done)).toEqual(range(1, 8).map((i) => brFile(i).name));
    // Der Entwurf nennt die Datei dort, wo sie jetzt liegt.
    const md = repoFs.tree.get(repoFs.files(DRAFT)[0])!;
    expect(frontmatterValue(md, BR_DOC_FIELD)).toBe(brFile(1).name);
    expect(md).toContain(`\`${BR_FOLDERS.done}/${brFile(1).name}\``);
    // Der Prompt trägt den Text der Datei.
    const prompt = (runClaude.mock.calls[0] as unknown as [string, string])[1];
    expect(prompt).toContain("## EVT-01 Funktion 1\n\nDie App kann 1.");
    if (d.kind !== "success") return;
    expect(d.message).toContain("8 Entwürfe aus 8 Business Requirements");
    expect(d.message).toContain("noch offen: 0 von 8");
  });

  it("req-072 AC12: der alte Weg bleibt — ready/ wird zum Entwurf, planning/ (der Eingang des Planers) bleibt unberührt", async () => {
    const { repoFs, deps } = memoryRepo({
      ...inFolder(BR_FOLDERS.ready, [1]),
      ...inFolder(BR_FOLDERS.planning, [2]),
    });
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(draftOrigins(repoFs)).toEqual(["EVT-01"]);
    expect(names(repoFs, BR_FOLDERS.done)).toEqual([brFile(1).name]);
    expect(names(repoFs, BR_FOLDERS.planning)).toEqual([brFile(2).name]);
  });

  it("AC1 + Tempo: auch aus Dateien höchstens zehn je Lauf", async () => {
    const { repoFs, deps } = memoryRepo(inFolder(BR_FOLDERS.ready, range(1, 14)));
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    expect(runClaude).toHaveBeenCalledTimes(10);
    expect(repoFs.files(BR_FOLDERS.done)).toHaveLength(10);
    expect(repoFs.files(BR_FOLDERS.ready)).toHaveLength(4);
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("noch offen: 4 von 14");
  });

  it("AC2: eine Datei in draft/ bleibt unberührt und ergibt keinen Entwurf", async () => {
    const initial = { ...inFolder(BR_FOLDERS.draft, [1]), ...inFolder(BR_FOLDERS.ready, [2]) };
    const { repoFs, deps } = memoryRepo(initial);
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(draftOrigins(repoFs)).toEqual(["EVT-02"]);
    const rel = `${BR_FOLDERS.draft}/${brFile(1).name}`;
    expect(repoFs.tree.get(rel)).toBe(brFile(1).content);

    // nur draft/ → nichts zu tun
    const only = memoryRepo(inFolder(BR_FOLDERS.draft, [1]));
    const idle = writingClaude(only.repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...only.deps, runClaude: idle }));
    expect(d.kind).toBe("skip");
    expect(idle).not.toHaveBeenCalled();
  });

  it("AC3: scheitert die Verarbeitung, liegt die Datei in failed/ und der Verlauf nennt den Grund", async () => {
    const { repoFs, deps } = memoryRepo(inFolder(BR_FOLDERS.ready, [1, 2]));
    const runClaude = writingClaude(repoFs, (prompt) =>
      keyOf(prompt) === "EVT-01"
        ? { ok: true, summary: "Das BR ist zu unklar für einen Entwurf", report: "" }
        : "draft",
    );
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(names(repoFs, BR_FOLDERS.failed)).toEqual([brFile(1).name]);
    expect(names(repoFs, BR_FOLDERS.done)).toEqual([brFile(2).name]);
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain(
      "kein Entwurf für EVT-01: Das BR ist zu unklar für einen Entwurf — liegt jetzt in failed/",
    );
    expect(d.message).toContain("noch offen: 0 von 2");
  });

  it("AC3: auch ein Entwurf ohne Abnahmekriterien oder ein echter Fehler führt nach failed/", async () => {
    const noCriteria = memoryRepo(inFolder(BR_FOLDERS.ready, [1]));
    const writesBad = vi.fn(async (): Promise<ClaudeOutcome> => {
      noCriteria.repoFs.write(`${DRAFT}/req-1-x.md`, "---\nid: req-1\n---\n\n# Goal\n");
      return { ok: true, summary: "ok", report: "" };
    });
    const a = await executeStep(repo, brTask, [], baseDeps({ ...noCriteria.deps, runClaude: writesBad }));
    expect(names(noCriteria.repoFs, BR_FOLDERS.failed)).toEqual([brFile(1).name]);
    expect(noCriteria.repoFs.files(DRAFT)).toEqual([]);
    if (a.kind !== "success") throw new Error(a.kind);
    expect(a.message).toContain("Entwurf ohne Abnahmekriterien verworfen — liegt jetzt in failed/");

    const broken = memoryRepo(inFolder(BR_FOLDERS.ready, [1, 2]));
    const crashing = writingClaude(broken.repoFs, () => ({
      ok: false,
      summary: "Claude-Lauf: Zeitlimit überschritten",
      report: "",
    }));
    const b = await executeStep(repo, brTask, [], baseDeps({ ...broken.deps, runClaude: crashing }));
    expect(b.kind).toBe("error");
    expect(names(broken.repoFs, BR_FOLDERS.failed)).toEqual([brFile(1).name]);
    expect(names(broken.repoFs, BR_FOLDERS.ready)).toEqual([brFile(2).name]);
    expect(broken.repoFs.files(BR_FOLDERS.inProgress)).toEqual([]);
    if (b.kind !== "error") return;
    expect(b.message).toContain("kein Entwurf für EVT-01: Claude-Lauf: Claude-Lauf: Zeitlimit überschritten — liegt jetzt in failed/");
    expect(broken.repoFs.pushedCommits).toBeGreaterThan(0);
  });

  it("AC4: bricht ein Lauf mitten ab, liegt die Datei in in-progress/ — der nächste Lauf verarbeitet sie, ohne etwas doppelt zu machen", async () => {
    const { repoFs, deps } = memoryRepo(inFolder(BR_FOLDERS.ready, range(1, 5)));
    const limited = writingClaude(repoFs, (_p, call) =>
      call === 3 ? { ok: false, summary: "Claude AI usage limit reached|1900000000", report: "" } : "draft",
    );
    const first = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude: limited }));
    expect(first.kind).toBe("rate-limited");
    expect(names(repoFs, BR_FOLDERS.done)).toEqual([brFile(1).name, brFile(2).name]);
    expect(names(repoFs, BR_FOLDERS.inProgress)).toEqual([brFile(3).name]);
    expect(names(repoFs, BR_FOLDERS.ready)).toEqual([brFile(4).name, brFile(5).name]);

    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    const keys = runClaude.mock.calls.map((c) => keyOf((c as unknown as [string, string])[1]));
    expect(keys).toEqual(["EVT-03", "EVT-04", "EVT-05"]);
    expect(draftOrigins(repoFs)).toEqual(["EVT-01", "EVT-02", "EVT-03", "EVT-04", "EVT-05"]);
    expect(names(repoFs, BR_FOLDERS.done)).toHaveLength(5);
    expect(repoFs.files(BR_FOLDERS.inProgress)).toEqual([]);
  });

  it("AC4: liegt zu einer Datei in in-progress/ schon ihr Entwurf, geht sie ohne neuen Claude-Lauf nach done/", async () => {
    const f = brFile(1);
    const draft = `---\nid: req-200\n${BR_DOC_FIELD}: "${f.name}"\n${BR_KEY_FIELD}: "EVT-01"\n---\n\n# Acceptance Criteria\n\n- [ ] x\n`;
    const { repoFs, deps } = memoryRepo({
      ...inFolder(BR_FOLDERS.inProgress, [1]),
      [`${DRAFT}/req-200-x.md`]: draft,
    });
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    expect(runClaude).not.toHaveBeenCalled();
    expect(names(repoFs, BR_FOLDERS.done)).toEqual([f.name]);
    expect(repoFs.files(DRAFT)).toHaveLength(1);
    expect(d.kind).toBe("success");
  });

  it("AC5: ein nachträglich gelöschter Entwurf öffnet sein Business Requirement NICHT wieder", async () => {
    const { repoFs, deps } = memoryRepo(inFolder(BR_FOLDERS.ready, [1, 2]));
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude: writingClaude(repoFs) }));
    for (const rel of repoFs.files(DRAFT)) repoFs.tree.delete(rel);

    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    expect(d.kind).toBe("skip");
    expect(runClaude).not.toHaveBeenCalled();
    expect(names(repoFs, BR_FOLDERS.done)).toEqual([brFile(1).name, brFile(2).name]);
  });

  it("AC6: ein Sammeldokument direkt im Ordner wird weiter wie bisher verarbeitet — auch neben Dateien", async () => {
    const { repoFs, deps } = memoryRepo({
      [`${BR_DIR}/landhus.md`]: brDoc(2),
      ...inFolder(BR_FOLDERS.ready, [1]),
    });
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));

    const keys = runClaude.mock.calls.map((c) => keyOf((c as unknown as [string, string])[1]));
    expect(keys).toEqual(["EVT-01", "BR-001", "BR-002"]);
    expect(repoFs.tree.get(`${BR_DIR}/landhus.md`)).toBe(brDoc(2));
    const docs = repoFs.files(DRAFT).map((rel) => frontmatterValue(repoFs.tree.get(rel)!, BR_DOC_FIELD));
    expect(docs).toEqual([brFile(1).name, "landhus.md", "landhus.md"]);
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("noch offen: 0 von 3");
  });
});

describe("Schicht je Business Requirement (req-071)", () => {
  /** Eine BR-Datei mit (oder ohne) Schicht. */
  const layered = (key: string, schicht: string | null) => {
    const name = `${key}-anforderung.md`;
    const head = [`id: "${key}"`, `titel: "${key} Anforderung"`];
    if (schicht !== null) head.push(`schicht: ${schicht}`);
    head.push("baut_auf: []");
    return [
      `${BR_FOLDERS.ready}/${name}`,
      `---\n${head.join("\n")}\n---\n\n## ${key} Anforderung\n\nDie App kann ${key}.\n`,
    ] as const;
  };
  const processedKeys = (runClaude: ReturnType<typeof writingClaude>) =>
    runClaude.mock.calls.map((c) => keyOf((c as unknown as [string, string])[1]));

  it("AC1: fundament vor funktion — unabhängig vom Dateinamen", async () => {
    const { repoFs, deps } = memoryRepo(
      Object.fromEntries([layered("AAA-01", "funktion"), layered("ZZZ-01", "fundament")]),
    );
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    expect(processedKeys(runClaude)).toEqual(["ZZZ-01", "AAA-01"]);
  });

  it("AC1: alle vier Schichten in ihrer Reihenfolge — auch über die Grenze von zehn je Lauf", async () => {
    const files = [
      layered("A-01", "funktion"),
      layered("B-01", "grundobjekt"),
      layered("C-01", "stammdaten"),
      layered("D-01", "fundament"),
    ];
    const { repoFs, deps } = memoryRepo(Object.fromEntries(files));
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    expect(processedKeys(runClaude)).toEqual(["D-01", "C-01", "B-01", "A-01"]);

    // 12 × funktion, dann 1 × fundament am Ende des Alphabets: der erste Lauf nimmt es zuerst
    const many = memoryRepo(
      Object.fromEntries([
        ...range12().map((i) => layered(`F-${String(i).padStart(2, "0")}`, "funktion")),
        layered("Z-99", "fundament"),
      ]),
    );
    const first = writingClaude(many.repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...many.deps, runClaude: first }));
    expect(processedKeys(first)[0]).toBe("Z-99");
    expect(processedKeys(first)).toHaveLength(10);
  });

  it("AC2: dieselbe Schicht → nach Dateiname wie bisher", async () => {
    const { repoFs, deps } = memoryRepo(
      Object.fromEntries([
        layered("KAR-03", "grundobjekt"),
        layered("KAR-01", "grundobjekt"),
        layered("EVT-02", "grundobjekt"),
      ]),
    );
    const runClaude = writingClaude(repoFs);
    await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    expect(processedKeys(runClaude)).toEqual(["EVT-02", "KAR-01", "KAR-03"]);
  });

  it("AC3: ohne Schicht → trotzdem verarbeitet, zuletzt, und der Verlauf nennt die Datei", async () => {
    const { repoFs, deps } = memoryRepo(
      Object.fromEntries([layered("AAA-01", null), layered("ZZZ-01", "funktion"), layered("MMM-01", "fundament")]),
    );
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    expect(processedKeys(runClaude)).toEqual(["MMM-01", "ZZZ-01", "AAA-01"]);
    expect(repoFs.files(BR_FOLDERS.done)).toHaveLength(3);
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).toContain("AAA-01-anforderung.md hat keine Schicht — zuletzt verarbeitet");
    expect(d.message).not.toContain("ZZZ-01-anforderung.md hat");
  });

  it("AC4: unbekannte Schicht → wie ohne Schicht, der Verlauf nennt den Wert, der Lauf bricht nicht ab", async () => {
    const { repoFs, deps } = memoryRepo(
      Object.fromEntries([layered("AAA-01", "irgendwas"), layered("BBB-01", null), layered("ZZZ-01", "funktion")]),
    );
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    expect(processedKeys(runClaude)).toEqual(["ZZZ-01", "AAA-01", "BBB-01"]);
    expect(d.kind).toBe("success");
    if (d.kind !== "success") return;
    expect(d.message).toContain('AAA-01-anforderung.md nennt die unbekannte Schicht "irgendwas"');
    expect(d.message).toContain("noch offen: 0 von 3");
  });

  it("ein Sammeldokument hat keine Schicht und läuft ohne Hinweis wie bisher", async () => {
    const { repoFs, deps } = memoryRepo({ [`${BR_DIR}/landhus.md`]: brDoc(2) });
    const runClaude = writingClaude(repoFs);
    const d = await executeStep(repo, brTask, [], baseDeps({ ...deps, runClaude }));
    expect(processedKeys(runClaude)).toEqual(["BR-001", "BR-002"]);
    if (d.kind !== "success") throw new Error(d.kind);
    expect(d.message).not.toContain("Schicht");
  });
});

function range12() {
  return Array.from({ length: 12 }, (_, i) => i + 1);
}
