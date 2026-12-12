import { createHash } from "node:crypto";
import { criteriaOf } from "./acceptance-criteria";
import { frontmatterValue } from "./frontmatter";

// req-077: Eine freigegebene Handbuchseite wird zu Requirements.
//
// Reine Logik, ohne I/O: die Seite lesen, feststellen, ob sie vom gebauten
// Stand abweicht, den Unterschied zur alten Fassung bestimmen, Nummern vergeben
// und die von Claude geschriebenen Requirements so nachschärfen, dass sie die
// Abnahmekriterien sicher erfüllen — die Ordner und der Code entscheiden, nicht
// Claudes Formulierung.
//
// Der Ordner guide/ gehört dem Betreiber. Was der Worker sich über eine Seite
// merkt (aus welchem Stand er sie gebaut hat), liegt AUSSERHALB des Repos
// (guide-store.ts).

/** Die Überschriften einer Handbuchseite (guide/README.md). */
export const SECTION_HOW = "So funktioniert es";
export const SECTION_RULES = "Regeln";
export const SECTION_FIELDS = "Angaben";
export const SECTION_TECH = "Technisch";
export const SECTION_ALWAYS = "Immer gilt";

export type GuidePage = {
  status: string | null;
  title: string | null;
  /** Überschrift (ohne "## ") → ihre Punkte bzw. Sätze, in Reihenfolge. */
  sections: Record<string, string[]>;
};

/** Die Datei einer Handbuchseite. */
export function guidePagePath(chapter: string): string {
  return `guide/${chapter}/page.md`;
}

/** Der Ordner der Attrappen einer Seite. */
export function guideScreensDir(chapter: string): string {
  return `guide/${chapter}/screens`;
}

/**
 * Ist dieser Eintrag unter guide/ ein Kapitel? `_vorlage` und alles mit
 * führendem `_` oder `.` sind keine Fähigkeiten, map.md und README.md keine
 * Ordner.
 */
export function isChapterName(name: string): boolean {
  return /^[^_.][^/]*$/.test(name) && !name.toLowerCase().endsWith(".md");
}

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/;

/**
 * Die Punkte eines Abschnitts: Listeneinträge (mit ihren Folgezeilen), oder —
 * steht dort Fließtext — seine Sätze. "Ein Satz unter Regeln" ist so ein
 * Punkt, gleich ob als Aufzählung oder als Absatz geschrieben.
 */
function itemsOf(lines: string[]): string[] {
  const items: string[] = [];
  const prose: string[] = [];
  let current: string | null = null;
  const flush = () => {
    if (current !== null && current.trim()) items.push(current.trim());
    current = null;
  };
  for (const raw of lines) {
    const m = raw.match(LIST_ITEM);
    if (m) {
      flush();
      current = m[1].replace(/^\[[ xX]\]\s*/, "");
    } else if (!raw.trim()) {
      flush();
    } else if (current !== null && /^\s+/.test(raw)) {
      current += ` ${raw.trim()}`;
    } else {
      flush();
      prose.push(raw.trim());
    }
  }
  flush();
  const sentences = prose
    .join(" ")
    .split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ„"'`(\d])/)
    .map((s) => s.trim())
    .filter(Boolean);
  return [...items, ...sentences].map((s) => s.replace(/\s+/g, " "));
}

/** Eine Handbuchseite: Status, Titel und ihre Abschnitte mit Punkten. */
export function parseGuidePage(md: string): GuidePage {
  const status = frontmatterValue(md, "status");
  const title = frontmatterValue(md, "title");
  const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const sections: Record<string, string[]> = {};
  let heading: string | null = null;
  let buf: string[] = [];
  const close = () => {
    if (heading !== null) sections[heading] = itemsOf(buf);
  };
  for (const line of body.split(/\r?\n/)) {
    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      close();
      heading = h2[1].replace(/\s*\(optional\)\s*$/i, "");
      buf = [];
    } else if (/^#\s/.test(line)) {
      close();
      heading = null;
      buf = [];
    } else if (heading !== null) {
      buf.push(line);
    }
  }
  close();
  return { status: status ? status.toLowerCase() : null, title, sections };
}

