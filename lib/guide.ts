import { frontmatterValue } from "./frontmatter";
import { AGAINST_VISION_MARKER, ALREADY_BUILT_MARKER } from "./idea-release";

// req-077: aus einer freigegebenen Handbuchseite werden Requirements.
//
// Der Betreiber beschreibt unter guide/<kapitel>/page.md, was die App können
// soll, und gibt eine Seite frei, indem er ihren `status` auf `ready` setzt.
// Der Task "Handbuch" nimmt je Lauf EINE solche Seite, die vom Stand abweicht,
// aus dem er sie zuletzt gebaut hat, und macht daraus Requirements direkt in
// delivery/requirements/ready/.
//
// Der Ordner guide/ gehört dem Betreiber; der Worker schreibt nie hinein. Aus
// welchem Commit er eine Seite gebaut hat, merkt er sich darum in einer
// eigenen Datei unter delivery/ (GUIDE_BUILT_FILE) — die Empfehlung aus
// publish-guide ("Worker-Notiz in delivery/"). Sie liegt im Repo selbst: so
// mischt sich zwischen Repos nichts, und die Ansicht der vier Zustände kann
// sie später lesen.
//
// Dieses Modul ist rein — kein Dateisystem, kein git, kein Claude.

/** Wo das Handbuch eines Repos liegt. */
export const GUIDE_DIR = "guide";

/** Das Feld im Frontmatter eines Requirements, das seine Handbuchseite nennt. */
export const GUIDE_FIELD = "guide";

/**
 * Die Notiz des Workers: je Kapitel der Commit, aus dem er es zuletzt gebaut
 * hat. Seine Datei, nicht die des Betreibers.
 */
export const GUIDE_BUILT_FILE = "delivery/guide-built.json";

/** Die Seite eines Kapitels. */
export function pagePath(chapter: string): string {
  return `${GUIDE_DIR}/${chapter}/page.md`;
}

/** Der Ordner eines Kapitels — sein Stand umfasst Seite und Attrappen. */
export function chapterDir(chapter: string): string {
  return `${GUIDE_DIR}/${chapter}`;
}

/** Wo die Attrappen eines Kapitels liegen. */
export function screensDir(chapter: string): string {
  return `${GUIDE_DIR}/${chapter}/screens`;
}

/**
 * Ist dieser Eintrag unter guide/ ein Kapitel? `_vorlage/` und `_site/`
 * beginnen mit `_` und sind keine (guide/README.md, publish-guide); Dateien
 * wie map.md und README.md fallen weg, weil sie keine page.md haben.
 */
export function isChapterName(name: string): boolean {
  return /^[^._]/.test(name) && !name.includes("/") && !/\.md$/i.test(name);
}

/** `draft` | `ready` — oder null, wenn die Seite keinen gültigen Status trägt. */
export type PageStatus = "draft" | "ready";

/**
 * Der Status einer Seite. Alles außer `ready` heißt: Finger weg. Ein
 * unbekannter Wert wird nicht als Freigabe gedeutet.
 */
export function pageStatus(md: string): PageStatus | null {
  const raw = frontmatterValue(md, "status")?.trim().toLowerCase();
  return raw === "ready" || raw === "draft" ? raw : null;
}

/** Was sich der Worker je Kapitel merkt. */
export type BuiltEntry = {
  /**
   * Der Commit, aus dem er die Seite zuletzt gebaut hat — gesetzt erst, wenn
   * alle aus diesem Stand erzeugten Requirements abgearbeitet und
   * ausgeliefert sind (bug-057). Diesen Wert liest die Handbuch-Website.
   */
  built?: string;
  /**
   * Der Stand, aus dem er Requirements erzeugt hat, die noch nicht alle
   * abgearbeitet sind (bug-057). Die Seite zeigt solange „übergeben“; der
   * Task nimmt diesen Stand aber nicht noch einmal. Ist die Seite
   * ausgeliefert, wird daraus `built`.
   */
  handed?: string;
  /**
   * Ein Stand, aus dem er bewusst nichts gebaut hat — die Seite widerspricht
   * der Vision, oder der Lauf ist gescheitert. Er wird erst wieder
   * angefasst, wenn sich die Seite ändert; sonst liefe derselbe vergebliche
   * Lauf bei jedem Durchgang.
   */
  stopped?: { commit: string; reason: string; worker?: number };
};

/**
 * Die Fassung, mit der der Worker aus einer Seite Requirements macht
 * (applyPage, requirementProblems). Ein `stopped`-Vermerk hält nur, solange
 * diese Fassung gilt: Hat sich die eigene Fassung geändert, würde sie den
 * Grund womöglich nicht mehr hervorbringen — dann ist die Seite wieder dran,
 * ohne dass der Betreiber sie anfassen muss (bug-055).
 *
 * Erhöhen, sobald sich ändert, was der Worker an geschriebenen Requirements
 * selbst ergänzt oder beanstandet. Ein Vermerk ohne Fassung stammt von vor
 * bug-055 (Fassung 1).
 */
export const GUIDE_WORKER_VERSION = 2;

/** Hält dieser Vermerk die Seite noch an — mit der jetzigen Fassung des Workers? */
export function stopHolds(stopped: BuiltEntry["stopped"], version = GUIDE_WORKER_VERSION): boolean {
  return Boolean(stopped) && (stopped?.worker ?? 1) === version;
}

