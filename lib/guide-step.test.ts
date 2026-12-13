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
  resetSoft,
  writeRepoFile,
} from "./workspace";
import { frontmatterValue } from "./frontmatter";
import {
  CONSTRAINTS_HEADING,
  GUIDE_BUILT_FILE,
  GUIDE_WORKER_VERSION,
  NO_GUIDE_MESSAGE,
  OUT_OF_SCOPE_HEADING,
  criteriaTexts,
  parseBuiltNote,
  requirementProblems,
  sectionBody,
  serializeBuiltNote,
  withBuilt,
} from "./guide";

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

/**
 * Eine Datei der Arbeitskopie, Zeilenenden auf LF vereinheitlicht. Git checkt
 * unter Windows mit CRLF aus (`core.autocrlf`), die Vorlagen hier stehen mit
 * LF im Test — ohne das Vereinheitlichen scheitert jeder Vergleich auf einem
 * Windows-Rechner, obwohl inhaltlich nichts abweicht.
 */
function read(dir: string, rel: string): string {
  return readFileSync(path.join(dir, rel), "utf8").replace(/\r\n/g, "\n");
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
    resetSoft,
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

const LAGER = [
  "---",
  "title: Lager",
  "status: ready",
  "---",
  "",
  "# Lager",
  "",
  "Was da ist, was knapp wird, was fehlt.",
  "",
  "## So funktioniert es",
  "",
  "- Beim Mixen eines Drinks bucht die App die Zutaten von den Flaschen ab.",
  "- Mit einem Regler korrigiert man die Restmenge einer Flasche von Hand.",
  "",
  "## Regeln",
  "",
  "- Keine Restmenge wird kleiner als 0.",
  "- Abgebucht wird aus der Flasche mit der kleinsten Restmenge, bei Gleichstand aus der mit dem frühesten Ablaufdatum.",
  "",
  "## Beispiele",
  "",
  "- Gin hat 700 ml, ein Negroni braucht 3 cl Gin: danach hat der Gin 670 ml.",
  "- Campari hat 20 ml, ein Negroni braucht 3 cl: danach hat der Campari 0 ml, nicht -10 ml.",
  "- Ein Spritzer Angostura bucht nichts ab.",
  "- Zwei Flaschen Gin mit 200 ml und 500 ml: abgebucht wird aus der mit 200 ml.",
  "- Der Regler steht auf 350 ml: die Flasche hat danach 350 ml.",
  "",
  "## Bewusst nicht",
  "",
  "- Kein Scannen von Barcodes",
  "",
].join("\n");

const RULE = "Keine Restmenge wird kleiner als 0.";

function lagerRepo() {
  return makeRepo({
    "guide/lager/page.md": LAGER,
    "delivery/requirements/done/req-040-frueher.md": "# alt",
  });
}

/** Die Requirements der Lager-Seite, wie sie nach dem Lauf in ready/ liegen. */
function lagerReqs(dir: string): string[] {
  return readyFiles(dir).map((f) => read(dir, `${READY}/${f}`));
}

describe("Handbuch-Lauf: was von der Seite wohin gehört", () => {
  it("AC5: eine Regel für beide Punkte steht in BEIDEN Requirements — Claude schreibt sie in beide", async () => {
    const dir = lagerRepo();
    const { prompts } = await runOnce(dir, writes({
      "req-041-mixen.md": requirementMd("Zutaten beim Mixen abbuchen", { criteria: [`Gegeben Restmenge 0, wenn gemixt wird, dann passiert NICHT, dass sie kleiner wird — „${RULE}“`] }),
      "req-042-regler.md": requirementMd("Restmenge per Regler korrigieren", { criteria: [`Gegeben der Regler, wenn ich unter 0 ziehe, dann passiert NICHT, dass die Restmenge negativ wird — „${RULE}“`] }),
    }));
    const reqs = lagerReqs(dir);
    expect(reqs).toHaveLength(2);
    for (const r of reqs) expect(r).toContain("Keine Restmenge wird kleiner als 0");
    expect(prompts[0]).toMatch(/in JEDEM dieser Requirements/);
  });

  it("AC5: lässt Claude die Regel ganz weg, setzt der Worker sie in BEIDE", async () => {
    const dir = lagerRepo();
    await runOnce(dir, writes({
      "req-041-mixen.md": requirementMd("Zutaten beim Mixen abbuchen"),
      "req-042-regler.md": requirementMd("Restmenge per Regler korrigieren"),
    }));
    for (const r of lagerReqs(dir)) expect(r).toContain("Keine Restmenge wird kleiner als 0");
  });

  it("AC6: jedes der fünf Beispiele ist mit seinen Werten Abnahmekriterium eines Requirements", async () => {
    const dir = lagerRepo();
    const { prompts } = await runOnce(dir, writes({
      "req-041-mixen.md": requirementMd("Zutaten beim Mixen abbuchen", {
        criteria: ["Gegeben Gin 700 ml, wenn ein Negroni mit 3 cl gemixt wird, dann hat der Gin 670 ml (Beispiel: „Gin hat 700 ml, ein Negroni braucht 3 cl Gin: danach hat der Gin 670 ml.“)"],
      }),
      "req-042-regler.md": requirementMd("Restmenge per Regler korrigieren"),
    }));
    const criteria = lagerReqs(dir).flatMap((r) => criteriaTexts(r)).join("\n");
    for (const value of ["670 ml", "0 ml, nicht -10 ml", "Spritzer Angostura bucht nichts ab", "200 ml und 500 ml", "Regler steht auf 350 ml"]) {
      expect(criteria).toContain(value);
    }
    // Was Claude schon als Kriterium geschrieben hat, steht nicht doppelt da.
    expect(criteria.split("Gin hat 700 ml, ein Negroni braucht 3 cl Gin").length - 1).toBe(1);
    expect(prompts[0]).toContain("## Beispiele");
  });

  it("AC7: „Kein Scannen von Barcodes“ steht im Out of Scope mindestens eines Requirements", async () => {
    const dir = lagerRepo();
    await runOnce(dir, writes({
      "req-041-mixen.md": requirementMd("Zutaten beim Mixen abbuchen"),
      "req-042-regler.md": requirementMd("Restmenge per Regler korrigieren"),
    }));
    const outOfScope = lagerReqs(dir).flatMap((r) => sectionBody(r, OUT_OF_SCOPE_HEADING) ?? []);
    expect(outOfScope.join("\n")).toContain("Kein Scannen von Barcodes");
  });
});

const REGELN = [
  "---",
  "title: Regeln",
  "status: ready",
  "---",
  "",
  "# Regeln",
  "",
  "## So funktioniert es",
  "",
  "- Ein Spieler zieht eine Karte.",
  "",
  "## Immer gilt",
  "",
  "Kein Spieler hat mehr als sieben Karten auf der Hand. Der Stapel wird nie negativ.",
  "",
].join("\n");

const STORNO = "Stornieren geht, solange die Bestellung nicht in Arbeit ist.";
const BESTELLEN_PLUS = BESTELLEN.replace(
  "- Bestellbar ist nur, wofür alle Zutaten vorrätig sind.",
  `- Bestellbar ist nur, wofür alle Zutaten vorrätig sind.\n- ${STORNO}`,
);

describe("Handbuch-Lauf: eine gebaute Seite", () => {
  it("AC11: ein ergänzter Satz unter Regeln ergibt genau EIN Requirement, und es beschreibt ihn", async () => {
    const dir = bestellenRepo();
    const builtAt = git(dir, "rev-parse", "HEAD").trim();
    await runOnce(dir, writes(THREE));
    operatorCommits(dir, { "guide/bestellen/page.md": BESTELLEN_PLUS });

    const { decision, prompts } = await runOnce(dir, writes({
      "req-044-stornieren.md": requirementMd("Bestellung stornieren", {
        criteria: [`Gegeben eine Bestellung in Arbeit, wenn der Gast storniert, dann passiert NICHT, dass sie storniert wird („${STORNO}“)`],
      }),
    }));
    expect(decision.kind).toBe("success");
    const files = readyFiles(dir);
    expect(files).toHaveLength(4);
    const added = files.filter((f) => f.startsWith("req-044"));
    expect(added).toHaveLength(1);
    expect(read(dir, `${READY}/${added[0]}`)).toContain(STORNO);
    // Der Auftrag kennt die alte Fassung und nennt genau diesen Satz als neu.
    expect(prompts[0]).toContain(`+ Regeln: ${STORNO}`);
    expect(prompts[0]).toContain("NUR für den Unterschied");
    expect(prompts[0]).not.toContain("GENAU EIN Requirement je Punkt");
    expect(prompts[0]).toContain(builtAt.slice(0, 7));
  });

  it("AC11: schreibt Claude für den einen Satz zwei, geht keines nach ready/", async () => {
    const dir = bestellenRepo();
    await runOnce(dir, writes(THREE));
    operatorCommits(dir, { "guide/bestellen/page.md": BESTELLEN_PLUS });
    const { decision } = await runOnce(dir, writes({
      "req-044-a.md": requirementMd("Stornieren"),
      "req-045-b.md": requirementMd("Noch etwas"),
    }));
    expect(decision.kind).toBe("error");
    expect(readyFiles(dir)).toHaveLength(3);
  });

  it("AC12: unverändert → KEIN Requirement, und der Verlauf sagt, dass die Seite dem gebauten Stand entspricht", async () => {
    const dir = bestellenRepo();
    await runOnce(dir, writes(THREE));
    // bug-057: gebaut ist die Seite erst, wenn sie ausgeliefert ist (page-step.ts).
    const delivered = withBuilt(parseBuiltNote(read(dir, GUIDE_BUILT_FILE)), "bestellen");
    writeFileSync(path.join(dir, GUIDE_BUILT_FILE), serializeBuiltNote(delivered));
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "Seite ausgeliefert");
    const { decision, runClaude } = await runOnce(dir, writes(THREE));
    expect(runClaude).not.toHaveBeenCalled();
    expect(readyFiles(dir)).toHaveLength(3);
    expect(decision.kind).toBe("success");
    expect(decision.kind === "success" && decision.message).toContain("bestellen entspricht dem gebauten Stand");
  });

  it("AC1: schreibt Claude für drei Punkte nur zwei, geht keines nach ready/", async () => {
    const dir = bestellenRepo();
    const { decision } = await runOnce(dir, writes({
      "req-001-a.md": requirementMd("Karte öffnen"),
      "req-002-b.md": requirementMd("Drink bestellen"),
    }));
    expect(decision.kind === "error" && decision.message).toContain("eines je Punkt");
    expect(readyFiles(dir)).toEqual([]);
  });
});

