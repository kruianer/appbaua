import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeStep, type ExecuteDeps } from "./execute-step";
import { defaultTaskTypes } from "./task-types";
import type { Repo } from "./repos";
import type { RunLogEntry } from "./run-log";
import {
  discardChanges,
  gitRevParse,
  listReady,
  readAtCommit,
  readRepoFile,
  repoPathExists,
  writeRepoFile,
} from "./workspace";
import { frontmatterValue } from "./frontmatter";
import { GUIDE_BUILT_FILE, NO_GUIDE_MESSAGE, parseBuiltNote, requirementProblems } from "./guide";

// req-077: der Task "Handbuch", durchgespielt gegen ein echtes git-Repo. Nur
// Claude und der Push sind gespielt: Claude schreibt, was ein Test ihm
// vorgibt, und "pushen" heißt hier committen.

const repo: Repo = { id: "r1", name: "ischenka", url: "github.com/x/ischenka", active: true, model: "sonnet", monitored: false };
const handbuch = { ...defaultTaskTypes().find((t) => t.id === "handbuch")!, active: true };
const now = new Date(2026, 11, 12, 10, 0, 0);

const READY = "delivery/requirements/ready";

const BESTELLEN = [
  "---",
  "title: Bestellen",
  "status: ready",
  "screens: [karte]",
  "---",
  "",
  "# Bestellen",
  "",
  "Gäste wählen am Handy einen Drink und bestellen ihn an der Hausbar.",
  "",
  "## So funktioniert es",
  "",
  "- Der Gast öffnet die Karte des Abends über den QR-Code am Tisch.",
  "- Ein Tipp auf einen Drink zeigt Zutaten und Foto, ein zweiter bestellt.",
  "- Der Gastgeber sieht die Bestellung sofort in seiner Liste.",
  "",
  "## Regeln",
  "",
  "- Bestellbar ist nur, wofür alle Zutaten vorrätig sind.",
  "",
  "## Beispiele",
  "",
  "- Anna bestellt einen Negroni. Er erscheint beim Gastgeber als „neu“.",
  "",
  "## Bewusst nicht",
  "",
  "- Keine Preise, keine Bezahlung.",
  "",
  "## Bildschirme",
  "",
  "- karte",
  "",
  "## Technisch",
  "",
  "- Bestellungen als eigene Tabelle",
  "",
].join("\n");

/** Ein Requirement, wie es Claude in der Form eines handgeschriebenen schreibt. */
function requirementMd(title: string, extra: { criteria?: string[]; constraints?: string[]; outOfScope?: string[]; noNegative?: boolean; drop?: string } = {}): string {
  const criteria = extra.criteria ?? [];
  const parts = [
    "---",
    "id: req-999",
    `title: ${title}`,
    "app: ischenka",
    "area: Bestellen",
    "priority: normal",
    "created: 2026-12-12",
    "---",
    "",
    "# Ziel (Warum)",
    "",
    `${title}.`,
    "",
    "# Funktion (Was)",
    "",
    `${title}.`,
    "",
    "# Abnahmekriterien",
    "",
    `- [ ] Gegeben ein Gast, wenn er ${title.toLowerCase()}, dann klappt es.`,
    ...(extra.noNegative ? [] : ["- [ ] Gegeben kein Gast, wenn niemand bestellt, dann passiert NICHT, dass eine Bestellung entsteht."]),
    ...criteria.map((c) => `- [ ] ${c}`),
    "",
    "# Constraints",
    "",
    ...(extra.constraints ?? []).map((c) => `- ${c}`),
    "",
    "# Out of Scope",
    "",
    ...(extra.outOfScope ?? ["- nichts weiter"]).map((c) => (c.startsWith("-") ? c : `- ${c}`)),
    "",
  ];
  let md = parts.join("\n");
  if (extra.drop) {
    md = md.replace(new RegExp(`# ${extra.drop.replace(/[()]/g, "\\$&")}\\n`), "");
  }
  return md;
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function git(dir: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8" });
}

/** Ein Repo mit diesen Dateien, als ein Commit. */
function makeRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "guide-step-"));
  dirs.push(dir);
  git(dir, "init", "-q", "-b", "dev");
  git(dir, "config", "user.email", "t@t");
  git(dir, "config", "user.name", "t");
  git(dir, "config", "commit.gpgsign", "false");
  writeFiles(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  return dir;
}

function writeFiles(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
}