export type BuiltNote = Record<string, BuiltEntry>;

/** Die Notiz aus ihrem Text — leer, wenn es sie nicht gibt oder sie unlesbar ist. */
export function parseBuiltNote(text: string | null): BuiltNote {
  if (!text) return {};
  try {
    const raw = JSON.parse(text) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: BuiltNote = {};
    for (const [chapter, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const v = value as Record<string, unknown>;
      const entry: BuiltEntry = {};
      if (typeof v.built === "string" && v.built) entry.built = v.built;
      if (typeof v.handed === "string" && v.handed) entry.handed = v.handed;
      const s = v.stopped as Record<string, unknown> | undefined;
      if (s && typeof s.commit === "string" && s.commit) {
        entry.stopped = { commit: s.commit, reason: typeof s.reason === "string" ? s.reason : "" };
        if (typeof s.worker === "number" && Number.isFinite(s.worker)) entry.stopped.worker = s.worker;
      }
      out[chapter] = entry;
    }
    return out;
  } catch {
    return {};
  }
}

/** Die Notiz als Text, Kapitel sortiert — damit ein Diff nur zeigt, was sich änderte. */
export function serializeBuiltNote(note: BuiltNote): string {
  const sorted: BuiltNote = {};
  for (const chapter of Object.keys(note).sort()) sorted[chapter] = note[chapter];
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

/**
 * bug-057: Aus diesem Stand sind Requirements entstanden — er gilt als
 * übergeben, noch nicht als gebaut. Der gebaute Stand bleibt, wie er war
 * (oder fehlt); ein alter Vermerk `stopped` fällt weg.
 */
export function handedEntry(previous: BuiltEntry | undefined, commit: string): BuiltEntry {
  return previous?.built ? { built: previous.built, handed: commit } : { handed: commit };
}

/**
 * bug-057: Die Seite ist ausgeliefert — der übergebene Stand wird zum
 * gebauten. Ohne übergebenen Stand bleibt die Notiz, wie sie ist.
 */
export function withBuilt(note: BuiltNote, chapter: string): BuiltNote {
  const entry = note[chapter];
  if (!entry?.handed) return note;
  const { handed, ...rest } = entry;
  return { ...note, [chapter]: { ...rest, built: handed } };
}

/** Ein Kapitel, so wie es der Lauf vorfindet. */
export type ChapterState = {
  chapter: string;
  status: PageStatus | null;
  /** Inhaltskennung des Kapitelordners jetzt. */
  tree: string | null;
  /** Inhaltskennung im zuletzt gebauten Commit, null wenn nie (auffindbar) gebaut. */
  builtTree: string | null;
  /** Inhaltskennung im angehaltenen Stand, null wenn keiner. */
  stoppedTree: string | null;
  /** Inhaltskennung im übergebenen, noch nicht gebauten Stand (bug-057). */
  handedTree?: string | null;
};

export type ChapterVerdict = "draft" | "no-status" | "built" | "handed" | "stopped" | "waiting";

/**
 * Was mit einem Kapitel ist. Nur `waiting` ist Arbeit: freigegeben und
 * abweichend vom gebauten Stand — und nicht genau der Stand, an dem der
 * Worker schon einmal angehalten hat.
 */
export function chapterVerdict(c: ChapterState): ChapterVerdict {
  if (c.status === "draft") return "draft";
  if (c.status !== "ready") return "no-status";
  if (c.tree && c.builtTree === c.tree) return "built";
  if (c.tree && c.handedTree === c.tree) return "handed";
  if (c.tree && c.stoppedTree === c.tree) return "stopped";
  return "waiting";
}

/** Die Seite, die dieser Lauf nimmt: die erste wartende nach Kapitelnamen, oder null. */
export function pickChapter(chapters: ChapterState[]): ChapterState | null {
  return (
    [...chapters]
      .sort((a, b) => a.chapter.localeCompare(b.chapter))
      .find((c) => chapterVerdict(c) === "waiting") ?? null
  );
}

/** Die höchste req-Nummer unter diesen Dateinamen, 0 wenn keine. */
export function highestRequirementNumber(names: string[]): number {
  let max = 0;
  for (const n of names) {
    const m = n.match(/^req-(\d+)/i);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

/** `req-041` — dreistellig, damit der Dateiname die Reihenfolge trägt. */
export function requirementId(n: number): string {
  return `req-${String(n).padStart(3, "0")}`;
}

/** Ein Wort für den Dateinamen: klein, ohne Umlaute, mit Bindestrichen. */
export function slugOf(text: string, max = 50): string {
  const slug = text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, max).replace(/-+$/, "");
}

/**
 * Setzt ein Feld im Frontmatter (oder legt es an). Einfache Werte bleiben
 * ohne Anführungszeichen — so, wie ein von Hand geschriebenes Requirement
 * aussieht.
 */
export function setFrontmatterValue(md: string, field: string, value: string): string {
  const shown = /^[\w.-]+$/.test(value) ? value : JSON.stringify(value);
  const line = `${field}: ${shown}`;
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return `---\n${line}\n---\n\n${md.replace(/^\s+/, "")}`;
  const body = m[1].split(/\r?\n/);
  const at = body.findIndex((l) => new RegExp(`^${field}\\s*:`).test(l));
  if (at >= 0) body[at] = line;
  else body.push(line);
  return `---\n${body.join("\n")}\n---${md.slice(m[0].length)}`;
}

/** Ein Requirement, das ein Lauf geschrieben hat. */
export type Written = { name: string; content: string };

/**
 * Vergibt die Nummern selbst, statt sie Claude zu glauben: lückenlos ab
 * `next`, in der Reihenfolge, in der Claude die Dateien benannt hat. Der
 * Rest des Dateinamens bleibt; `id` und `guide` im Frontmatter stimmen danach
 * mit Datei und Kapitel überein.
 */
export function renumber(written: Written[], next: number, chapter: string): Written[] {
  return [...written]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((w, i) => {
      const id = requirementId(next + i);
      const rest =
        slugOf(w.name.replace(/\.md$/i, "").replace(/^req-\d+-?/i, "")) ||
        slugOf(frontmatterValue(w.content, "title") ?? "") ||
        slugOf(chapter);
      let content = setFrontmatterValue(w.content, "id", id);
      content = setFrontmatterValue(content, GUIDE_FIELD, chapter);
      return { name: `${id}-${rest}.md`, content };
    });
}

/** Die Überschriften einer Handbuchseite (guide/README.md). */
export const PAGE_SECTIONS = {
  how: "So funktioniert es",
  rules: "Regeln",
  fields: "Angaben",
  examples: "Beispiele",
  notIntended: "Bewusst nicht",
  screens: "Bildschirme",
  technical: "Technisch",
  always: "Immer gilt",
  scenario: "Szenario",
} as const;

/**
 * Die Einträge unter einer `## `-Überschrift der Seite: die Aufzählungspunkte,
 * oder — steht dort Fließtext — seine Sätze. Leer, wenn es den Abschnitt
 * nicht gibt.
 */
export function pageItems(md: string, heading: string): string[] {
  const lines = md.split(/\r?\n/);
  const want = heading.trim().toLowerCase();
  const start = lines.findIndex(
    (l) => /^##\s+/.test(l) && l.replace(/^##\s+/, "").trim().toLowerCase() === want,
  );
  if (start < 0) return [];
  const body: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,2}\s/.test(lines[i])) break;
    body.push(lines[i]);
  }
  const bullets: string[] = [];
  let sawBullet = false;
  for (const line of body) {
    const m = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (m) {
      sawBullet = true;
      bullets.push(m[1].trim());
    } else if (sawBullet && /^\s+\S/.test(line) && bullets.length) {
      bullets[bullets.length - 1] += ` ${line.trim()}`;
    }
  }
  if (sawBullet) return bullets.filter(Boolean);
  const text = body.join(" ").replace(/\s+/g, " ").trim();
  if (!text) return [];
  return text
    .split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ„"])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Wie viele Requirements ein Erstbau ergibt: einen je Punkt unter "So funktioniert es". */
export function pointsOf(md: string): string[] {
  return pageItems(md, PAGE_SECTIONS.how);
}

/** Womit die Verlaufszeilen des Tasks beginnen. */
export const GUIDE_LABEL = "Handbuch";

/** Verlauf: das Repo hat kein Handbuch (AC18) — kein Fehler. */
export const NO_GUIDE_MESSAGE = "Handbuch: kein Ordner guide/ — nichts zu bauen";

/** Verlauf: keine freigegebene Seite weicht vom gebauten Stand ab (AC12). */
export const GUIDE_UNCHANGED_PREFIX = "Handbuch: nichts zu bauen";

/** Die Verlaufszeile, wenn keine Seite wartet — sie nennt, was wie steht. */
export function nothingToBuildText(chapters: ChapterState[]): string {
  const by = (v: ChapterVerdict) =>
    chapters
      .filter((c) => chapterVerdict(c) === v)
      .map((c) => c.chapter)
      .sort();
  const parts: string[] = [];
  const built = by("built");
  if (built.length) {
    parts.push(
      `${built.join(", ")} ${built.length > 1 ? "entsprechen" : "entspricht"} dem gebauten Stand`,
    );
  }
  const handed = by("handed");
  if (handed.length) {
    parts.push(`übergeben, Requirements noch nicht alle abgearbeitet: ${handed.join(", ")}`);
  }
  const stopped = by("stopped");
  if (stopped.length) parts.push(`angehalten bis zur nächsten Änderung: ${stopped.join(", ")}`);
  const draft = by("draft");
  if (draft.length) parts.push(`auf draft, nicht angefasst: ${draft.join(", ")}`);
  const none = by("no-status");
  if (none.length) parts.push(`ohne status ready/draft, nicht angefasst: ${none.join(", ")}`);
  if (!parts.length) parts.push("keine Seite unter guide/");
  return `${GUIDE_UNCHANGED_PREFIX} — ${parts.join("; ")}`;
}

/**
 * Die Abschnitte eines von Hand geschriebenen Requirements (Vorlage aus
 * capture-requirement), deutsch oder englisch überschrieben. Constraints ist
 * dort freiwillig; was die Seite unter "## Technisch" verlangt, ergänzt der
 * Worker selbst.
 */
export const REQUIRED_SECTIONS: { name: string; pattern: RegExp }[] = [
  { name: "Ziel (Warum)", pattern: /^#\s+(ziel|goal)\b/i },
  { name: "Funktion (Was)", pattern: /^#\s+(funktion|function)\b/i },
  { name: "Abnahmekriterien", pattern: /^#\s+(abnahmekriterien|akzeptanzkriterien|acceptance criteria)\b/i },
  { name: "Out of Scope", pattern: /^#\s+out of scope\b/i },
];

export const CRITERIA_HEADING = REQUIRED_SECTIONS[2].pattern;
export const CONSTRAINTS_HEADING = /^#\s+constraints\b/i;
export const OUT_OF_SCOPE_HEADING = REQUIRED_SECTIONS[3].pattern;

/**
 * Die Zeilen unter der ersten `# `-Überschrift, auf die `heading` passt, bis
 * zur nächsten `# `-Überschrift — null, wenn es sie nicht gibt.
 */
export function sectionBody(md: string, heading: RegExp): string[] | null {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => heading.test(l.trim()));
  if (start < 0) return null;
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out;
}

/** Die Kriterien eines Requirements: die Kästchen unter seiner Kriterien-Überschrift. */
export function criteriaTexts(md: string): string[] {
  return (sectionBody(md, CRITERIA_HEADING) ?? [])
    .map((l) => l.match(/^\s*-\s*\[[ xX]\]\s*(.*)$/)?.[1]?.trim())
    .filter((t): t is string => Boolean(t));
}

/** Ein Kriterium, das sagt, was NICHT passiert. */
export function isNegativeCriterion(text: string): boolean {
  return /\b(NICHT|NOT)\b/.test(text);
}

/**
 * Was an einem geschriebenen Requirement fehlt, damit der Requirements-Lauf
 * es verarbeiten kann — leer, wenn nichts. Fehlt ein Abschnitt oder das
 * Negativ-Kriterium, kann der Lauf es nicht verarbeiten (Constraint der
 * req-077).
 */
export function requirementProblems(md: string, opts: { negative?: boolean } = {}): string[] {
  const headings = md.split(/\r?\n/).map((l) => l.trim());
  const problems = REQUIRED_SECTIONS.filter(
    (s) => !headings.some((h) => s.pattern.test(h)),
  ).map((s) => `Abschnitt "${s.name}" fehlt`);
  const criteria = criteriaTexts(md);
  if (criteria.length === 0) problems.push("keine Abnahmekriterien");
  else if (opts.negative !== false && !criteria.some((c) => isNegativeCriterion(c))) {
    problems.push('kein Abnahmekriterium der Form "dann passiert NICHT"');
  }
  return problems;
}

/** Was der Prompt über die Seite wissen muss. */
export type GuidePromptArgs = {
  chapter: string;
  /** Die Attrappen des Kapitels, als Pfade im Repo. */
  screens: string[];
  /** Wohin die Requirements gehen. */
  readyDir: string;
  /** Die erste freie req-Nummer im Repo. */
  firstNumber: number;
  /** Wie viele Punkte unter "So funktioniert es" stehen. */
  points: number;
  visionFile: string;
  doneRequirementsDir: string;
  /** Gesetzt, wenn die Seite schon gebaut ist und sich nur geändert hat. */
  change?: {
    builtCommit: string;
    oldPage: string;
    /** Was dazukam (+) oder wegfiel (−), je Abschnitt. */
    statements: string[];
    /** Höchstens so viele Requirements. */
    limit: number;
  };
};

/**
 * Der Auftrag an Claude für eine Seite. Was der Worker danach selbst prüft
 * und richtet (Nummern, `guide:`), steht trotzdem drin — Claude soll es
 * gleich richtig machen, der Worker verlässt sich aber nicht darauf.
 */
export function guidePrompt(a: GuidePromptArgs): string {
  const page = pagePath(a.chapter);
  const lines: string[] = [
    `Der Betreiber hat die Handbuchseite ${page} freigegeben (status: ready).`,
    `Mache daraus Requirements für den Worker — du entscheidest selbst, wie,`,
    `nach den Regeln unten. Lies dazu die Seite, ihre Attrappen`,
    a.screens.length ? `(${a.screens.join(", ")}),` : `(es gibt keine),`,
    `${a.visionFile} (mit ihren Nicht-Zielen), die umgesetzten Requirements in`,
    `${a.doneRequirementsDir}/, den Code und die CLAUDE.md dieses Repos.`,
    ``,
    ...(a.change
      ? [
          `Die Seite ist schon gebaut — aus Commit ${a.change.builtCommit}. Seitdem hat`,
          `der Betreiber sie geändert. Schreibe Requirements NUR für den Unterschied`,
          `zur alten Fassung, nichts, was schon in der alten stand: Das ist gebaut.`,
          `Eine einzelne ergänzte, geänderte oder gestrichene Aussage ergibt genau EIN`,
          `Requirement, das diese Aussage beschreibt — insgesamt höchstens`,
          `${a.change.limit}. Geändert hat sich:`,
          ...(a.change.statements.length
            ? a.change.statements.map((st) => `  ${st}`)
            : [`  (keine Aussage unter den Überschriften — nur Text drumherum oder Attrappen)`]),
          `Die alte Fassung von ${page}:`,
          "```markdown",
          a.change.oldPage.replace(/\s*$/, ""),
          "```",
        ]
      : [
          `Schreibe GENAU EIN Requirement je Punkt unter "## So funktioniert es" —`,
          `bei ${a.points} Punkten genau ${a.points} Dateien, in der Reihenfolge der Punkte.`,
        ]),
    ``,
    `Lege jedes als neue .md direkt in ${a.readyDir}/ ab (nicht in draft/),`,
    `Dateiname req-NNN-<slug>.md, Nummern lückenlos ab ${requirementId(a.firstNumber)}.`,
    `Frontmatter: id, title, app, area (aus der Area-Liste der CLAUDE.md),`,
    `priority, created und "${GUIDE_FIELD}: ${a.chapter}".`,
    `Danach dieselben Abschnitte wie ein von Hand geschriebenes Requirement:`,
    `"# Ziel (Warum)", "# Funktion (Was)", "# Abnahmekriterien" (Kästchen`,
    `"- [ ] Gegeben …, wenn …, dann …" — mindestens eines davon der Form`,
    `"Gegeben …, wenn …, dann passiert NICHT …"), "# Constraints" und`,
    `"# Out of Scope".`,
    ``,
    `Was von der Seite wohin gehört:`,
    `- "## Regeln" und "## Angaben": Eine Regel oder Angabe, die mehrere Punkte`,
    `  betrifft, steht in JEDEM dieser Requirements — wörtlich, nicht nur in`,
    `  einem. Ordne sie nie einem Punkt zu und enthalte sie den anderen vor.`,
    `- "## Beispiele": Jedes Beispiel wird ein Abnahmekriterium in dem Requirement,`,
    `  zu dem es gehört, mit seinen konkreten Werten — zitiere es dabei wörtlich`,
    `  in „…“.`,
    `- "## Bewusst nicht": Jeder Satz steht wörtlich unter "# Out of Scope"`,
    `  mindestens eines Requirements der Seite.`,
    `- "## Technisch": Jeder Satz steht wörtlich unter "# Constraints" JEDES`,
    `  Requirements der Seite.`,
    `- Attrappen: Das Requirement, das einen Bildschirm baut, nennt seine Attrappe`,
    `  mit Pfad (z.B. ${a.screens[0] ?? `${screensDir(a.chapter)}/<bildschirm>.html`}) und sagt, dass ihr`,
    `  eng zu folgen ist.`,
    `- "## Immer gilt": Jeder Satz wird ein Abnahmekriterium der Form "Gegeben …,`,
    `  wenn …, dann passiert NICHT, dass …" in einem Requirement — den Satz`,
    `  wörtlich in „…“ zitiert.`,
    `- Das Kriterium "dann passiert NICHT" JEDES Requirements leitest du aus der`,
    `  Seite ab — der Betreiber muss dafür nichts ergänzen: aus einer Regel, die`,
    `  dieses Requirement betrifft und eine Grenze beschreibt (gesperrt, nur, nie,`,
    `  kein, nicht), sonst aus "## Bewusst nicht", sonst aus "## Immer gilt".`,
    `  Z.B. "Ohne Schlüssel ist die Auswahl gesperrt" → "dann erscheint NICHT die`,
    `  Liste der Modelle".`,
    ``,
    `Schreibe KEIN Requirement, wenn die Seite einem Prinzip aus ${a.visionFile}`,
    `widerspricht (die Vision ist bindend, auch für eine freigegebene Seite) —`,
    `antworte dann mit einer Zeile "${AGAINST_VISION_MARKER} Prinzip „<das Prinzip,`,
    `wie es in der Vision steht>“ — <warum die Seite ihm widerspricht>".`,
    `Ist alles, was die Seite${a.change ? " an Änderung" : ""} verlangt, schon gebaut, schreibe`,
    `ebenfalls keines und antworte mit einer Zeile "${ALREADY_BUILT_MARKER} <wo es gebaut ist>".`,
    ``,
    `Ändere NICHTS unter ${GUIDE_DIR}/ — die Seite und ihr Status gehören dem Betreiber.`,
    `Ändere sonst nichts in diesem Repo, keinen Code. Committe/pushe NICHT selbst.`,
    `Arbeite vollständig autonom; frage nichts.`,
  ];
  return lines.join("\n");
}

/** Ein Satz zum Vergleichen: ohne Groß/klein, Anführungszeichen, Leerraum-Varianten und Schlusspunkt. */
export function normalizeSentence(text: string): string {
  return text
    .toLowerCase()
    .replace(/[„“”"‚‘’'«»`*_]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.!?;:,\s]+$/, "")
    .trim();
}

/** Steht dieser Satz (sinngleich geschrieben) in einer dieser Zeilen? */
export function mentions(lines: string[], sentence: string): boolean {
  const want = normalizeSentence(sentence);
  if (!want) return true;
  return lines.some((l) => normalizeSentence(l).includes(want));
}

/** Hängt Zeilen an das Ende eines Abschnitts — oder legt ihn an, wenn es ihn nicht gibt. */
export function appendToSection(
  md: string,
  heading: RegExp,
  title: string,
  add: string[],
  /** Vor welchem Abschnitt ein neuer eingefügt wird; ohne: ans Ende. */
  before?: RegExp,
): string {
  if (add.length === 0) return md;
  const lines = md.replace(/\s*$/, "").split(/\r?\n/);
  const start = lines.findIndex((l) => heading.test(l.trim()));
  if (start < 0) {
    const at = before ? lines.findIndex((l) => before.test(l.trim())) : -1;
    const block = [`# ${title}`, "", ...add, ""];
    if (at < 0) return `${[...lines, "", ...block].join("\n").replace(/\s*$/, "")}\n`;
    lines.splice(at, 0, ...block);
    return `${lines.join("\n")}\n`;
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#\s/.test(lines[i])) {
      end = i;
      break;
    }
  }
  let last = end;
  while (last > start + 1 && lines[last - 1].trim() === "") last -= 1;
  const tail = end < lines.length ? [""] : [];
  lines.splice(last, end - last, ...add, ...tail);
  return `${lines.join("\n")}\n`;
}

/** Wörter eines Texts, die etwas tragen (ab vier Buchstaben). */
function words(text: string): Set<string> {
  return new Set(
    normalizeSentence(text)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 4),
  );
}

/** Das Requirement, das am meisten mit dem Satz gemein hat — bei Gleichstand das erste. */
export function bestMatch(reqs: Written[], sentence: string): number {
  const want = words(sentence);
  let best = 0;
  let score = -1;
  reqs.forEach((r, i) => {
    const have = words(r.content);
    let n = 0;
    for (const w of want) if (have.has(w)) n += 1;
    if (n > score) {
      score = n;
      best = i;
    }
  });
  return best;
}

/** Was aus der Seite in den Requirements landen muss — beim Erstbau alles, bei einer Änderung das Neue. */
export type PageScope = {
  rules: string[];
  examples: string[];
  notIntended: string[];
  /** "## Technisch": gilt für JEDES Requirement der Seite, auch bei einer Änderung. */
  technical: string[];
  /** Die Attrappen als Pfade im Repo, z.B. guide/bestellen/screens/karte.html. */
  screens: string[];
  /** "## Immer gilt": Sätze, die nie verletzt werden dürfen. */
  always: string[];
  /**
   * Woraus der Worker ein fehlendes Negativ-Kriterium ableitet (bug-055) —
   * immer von der ganzen Seite, auch bei einer Änderung: Auch ein neues
   * Requirement darf eine alte Grenze nicht überbauen. Ohne: rules,
   * notIntended und always von oben.
   */
  negatives?: NegativeSources;
};

/** Die Sätze der Seite, aus denen ein Negativ-Kriterium entstehen kann. */
export type NegativeSources = { rules: string[]; notIntended: string[]; always: string[] };

/** Die Quellen für Negativ-Kriterien aus der ganzen Seite. */
export function negativeSources(page: string): NegativeSources {
  return {
    rules: pageItems(page, PAGE_SECTIONS.rules),
    notIntended: pageItems(page, PAGE_SECTIONS.notIntended),
    always: pageItems(page, PAGE_SECTIONS.always),
  };
}

/** Alles von der Seite, für einen Erstbau. */
export function fullScope(page: string, screens: string[] = []): PageScope {
  return {
    rules: pageItems(page, PAGE_SECTIONS.rules),
    examples: pageItems(page, PAGE_SECTIONS.examples),
    notIntended: pageItems(page, PAGE_SECTIONS.notIntended),
    technical: pageItems(page, PAGE_SECTIONS.technical),
    screens,
    always: pageItems(page, PAGE_SECTIONS.always),
    negatives: negativeSources(page),
  };
}

/** Sagt diese Zeile, dass einer Attrappe eng zu folgen ist? */
export function saysFollowClosely(line: string): boolean {
  return /eng\s+(zu\s+)?folgen|follow\s+closely/i.test(line);
}

/** Die Zeile, mit der der Worker eine Attrappe in ein Requirement schreibt. */
export function screenLine(screen: string): string {
  return `- Bildschirm-Attrappe \`${screen}\` — ihr ist eng zu folgen.`;
}

/** Das Kriterium, mit dem der Worker einen Satz aus "Immer gilt" festhält. */
export function alwaysCriterion(sentence: string): string {
  return `- [ ] Gegeben ein beliebiger Ablauf dieser Seite, wenn er durchläuft, dann passiert NICHT, dass gegen „${sentence}“ verstoßen wird.`;
}

/** Beschreibt diese Regel eine Grenze — etwas, das gesperrt ist, nur, nie, kein oder nicht? */
export function isBoundary(sentence: string): boolean {
  return /(^|[^\p{L}])(gesperrt\p{L}*|nur|nie|niemals|kein\p{L}*|nicht|ohne)(?=$|[^\p{L}])/iu.test(sentence);
}

/** Das Negativ-Kriterium aus einer Regel, die eine Grenze beschreibt. */
export function ruleNegativeCriterion(rule: string): string {
  return `- [ ] Gegeben die Regel aus dem Handbuch „${rule}“, wenn dieser Ablauf an ihre Grenze kommt, dann passiert NICHT, dass die App über diese Grenze hinausgeht.`;
}

/** Das Negativ-Kriterium aus einem Satz unter "Bewusst nicht". */
export function notIntendedCriterion(sentence: string): string {
  return `- [ ] Gegeben das Handbuch schließt aus: „${sentence}“, wenn dieser Ablauf gebaut ist, dann passiert NICHT, dass die App das dennoch anbietet.`;
}

/** Wie viele tragende Wörter zwei Texte teilen. */
function overlap(a: string, b: string): number {
  const have = words(b);
  let n = 0;
  for (const w of words(a)) if (have.has(w)) n += 1;
  return n;
}

/** Der Satz, der am meisten mit dem Text teilt — bei Gleichstand der erste; null ohne Sätze. */
function closest(sentences: string[], text: string): { sentence: string; score: number } | null {
  let best: { sentence: string; score: number } | null = null;
  for (const sentence of sentences) {
    const score = overlap(sentence, text);
    if (!best || score > best.score) best = { sentence, score };
  }
  return best;
}

/**
 * Das Negativ-Kriterium für ein Requirement, das keines hat (bug-055), aus
 * dem, was auf der Seite ohnehin steht — in dieser Reihenfolge:
 *
 *  1. eine Regel, die dieses Requirement betrifft (teilt Wörter mit ihm)
 *     und eine Grenze beschreibt;
 *  2. sonst ein Satz unter "Bewusst nicht";
 *  3. sonst ein Satz unter "Immer gilt".
 *
 * Null, wenn die Seite nichts davon hergibt — dann bleibt die Pflicht
 * unerfüllt und die Prüfung hält die Seite an.
 */
export function deriveNegative(requirement: string, sources: NegativeSources): string | null {
  const rule = closest(sources.rules.filter(isBoundary), requirement);
  if (rule && rule.score > 0) return ruleNegativeCriterion(rule.sentence);
  const not = closest(sources.notIntended, requirement);
  if (not) return notIntendedCriterion(not.sentence);
  const always = closest(sources.always, requirement);
  if (always) return alwaysCriterion(always.sentence);
  return null;
}

/**
 * Was die Seite verlangt, ohne sich auf Claude zu verlassen. Claude soll es
 * selbst richtig machen (der Prompt sagt wie); fehlt danach etwas, ergänzt
 * der Worker es — an der Stelle, die die req-077 dafür nennt:
 *
 *  - Eine Regel, die in KEINEM Requirement steht, kommt in jedes: welchen
 *    Punkten sie gilt, kann der Worker nicht wissen, und in einem fehlen
 *    darf sie nicht (AC5).
 *  - Ein Beispiel wird Abnahmekriterium, mit seinem Wortlaut und damit
 *    seinen Werten, in dem Requirement, das am meisten mit ihm teilt (AC6).
 *  - "Bewusst nicht" steht im Out of Scope mindestens eines Requirements (AC7).
 *  - "Technisch" steht in den Constraints JEDES Requirements (AC8).
 *  - Jede Attrappe nennt mindestens ein Requirement, mit "eng zu folgen" (AC9).
 *  - Jeder Satz aus "Immer gilt" ist ein Kriterium "dann passiert NICHT" (AC10).
 *  - Jedes Requirement hat ein Kriterium "dann passiert NICHT" — fehlt es,
 *    leitet der Worker es aus der Seite ab (deriveNegative, bug-055).
 */
export function applyPage(reqs: Written[], scope: PageScope): Written[] {
  const out = reqs.map((r) => ({ ...r }));
  const all = () => out.flatMap((r) => r.content.split(/\r?\n/));

  for (const rule of scope.rules) {
    if (mentions(all(), rule)) continue;
    for (const r of out) {
      r.content = appendToSection(r.content, CONSTRAINTS_HEADING, "Constraints", [
        `- Regel aus dem Handbuch: „${rule}“`,
      ], OUT_OF_SCOPE_HEADING);
    }
  }

  for (const example of scope.examples) {
    if (mentions(out.flatMap((r) => criteriaTexts(r.content)), example)) continue;
    const i = bestMatch(out, example);
    out[i].content = appendToSection(out[i].content, CRITERIA_HEADING, "Abnahmekriterien", [
      `- [ ] Beispiel aus dem Handbuch, mit genau diesen Werten: „${example}“`,
    ]);
  }

  for (const not of scope.notIntended) {
    if (mentions(out.flatMap((r) => sectionBody(r.content, OUT_OF_SCOPE_HEADING) ?? []), not)) continue;
    const i = bestMatch(out, not);
    out[i].content = appendToSection(out[i].content, OUT_OF_SCOPE_HEADING, "Out of Scope", [`- ${not}`]);
  }

  for (const r of out) {
    const have = sectionBody(r.content, CONSTRAINTS_HEADING) ?? [];
    const missing = scope.technical.filter((t) => !mentions(have, t));
    r.content = appendToSection(
      r.content,
      CONSTRAINTS_HEADING,
      "Constraints",
      missing.map((t) => `- ${t}`),
      OUT_OF_SCOPE_HEADING,
    );
  }

  for (const screen of scope.screens) {
    const lines = out.map((r) => r.content.split(/\r?\n/).filter((l) => l.includes(screen)));
    if (lines.some((ls) => ls.some(saysFollowClosely))) continue;
    const named = lines.findIndex((ls) => ls.length > 0);
    const name = screen.split("/").pop()?.replace(/\.html?$/i, "") ?? screen;
    const i = named >= 0 ? named : bestMatch(out, name.replace(/-/g, " "));
    out[i].content = appendToSection(
      out[i].content,
      CONSTRAINTS_HEADING,
      "Constraints",
      [screenLine(screen)],
      OUT_OF_SCOPE_HEADING,
    );
  }

  for (const sentence of scope.always) {
    const negatives = out.flatMap((r) => criteriaTexts(r.content)).filter(isNegativeCriterion);
    if (mentions(negatives, sentence)) continue;
    const i = bestMatch(out, sentence);
    out[i].content = appendToSection(out[i].content, CRITERIA_HEADING, "Abnahmekriterien", [
      alwaysCriterion(sentence),
    ]);
  }

  // bug-055: Welche Regel ein Requirement betrifft, sagt das, was Claude
  // geschrieben hat — nicht die Regeln, die der Worker oben in jedes kopiert.
  const sources = scope.negatives ?? {
    rules: scope.rules,
    notIntended: scope.notIntended,
    always: scope.always,
  };
  out.forEach((r, i) => {
    if (criteriaTexts(r.content).some(isNegativeCriterion)) return;
    const criterion = deriveNegative(reqs[i].content, sources);
    if (!criterion) return;
    r.content = appendToSection(r.content, CRITERIA_HEADING, "Abnahmekriterien", [criterion]);
  });
  return out;
}

/** Die `## `-Abschnitte einer Seite mit ihren Einträgen, in Reihenfolge. */
export function pageSections(md: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const line of md.split(/\r?\n/)) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m && !out.has(m[1])) out.set(m[1], pageItems(md, m[1]));
  }
  return out;
}

/** Was sich zwischen zwei Fassungen einer Seite geändert hat. */
export type PageChange = {
  added: Map<string, string[]>;
  removed: Map<string, string[]>;
  /** Wie viele Aussagen sich geändert haben — eine umformulierte zählt einmal. */
  count: number;
};

/**
 * Der Unterschied zweier Fassungen, je Abschnitt: was dazukam, was wegfiel.
 * Eine umformulierte Aussage ist eine weggefallene und eine neue — sie zählt
 * einmal, darum je Abschnitt das Größere von beidem.
 */
export function pageChange(oldPage: string, newPage: string): PageChange {
  const before = pageSections(oldPage);
  const after = pageSections(newPage);
  const added = new Map<string, string[]>();
  const removed = new Map<string, string[]>();
  let count = 0;
  for (const heading of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(heading) ?? [];
    const is = after.get(heading) ?? [];
    const wasSet = new Set(was.map(normalizeSentence));
    const isSet = new Set(is.map(normalizeSentence));
    const plus = is.filter((x) => !wasSet.has(normalizeSentence(x)));
    const minus = was.filter((x) => !isSet.has(normalizeSentence(x)));
    if (plus.length) added.set(heading, plus);
    if (minus.length) removed.set(heading, minus);
    count += Math.max(plus.length, minus.length);
  }
  return { added, removed, count };
}

/** Die Änderung als Zeilen für den Prompt: "+ Regeln: …" / "− Regeln: …". */
export function changeStatements(change: PageChange, changedScreens: string[] = []): string[] {
  const out: string[] = [];
  for (const [heading, items] of change.removed) for (const x of items) out.push(`− ${heading}: ${x}`);
  for (const [heading, items] of change.added) for (const x of items) out.push(`+ ${heading}: ${x}`);
  for (const screen of changedScreens) out.push(`~ Attrappe geändert oder neu: ${screen}`);
  return out;
}

/**
 * Was bei einer Änderung in den Requirements landen muss: das Neue — außer
 * "Technisch", das gilt für jedes Requirement der Seite, also auch für das
 * neue.
 */
export function changeScope(change: PageChange, page: string, changedScreens: string[]): PageScope {
  const of = (section: string) => change.added.get(section) ?? [];
  return {
    rules: of(PAGE_SECTIONS.rules),
    examples: of(PAGE_SECTIONS.examples),
    notIntended: of(PAGE_SECTIONS.notIntended),
    technical: pageItems(page, PAGE_SECTIONS.technical),
    screens: changedScreens,
    always: of(PAGE_SECTIONS.always),
    negatives: negativeSources(page),
  };
}

/**
 * Passt die Zahl der Requirements zum Auftrag? Ein Erstbau ergibt eines je
 * Punkt unter "So funktioniert es" (AC1); eine Änderung höchstens eines je
 * geänderter Aussage, mindestens aber eines erlaubt (AC11). Null, wenn ja.
 */
export function countProblem(n: number, expected: { points: number } | { limit: number }): string | null {
  if ("points" in expected) {
    if (expected.points > 0 && n !== expected.points) {
      return `${n} Requirements für ${expected.points} Punkte unter "${PAGE_SECTIONS.how}" — verlangt ist eines je Punkt`;
    }
    return null;
  }
  const limit = Math.max(1, expected.limit);
  return n > limit
    ? `${n} Requirements für ${expected.limit} geänderte Aussage${expected.limit === 1 ? "" : "n"} — verlangt ist eines je Änderung`
    : null;
}