describe("Handbuch-Lauf: mehrere wartende Seiten", () => {
  function twoPages() {
    return makeRepo({
      "guide/bestellen/page.md": BESTELLEN,
      "guide/lager/page.md": LAGER,
      "delivery/requirements/done/req-040-frueher.md": "# alt",
    });
  }
  const LAGER_TWO = {
    "req-001-mixen.md": requirementMd("Zutaten beim Mixen abbuchen"),
    "req-002-regler.md": requirementMd("Restmenge per Regler korrigieren"),
  };

  it("AC15: ein Lauf bearbeitet genau EINE der beiden Seiten", async () => {
    const dir = twoPages();
    const { decision, runClaude, prompts } = await runOnce(dir, writes(THREE));
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(prompts[0]).toContain("guide/bestellen/page.md");
    expect(prompts[0]).not.toContain("guide/lager/page.md");
    expect(decision.kind === "success" && decision.md).toBe("guide/bestellen/page.md");
    const guides = readyFiles(dir).map((f) => frontmatterValue(read(dir, `${READY}/${f}`), "guide"));
    expect(new Set(guides)).toEqual(new Set(["bestellen"]));
    const note = parseBuiltNote(read(dir, GUIDE_BUILT_FILE));
    expect(Object.keys(note)).toEqual(["bestellen"]);
  });

  it("AC16: ein weiterer Lauf desselben Repos am selben Tag bearbeitet die zweite Seite", async () => {
    const dir = twoPages();
    const first = await runOnce(dir, writes(THREE));
    expect(first.decision.kind).toBe("success");
    // Der erste Lauf steht heute schon im Verlauf — das hält den zweiten nicht auf.
    const log: RunLogEntry[] = [
      {
        id: 1,
        repo: "ischenka",
        taskType: "Handbuch",
        status: "success",
        message: first.decision.kind === "success" ? first.decision.message : "",
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
        md: "guide/bestellen/page.md",
      },
    ];
    const second = await runOnce(dir, writes(LAGER_TWO), log);
    expect(second.decision.kind).toBe("success");
    expect(second.prompts[0]).toContain("guide/lager/page.md");
    expect(readyFiles(dir)).toEqual([
      "req-041-karte-oeffnen.md",
      "req-042-drink-bestellen.md",
      "req-043-bestellung-sehen.md",
      "req-044-mixen.md",
      "req-045-regler.md",
    ]);
    expect(frontmatterValue(read(dir, `${READY}/req-045-regler.md`), "guide")).toBe("lager");

    // Danach wartet keine mehr.
    const third = await runOnce(dir, writes(THREE), log);
    expect(third.runClaude).not.toHaveBeenCalled();
  });
});