/** Der Betreiber ändert etwas und committet. */
function operatorCommits(dir: string, files: Record<string, string>) {
  writeFiles(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "betreiber");
}

function readyFiles(dir: string): string[] {
  const p = path.join(dir, READY);
  return existsSync(p) ? readdirSync(p).filter((f) => f.endsWith(".md")).sort() : [];
}

function read(dir: string, rel: string): string {
  return readFileSync(path.join(dir, rel), "utf8");
}

type Write = (dir: string, prompt: string) => void;

/** Claude, gespielt: schreibt diese Requirements nach ready/. */
function writes(reqs: Record<string, string>): Write {
  return (dir) => writeFiles(dir, Object.fromEntries(Object.entries(reqs).map(([n, c]) => [`${READY}/${n}`, c])));
}

function stepDeps(dir: string, claudeWrites: Write | null, answer = "fertig") {
  const prompts: string[] = [];
  const runClaude = vi.fn(async (cwd: string, prompt: string) => {
    prompts.push(prompt);
    claudeWrites?.(cwd, prompt);
    return { ok: true, summary: answer, report: answer };
  });
  const deps: Partial<ExecuteDeps> = {
    token: "tok",
    now: () => now,
    prepareRepo: vi.fn(async () => ({ dir, branch: "dev" })),
    getRunTimeoutMs: vi.fn(async () => 60_000),
    runClaude: runClaude as unknown as ExecuteDeps["runClaude"],
    listReady,
    readRepoFile,
    writeRepoFile,
    repoPathExists,
    discardChanges,
    gitRevParse,
    readAtCommit,
    commitAndPush: vi.fn(async (cwd: string, message: string) => {
      git(cwd, "add", "-A");
      if (!git(cwd, "status", "--porcelain").trim()) return { pushed: false, detail: "keine Aenderungen" };
      git(cwd, "commit", "-q", "-m", message);
      return { pushed: true, detail: "auf dev gepusht" };
    }),
    setCurrentMd: vi.fn(async () => {}),
    setCurrentOutput: vi.fn(async () => {}),
    setCurrentModel: vi.fn(async () => {}),
  };
  return { deps, prompts, runClaude };
}

async function runOnce(dir: string, claudeWrites: Write | null, log: RunLogEntry[] = [], answer?: string) {
  const s = stepDeps(dir, claudeWrites, answer);
  const decision = await executeStep(repo, handbuch, log, s.deps);
  return { decision, ...s };
}

const THREE = {
  "req-001-karte-oeffnen.md": requirementMd("Karte öffnen"),
  "req-002-drink-bestellen.md": requirementMd("Drink bestellen"),
  "req-003-bestellung-sehen.md": requirementMd("Bestellung sehen"),
};

function bestellenRepo(extra: Record<string, string> = {}) {
  return makeRepo({
    "guide/README.md": "# guide",
    "guide/map.md": "# Landkarte",
    "guide/_vorlage/page.md": BESTELLEN,
    "guide/bestellen/page.md": BESTELLEN,
    "delivery/requirements/done/req-040-frueher.md": "# alt",
    "delivery/requirements/draft/req-012-entwurf.md": "# entwurf",
    ...extra,
  });
}