export function sectionItems(page: GuidePage, heading: string): string[] {
  return page.sections[heading] ?? [];
}

/** Ein Fingerabdruck über Seite und Attrappen — ändert sich eins, weicht sie ab. */
export function guideFingerprint(
  page: string,
  screens: { name: string; content: string }[],
): string {
  const h = createHash("sha256");
  h.update(`page\0${page}\0`);
  for (const s of [...screens].sort((a, b) => a.name.localeCompare(b.name))) {
    h.update(`screen\0${s.name}\0${s.content}\0`);
  }
  return h.digest("hex").slice(0, 16);
}

/** Aus welchem Stand der Worker eine Seite zuletzt gebaut hat. */
export type GuideBuild = {
  /** Der Commit des Repos, aus dem gelesen wurde. */
  commit: string | null;
  fingerprint: string;
  /** Der Text der Seite damals — die "alte Fassung" für den Unterschied. */
  page: string;
  at: string;
};

export type GuideOutcome = "built" | "already-built" | "against-vision" | "failed";

export type GuideRecord = {
  built?: GuideBuild;
  /**
   * Der letzte Stand, den der Worker abschließend behandelt hat — gebaut,
   * schon gebaut, verworfen oder gescheitert. Eine Seite wartet erst wieder,
   * wenn sie davon abweicht; sonst liefe ein verworfener Stand bei jedem
   * Durchgang erneut.
   */
  settled?: { fingerprint: string; outcome: GuideOutcome; at: string };
};

export type GuideRecords = Record<string, GuideRecord>;

/** Schlüssel einer Seite im Gedächtnis — je Repo getrennt. */
export function guideKey(repoName: string, chapter: string): string {
  return `${repoName}::${chapter}`;
}

export type PageState = "draft" | "waiting" | "built" | "settled";

/**
 * Wo steht eine Seite? `draft` (oder ohne gültigen Status) rührt der Worker
 * nicht an (AC10). `ready` und abweichend vom zuletzt behandelten Stand:
 * `waiting`. Gleich dem gebauten Stand: `built`. Gleich einem verworfenen
 * oder gescheiterten Stand: `settled` — wartet nicht, ist aber nicht gebaut.
 */
export function pageState(
  status: string | null,
  fingerprint: string,
  record: GuideRecord | undefined,
): PageState {
  if (status !== "ready") return "draft";
  if (record?.built?.fingerprint === fingerprint) return "built";
  if (record?.settled?.fingerprint === fingerprint) return "settled";
  return "waiting";
}

export type PageChange = { section: string; text: string; removed: boolean };

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Der Unterschied zwischen alter und neuer Fassung, Punkt für Punkt: was neu
 * oder umformuliert ist, und was weggefallen ist (AC8). Abschnitte, die nur
 * erklären oder auf die Bildschirme verweisen, zählen nicht.
 */
export function pageChanges(oldMd: string, newMd: string): PageChange[] {
  const before = parseGuidePage(oldMd).sections;
  const after = parseGuidePage(newMd).sections;
  const skip = new Set(["Bildschirme"]);
  const headings = [...new Set([...Object.keys(after), ...Object.keys(before)])];
  const out: PageChange[] = [];
  for (const h of headings) {
    if (skip.has(h)) continue;
    const was = new Set((before[h] ?? []).map(norm));
    const now = new Set((after[h] ?? []).map(norm));
    for (const t of after[h] ?? []) {
      if (!was.has(norm(t))) out.push({ section: h, text: t, removed: false });
    }
    for (const t of before[h] ?? []) {
      if (!now.has(norm(t))) out.push({ section: h, text: t, removed: true });
    }
  }
  return out;
}