describe("Handbuch-Lauf: Vision", () => {
  const VISION = "# Vision\n\n## Prinzipien\n\n- Kein Geld in der App — nichts wird bezahlt.\n";
  const AGAINST = "Die Seite verlangt Preise.\nVERWORFEN: Prinzip „Kein Geld in der App“ — die Seite will Preise je Drink";

  it("AC14: widerspricht die Seite einem Prinzip, entsteht KEIN Requirement, und der Verlauf nennt das Prinzip", async () => {
    const dir = bestellenRepo({ "delivery/vision.md": VISION });
    const { decision, prompts } = await runOnce(dir, null, [], AGAINST);
    expect(readyFiles(dir)).toEqual([]);
    expect(decision.kind).toBe("success");
    expect(decision.kind === "success" && decision.message).toContain("Kein Geld in der App");
    expect(decision.kind === "success" && decision.message).toContain("widerspricht der Vision");
    expect(prompts[0]).toContain("delivery/vision.md");
    expect(prompts[0]).toContain("VERWORFEN:");
  });

  it("AC14: auch was Claude trotzdem geschrieben hat, geht nicht nach ready/", async () => {
    const dir = bestellenRepo({ "delivery/vision.md": VISION });
    await runOnce(dir, writes(THREE), [], AGAINST);
    expect(readyFiles(dir)).toEqual([]);
    expect(git(dir, "status", "--porcelain")).toBe("");
  });

  it("AC14: der verworfene Stand wird nicht bei jedem Durchgang neu geprüft — erst wieder nach einer Änderung", async () => {
    const dir = bestellenRepo({ "delivery/vision.md": VISION });
    await runOnce(dir, null, [], AGAINST);
    const again = await runOnce(dir, writes(THREE));
    expect(again.runClaude).not.toHaveBeenCalled();
    operatorCommits(dir, { "guide/bestellen/page.md": BESTELLEN.replace("Keine Preise", "Ohne Preise") });
    const changed = await runOnce(dir, writes(THREE));
    expect(changed.runClaude).toHaveBeenCalledTimes(1);
    // Nie gebaut: wieder ein Erstbau, kein Unterschied zu einer alten Fassung.
    expect(changed.prompts[0]).toContain("GENAU EIN Requirement je Punkt");
    expect(readyFiles(dir)).toHaveLength(3);
  });

  it("ist schon alles gebaut, entsteht keines und die Seite gilt als gebaut", async () => {
    const dir = bestellenRepo();
    const first = await runOnce(dir, null, [], "SCHON GEBAUT: app/bestellen/ kann das alles");
    expect(first.decision.kind === "success" && first.decision.message).toContain("schon gebaut");
    const again = await runOnce(dir, writes(THREE));
    expect(again.runClaude).not.toHaveBeenCalled();
    expect(again.decision.kind === "success" && again.decision.message).toContain("entspricht dem gebauten Stand");
  });

  it("ohne Requirement und ohne Grund ist der Lauf fehlgeschlagen", async () => {
    const dir = bestellenRepo();
    const { decision } = await runOnce(dir, null, [], "fertig");
    expect(decision.kind).toBe("error");
  });
});