describe("Handbuch-Lauf: eine freigegebene Seite wird zu Requirements", () => {
  it("AC1: drei Punkte, nie gebaut → drei neue .md in ready/", async () => {
    const dir = bestellenRepo();
    const { decision } = await runOnce(dir, writes(THREE));
    expect(decision.kind).toBe("success");
    expect(readyFiles(dir)).toHaveLength(3);
  });

  it("AC2: jede trägt guide: bestellen im Frontmatter", async () => {
    const dir = bestellenRepo();
    await runOnce(dir, writes(THREE));
    for (const f of readyFiles(dir)) {
      expect(frontmatterValue(read(dir, `${READY}/${f}`), "guide")).toBe("bestellen");
    }
  });

  it("AC3: höchste Nummer req-040 → req-041, req-042, req-043 — egal, wie Claude sie nennt", async () => {
    const dir = bestellenRepo();
    const { decision, prompts } = await runOnce(dir, writes(THREE));
    expect(readyFiles(dir)).toEqual([
      "req-041-karte-oeffnen.md",
      "req-042-drink-bestellen.md",
      "req-043-bestellung-sehen.md",
    ]);
    expect(frontmatterValue(read(dir, `${READY}/req-042-drink-bestellen.md`), "id")).toBe("req-042");
    expect(prompts[0]).toContain("req-041");
    expect(decision.kind === "success" && decision.message).toContain("req-041-karte-oeffnen.md");
  });

  it("AC4: jede hat die Abschnitte eines handgeschriebenen und ein Kriterium \"dann passiert NICHT\"", async () => {
    const dir = bestellenRepo();
    const { prompts } = await runOnce(dir, writes(THREE));
    for (const f of readyFiles(dir)) {
      expect(requirementProblems(read(dir, `${READY}/${f}`))).toEqual([]);
    }
    expect(prompts[0]).toContain("dann passiert NICHT");
    expect(prompts[0]).toContain("# Out of Scope");
  });

  it("AC4: fehlt einem das Negativ-Kriterium, geht KEINES nach ready/ — und die Seite wartet nicht bei jedem Durchgang erneut", async () => {
    const dir = bestellenRepo();
    const broken = { ...THREE, "req-003-bestellung-sehen.md": requirementMd("Bestellung sehen", { noNegative: true }) };
    const { decision } = await runOnce(dir, writes(broken));
    expect(decision.kind).toBe("error");
    expect(decision.kind === "error" && decision.message).toContain("dann passiert NICHT");
    expect(readyFiles(dir)).toEqual([]);
    expect(git(dir, "status", "--porcelain")).toBe("");

    const again = await runOnce(dir, writes(THREE));
    expect(again.runClaude).not.toHaveBeenCalled();
    expect(again.decision.kind === "success" && again.decision.message).toContain("angehalten");
  });

  it("AC4: fehlt ein Abschnitt, geht keines nach ready/", async () => {
    const dir = bestellenRepo();
    const broken = { ...THREE, "req-002-drink-bestellen.md": requirementMd("Drink bestellen", { drop: "Funktion (Was)" }) };
    const { decision } = await runOnce(dir, writes(broken));
    expect(decision.kind === "error" && decision.message).toContain('Abschnitt "Funktion (Was)" fehlt');
    expect(readyFiles(dir)).toEqual([]);
  });

  it("AC19: die Seite ist danach unverändert — status bleibt ready, auch wenn Claude hineinschreibt", async () => {
    const dir = bestellenRepo();
    await runOnce(dir, (cwd, prompt) => {
      writes(THREE)(cwd, prompt);
      writeFileSync(path.join(cwd, "guide/bestellen/page.md"), BESTELLEN.replace("status: ready", "status: built"));
    });
    expect(read(dir, "guide/bestellen/page.md")).toBe(BESTELLEN);
    expect(git(dir, "status", "--porcelain")).toBe("");
    expect(git(dir, "log", "-1", "--name-only", "--format=")).not.toContain("guide/");
  });

  it("merkt sich den gebauten Stand außerhalb von guide/", async () => {
    const dir = bestellenRepo();
    const head = git(dir, "rev-parse", "HEAD").trim();
    await runOnce(dir, writes(THREE));
    const note = parseBuiltNote(read(dir, GUIDE_BUILT_FILE));
    expect(note.bestellen.built).toBe(head);
  });

  it("AC13: eine Seite auf draft ergibt KEIN Requirement", async () => {
    const dir = makeRepo({
      "guide/lager/page.md": BESTELLEN.replace("status: ready", "status: draft"),
    });
    const { decision, runClaude } = await runOnce(dir, writes(THREE));
    expect(runClaude).not.toHaveBeenCalled();
    expect(readyFiles(dir)).toEqual([]);
    expect(decision.kind === "success" && decision.message).toContain("lager");
  });

  it("AC18: ohne guide/ entsteht nichts, und der Lauf ist nicht fehlgeschlagen", async () => {
    const dir = makeRepo({ "README.md": "# app" });
    const { decision, runClaude } = await runOnce(dir, writes(THREE));
    expect(runClaude).not.toHaveBeenCalled();
    expect(readyFiles(dir)).toEqual([]);
    expect(decision).toMatchObject({ kind: "success", message: NO_GUIDE_MESSAGE });
  });

  it("AC18: dieselbe Zeile steht nur einmal am Tag im Verlauf", async () => {
    const dir = makeRepo({ "README.md": "# app" });
    const log: RunLogEntry[] = [
      { id: 1, repo: "ischenka", taskType: "Handbuch", status: "success", message: NO_GUIDE_MESSAGE, startedAt: now.toISOString(), endedAt: now.toISOString() },
    ];
    const { decision } = await runOnce(dir, null, log);
    expect(decision.kind).toBe("skip");
  });
});