/** Die höchste req-Nummer unter den Dateinamen, oder 0. */
export function highestReqNumber(names: string[]): number {
  let max = 0;
  for (const n of names) {
    const m = (n.split("/").pop() ?? n).match(/^req-(\d+)/i);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

export function reqId(n: number): string {
  return `req-${String(n).padStart(3, "0")}`;
}

/** Der Dateiname für ein Requirement mit neuer Nummer, Slug aus Claudes Namen. */
export function numberedName(claudeName: string, n: number, fallback: string): string {
  const slug = claudeName
    .replace(/\.md$/i, "")
    .replace(/^req-\d+-?/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9äöüß-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${reqId(n)}-${slug || fallback}.md`;
}

/** Setzt ein Feld im Frontmatter — ersetzt es oder fügt es an. */
export function setFrontmatterField(md: string, field: string, value: string): string {
  const fm = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return `---\n${field}: ${value}\n---\n\n${md.replace(/^\s+/, "")}`;
  const lines = fm[1].split(/\r?\n/);
  const at = lines.findIndex((l) => new RegExp(`^${field}\\s*:`).test(l));
  if (at >= 0) lines[at] = `${field}: ${value}`;
  else lines.push(`${field}: ${value}`);
  return `---\n${lines.join("\n")}\n---${md.slice(fm[0].length)}`;
}

type Heading = { line: number; level: number; text: string };

function headings(lines: string[]): Heading[] {
  const out: Heading[] = [];
  let inFence = false;
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) inFence = !inFence;
    const m = !inFence && l.match(/^(#{1,6})\s+(.*?)\s*$/);
    if (m) out.push({ line: i, level: m[1].length, text: m[2] });
  });
  return out;
}

const SECTION_PATTERNS = {
  goal: /^(ziel|goal)\b/i,
  function: /^(funktion|function)\b/i,
  criteria: /^(abnahmekriterien|akzeptanzkriterien|acceptance criteria)\b/i,
  constraints: /^(constraints|rahmenbedingungen)\b/i,
  outOfScope: /^out of scope\b/i,
} as const;

/** Die Abschnitte, die ein von Hand geschriebenes Requirement hat (AC4). */
export const REQUIRED_SECTIONS: { key: keyof typeof SECTION_PATTERNS; label: string }[] = [
  { key: "goal", label: "Ziel (Warum)" },
  { key: "function", label: "Funktion (Was)" },
  { key: "criteria", label: "Abnahmekriterien" },
  { key: "constraints", label: "Constraints" },
  { key: "outOfScope", label: "Out of Scope" },
];

function findSection(lines: string[], key: keyof typeof SECTION_PATTERNS) {
  const hs = headings(lines);
  const i = hs.findIndex((h) => h.level <= 2 && SECTION_PATTERNS[key].test(h.text));
  if (i < 0) return null;
  const h = hs[i];
  const next = hs.slice(i + 1).find((n) => n.level <= h.level);
  return { start: h.line, end: next ? next.line : lines.length, level: h.level };
}

/** Hängt Zeilen ans Ende eines Abschnitts (vor Leerzeilen am Schluss). */
function appendToSection(md: string, key: keyof typeof SECTION_PATTERNS, add: string[]): string {
  if (add.length === 0) return md;
  const lines = md.split("\n");
  const sec = findSection(lines, key);
  if (!sec) return md;
  let at = sec.end;
  while (at > sec.start + 1 && !lines[at - 1].trim()) at--;
  lines.splice(at, 0, ...add);
  return lines.join("\n");
}

/** Legt einen fehlenden Constraints-Abschnitt vor "Out of Scope" an. */
function ensureConstraintsSection(md: string): string {
  const lines = md.split("\n");
  if (findSection(lines, "constraints")) return md;
  const oos = findSection(lines, "outOfScope");
  const level = oos?.level ?? findSection(lines, "criteria")?.level ?? 1;
  const block = [`${"#".repeat(level)} Constraints`, ""];
  if (oos) {
    lines.splice(oos.start, 0, ...block, "");
    return lines.join("\n");
  }
  return `${md.replace(/\s*$/, "")}\n\n${block.join("\n")}\n`;
}

/** Welche Pflichtabschnitte fehlen? Leer, wenn die Form stimmt. */
export function missingSections(md: string): string[] {
  const lines = md.split("\n");
  return REQUIRED_SECTIONS.filter((s) => !findSection(lines, s.key)).map((s) => s.label);
}

/** Ein Abnahmekriterium der Form "dann passiert NICHT" (AC4). */
export const NEGATIVE_CRITERION = /dann passiert\s+NICHT/;

export function hasNegativeCriterion(md: string): boolean {
  return criteriaOf(md).some((c) => NEGATIVE_CRITERION.test(c.text));
}

const mentions = (md: string, sentence: string) => norm(md).includes(norm(sentence));

/** Was der Worker an jedes Requirement einer Seite hängt. */
export type GuideContext = {
  chapter: string;
  /** Die Sätze unter "## Technisch" — gelten für JEDES Requirement (AC5). */
  technical: string[];
  /** Die Attrappen der Seite, als Pfade im Repo (AC6). */
  screens: string[];
};

/**
 * Ein von Claude geschriebenes Requirement, nachgeschärft: id und
 * `guide: <kapitel>` im Frontmatter (AC2, AC3), die Sätze aus "## Technisch"
 * wörtlich in den Constraints (AC5), jede Attrappe genannt mit dem Hinweis,
 * ihr eng zu folgen (AC6), und die Handbuchseite als Grundlage.
 */
export function finalizeRequirement(md: string, id: string, ctx: GuideContext): string {
  let out = setFrontmatterField(md, "id", id);
  out = setFrontmatterField(out, "guide", ctx.chapter);
  out = ensureConstraintsSection(out);
  const add: string[] = [];
  const page = guidePagePath(ctx.chapter);
  if (!out.includes(page)) {
    add.push(`- Grundlage ist die Handbuchseite \`${page}\`.`);
  }
  for (const t of ctx.technical) {
    if (!mentions(out, t)) add.push(`- ${t} (aus \`${page}\`, Abschnitt "## Technisch")`);
  }
  for (const s of ctx.screens) {
    if (!out.includes(s)) {
      add.push(`- Die Bildschirm-Attrappe \`${s}\` ist die Vorlage: ihr ist eng zu folgen.`);
    }
  }
  return appendToSection(out, "constraints", add);
}

/**
 * Jeder Satz unter "## Immer gilt" steht als Abnahmekriterium der Form
 * "dann passiert NICHT" in einem Requirement (AC7). Fehlt einer, hängt der
 * Worker ihn an das erste Requirement an — statt sich auf Claude zu verlassen.
 */
export function withInvariants(reqs: string[], sentences: string[]): string[] {
  if (reqs.length === 0) return reqs;
  const out = [...reqs];
  for (const s of sentences) {
    const covered = out.some((md) =>
      criteriaOf(md).some((c) => NEGATIVE_CRITERION.test(c.text) && mentions(c.text, s)),
    );
    if (covered) continue;
    const clean = s.replace(/[.!?]+$/, "");
    out[0] = appendToSection(out[0], "criteria", [
      "",
      `- [ ] Gegeben ein beliebiger Ablauf der App, wenn er durchläuft, dann passiert NICHT, dass dieser Satz verletzt wird: „${clean}".`,
    ]);
  }
  return out;
}

/** Verlaufstext: die Seite entspricht dem gebauten Stand (AC9). */
export const GUIDE_UNCHANGED_PREFIX = "Handbuch: entspricht dem gebauten Stand";

export function unchangedText(chapters: string[]): string {
  const list = chapters.map((c) => guidePagePath(c)).join(", ");
  return `${GUIDE_UNCHANGED_PREFIX} — ${list}; kein neues Requirement.`;
}

/** Die Verlaufszeile, wenn aus einer Seite Requirements entstanden sind. */
export const REQUIREMENTS_FROM_GUIDE_LABEL = "Requirements aus Handbuchseite";

/**
 * Der Auftrag an Claude. Er nennt die Regeln, nach denen die Requirements
 * entstehen; was davon prüfbar ist, prüft und ergänzt der Worker danach selbst
 * (finalizeRequirement, withInvariants).
 */
export function guidePrompt(p: {
  chapter: string;
  pagePath: string;
  screens: string[];
  readyDir: string;
  doneRequirementsDir: string;
  visionFile: string;
  /** Die Punkte unter "So funktioniert es" — bei einer neuen Seite. */
  points: string[];
  /** Der Unterschied zur gebauten Fassung — bei einer geänderten Seite. */
  changes: PageChange[] | null;
  againstVisionMarker: string;
  alreadyBuiltMarker: string;
}): string {
  const scope =
    p.changes === null
      ? [
          `Die Seite wurde noch nie gebaut. Schreibe GENAU ${Math.max(1, p.points.length)}`,
          `Requirement(s): je Punkt unter "## ${SECTION_HOW}" eines, in dieser Reihenfolge:`,
          ...(p.points.length
            ? p.points.map((pt, i) => `(${i + 1}) ${pt}`)
            : [`(1) die Fähigkeit der Seite als Ganzes`]),
          `Verteile "## ${SECTION_RULES}" und "## ${SECTION_FIELDS}" auf die Punkte, die sie`,
          `betreffen — jede Regel und jede Angabe landet in mindestens einem Requirement.`,
        ]
      : [
          `Die Seite wurde schon gebaut; seither hat sich NUR dies geändert (Abschnitt: Punkt):`,
          ...p.changes.map(
            (c) => `- ${c.removed ? "ENTFALLEN" : "NEU/GEÄNDERT"} — ${c.section}: ${c.text}`,
          ),
          `Schreibe Requirements NUR für diesen Unterschied — höchstens eines je`,
          `geändertem Punkt, also höchstens ${p.changes.length}; nichts für das, was`,
          `unverändert gebaut ist.`,
        ];
  return [
    `Der Betreiber hat die Handbuchseite ${p.pagePath} freigegeben (status: ready).`,
    `Mache daraus Requirements. Lies dazu die Seite, ihre Bildschirm-Attrappen`,
    p.screens.length ? `(${p.screens.join(", ")}),` : `(es gibt keine),`,
    `${p.visionFile} (einschließlich der Prinzipien und Nicht-Ziele), die umgesetzten`,
    `Requirements in ${p.doneRequirementsDir}/, den Code und die CLAUDE.md dieses Repos.`,
    ...scope,
    `Jedes Requirement ist eine neue .md direkt in ${p.readyDir}/, in derselben Form`,
    `wie ein von Hand geschriebenes: Frontmatter (id, title, app, area, priority,`,
    `created, guide: ${p.chapter}), danach die Abschnitte "# Ziel (Warum)",`,
    `"# Funktion (Was)", "# Abnahmekriterien" (Kästchen "- [ ] Gegeben …, wenn …,`,
    `dann …" — mindestens eines davon der Form "dann passiert NICHT …"),`,
    `"# Constraints" und "# Out of Scope".`,
    `Die Sätze unter "## ${SECTION_TECH}" stehen wörtlich in den Constraints JEDES`,
    `Requirements. Nenne die Attrappen, die ein Requirement betrifft, mit Pfad und`,
    `dem Hinweis, dass ihnen eng zu folgen ist. Jeder Satz unter "## ${SECTION_ALWAYS}"`,
    `wird ein Abnahmekriterium der Form "dann passiert NICHT" in einem Requirement.`,
    `Benenne die Dateien req-NNN-<slug>.md, fortlaufend in der Reihenfolge oben —`,
    `die endgültige Nummer vergibt der Worker.`,
    `Schreibe KEIN Requirement, wenn die Seite einem Prinzip der Vision`,
    `widerspricht — antworte dann mit einer Zeile "${p.againstVisionMarker} <das`,
    `Prinzip, wörtlich, und warum>". Schreibe auch keines, wenn alles schon gebaut`,
    `ist — antworte dann mit einer Zeile "${p.alreadyBuiltMarker} <wo es steht>".`,
    `Ändere NICHTS unter guide/ — die Seite gehört dem Betreiber, ihr status bleibt.`,
    `Ändere sonst nichts in diesem Repo — kein Code, keine andere Datei.`,
    `Committe/pushe NICHT selbst. Arbeite vollständig autonom; frage nichts.`,
  ].join(" ");
}