describe("Handbuch-Lauf: Technisch, Attrappen, Immer gilt", () => {
  it("AC8: „Bestellungen als eigene Tabelle“ steht in den Constraints JEDES der drei Requirements", async () => {
    const dir = bestellenRepo();
    const { prompts } = await runOnce(dir, writes(THREE));
    const reqs = readyFiles(dir).map((f) => read(dir, `${READY}/${f}`));
    expect(reqs).toHaveLength(3);
    for (const r of reqs) {
      expect((sectionBody(r, CONSTRAINTS_HEADING) ?? []).join("\n")).toContain("Bestellungen als eigene Tabelle");
    }
    expect(prompts[0]).toContain("JEDES");
  });

  it("AC9: mindestens ein Requirement nennt guide/bestellen/screens/karte.html und sagt, dass ihr eng zu folgen ist", async () => {
    const dir = bestellenRepo({ "guide/bestellen/screens/karte.html": "<html>Karte</html>" });
    const { prompts } = await runOnce(dir, writes(THREE));
    const lines = readyFiles(dir)
      .flatMap((f) => read(dir, `${READY}/${f}`).split("\n"))
      .filter((l) => l.includes("guide/bestellen/screens/karte.html"));
    expect(lines.some((l) => /eng zu folgen/.test(l))).toBe(true);
    expect(prompts[0]).toContain("guide/bestellen/screens/karte.html");
  });

  it("AC10: jeder der beiden Sätze unter „Immer gilt“ ist ein Kriterium „dann passiert NICHT“", async () => {
    const dir = makeRepo({ "guide/regeln/page.md": REGELN });
    const { prompts } = await runOnce(dir, writes({ "req-001-ziehen.md": requirementMd("Karte ziehen") }));
    const negatives = readyFiles(dir)
      .flatMap((f) => criteriaTexts(read(dir, `${READY}/${f}`)))
      .filter((c) => c.includes("passiert NICHT"));
    expect(negatives.some((c) => c.includes("Kein Spieler hat mehr als sieben Karten auf der Hand."))).toBe(true);
    expect(negatives.some((c) => c.includes("Der Stapel wird nie negativ."))).toBe(true);
    expect(prompts[0]).toContain("## Immer gilt");
  });
});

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

  it("bug-055: fehlt einem das Negativ-Kriterium, leitet der Worker es aus der Seite ab — alle gehen nach ready/", async () => {
    const dir = bestellenRepo();
    const broken = { ...THREE, "req-003-bestellung-sehen.md": requirementMd("Bestellung sehen", { noNegative: true }) };
    const { decision } = await runOnce(dir, writes(broken));
    expect(decision.kind).toBe("success");
    expect(readyFiles(dir)).toHaveLength(3);
    const sehen = read(dir, `${READY}/req-043-bestellung-sehen.md`);
    expect(requirementProblems(sehen)).toEqual([]);
    const negatives = criteriaTexts(sehen).filter((c) => c.includes("passiert NICHT"));
    expect(negatives.some((c) => c.includes("Keine Preise, keine Bezahlung."))).toBe(true);
  });

  it("bug-055: gibt die Seite nichts her, bleibt die Pflicht — KEINES geht nach ready/, und die Seite wartet nicht bei jedem Durchgang erneut", async () => {
    const bare = BESTELLEN.replace(/## Regeln[\s\S]*?## Beispiele/, "## Beispiele").replace(
      /## Bewusst nicht[\s\S]*?## Bildschirme/,
      "## Bildschirme",
    );
    const dir = bestellenRepo({ "guide/bestellen/page.md": bare });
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

  it("bug-055: ein Vermerk aus einer älteren Fassung des Workers hält nicht — die unveränderte Seite ist wieder dran", async () => {
    const dir = bestellenRepo();
    const head = git(dir, "rev-parse", "HEAD").trim();
    operatorCommits(dir, {
      [GUIDE_BUILT_FILE]: JSON.stringify({
        bestellen: { stopped: { commit: head, reason: 'Form stimmt nicht: kein Abnahmekriterium der Form "dann passiert NICHT"' } },
      }),
    });
    const { decision, runClaude } = await runOnce(dir, writes(THREE));
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(decision.kind).toBe("success");
    expect(readyFiles(dir)).toHaveLength(3);
    expect(read(dir, "guide/bestellen/page.md")).toBe(BESTELLEN);
  });

  it("bug-055: ein Vermerk der jetzigen Fassung hält weiter, und er trägt die Fassung", async () => {
    const bare = BESTELLEN.replace(/## Regeln[\s\S]*?## Beispiele/, "## Beispiele").replace(
      /## Bewusst nicht[\s\S]*?## Bildschirme/,
      "## Bildschirme",
    );
    const dir = bestellenRepo({ "guide/bestellen/page.md": bare });
    const broken = { ...THREE, "req-001-karte-oeffnen.md": requirementMd("Karte öffnen", { noNegative: true }) };
    await runOnce(dir, writes(broken));
    const note = parseBuiltNote(read(dir, GUIDE_BUILT_FILE));
    expect(note.bestellen?.stopped?.worker).toBe(GUIDE_WORKER_VERSION);
    const again = await runOnce(dir, writes(THREE));
    expect(again.runClaude).not.toHaveBeenCalled();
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

  it("AC19: auch wenn Claude selbst committet, geht seine Änderung an guide/ nicht hinaus", async () => {
    const dir = bestellenRepo();
    const start = git(dir, "rev-parse", "HEAD").trim();
    await runOnce(dir, (cwd, prompt) => {
      writes(THREE)(cwd, prompt);
      writeFileSync(path.join(cwd, "guide/bestellen/page.md"), BESTELLEN.replace("status: ready", "status: built"));
      git(cwd, "add", "-A");
      git(cwd, "commit", "-q", "-m", "claude committet selbst");
    });
    expect(read(dir, "guide/bestellen/page.md")).toBe(BESTELLEN);
    expect(git(dir, "diff", "--name-only", start, "HEAD")).not.toContain("guide/");
    expect(git(dir, "log", "--format=%s", `${start}..HEAD`)).not.toContain("claude committet selbst");
    expect(readyFiles(dir)).toHaveLength(3);
  });

  it("merkt sich den übergebenen Stand außerhalb von guide/", async () => {
    const dir = bestellenRepo();
    const head = git(dir, "rev-parse", "HEAD").trim();
    await runOnce(dir, writes(THREE));
    const note = parseBuiltNote(read(dir, GUIDE_BUILT_FILE));
    expect(note.bestellen.handed).toBe(head);
  });

  it("bug-057: aus Requirements erzeugt heißt NICHT gebaut — `built` bleibt leer, solange sie offen sind", async () => {
    const dir = bestellenRepo();
    await runOnce(dir, writes(THREE));
    const raw = JSON.parse(read(dir, GUIDE_BUILT_FILE)) as Record<string, Record<string, unknown>>;
    expect(raw.bestellen.built).toBeUndefined();
  });

  it("bug-057: ein übergebener Stand wird nicht noch einmal zu Requirements", async () => {
    const dir = bestellenRepo();
    await runOnce(dir, writes(THREE));
    const { decision, runClaude } = await runOnce(dir, writes(THREE));
    expect(runClaude).not.toHaveBeenCalled();
    expect(readyFiles(dir)).toHaveLength(3);
    expect(decision.kind === "success" && decision.message).toContain("übergeben");
  });

  it("bug-057: eine schon gebaute Seite behält ihren gebauten Stand, bis die neuen Requirements fertig sind", async () => {
    const dir = bestellenRepo();
    const builtAt = git(dir, "rev-parse", "HEAD").trim();
    writeFileSync(
      path.join(dir, GUIDE_BUILT_FILE),
      JSON.stringify({ bestellen: { built: builtAt } }),
    );
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "gebaut");
    operatorCommits(dir, { "guide/bestellen/page.md": BESTELLEN_PLUS });
    const changedAt = git(dir, "rev-parse", "HEAD").trim();
    await runOnce(dir, writes({ "req-044-stornieren.md": requirementMd("Bestellung stornieren", {
      criteria: [`Gegeben eine Bestellung in Arbeit, wenn der Gast storniert, dann passiert NICHT, dass sie storniert wird („${STORNO}“)`],
    }) }));
    const note = parseBuiltNote(read(dir, GUIDE_BUILT_FILE));
    expect(note.bestellen).toEqual({ built: builtAt, handed: changedAt });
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
