import { criteriaOf } from "./acceptance-criteria";
import { REQUIREMENTS_DIR } from "./task-source";

// req-060: aus einem Business-Requirements-Dokument entstehen
// Requirement-Entwürfe.
//
// Der Betreiber legt ein Dokument mit vielen Business Requirements (BRs) nach
// delivery/business-requirements/. Der Worker zerlegt es selbst — ohne Claude —
// in einzelne BRs, nimmt pro Lauf die nächsten zehn offenen und lässt Claude
// für jedes einen Entwurf nach delivery/requirements/draft/ schreiben.
//
// Was offen ist, ergibt sich AUSSCHLIESSLICH aus dem Repo: Jeder Entwurf trägt
// im Frontmatter, aus welchem Dokument und welchem BR er stammt. Ein BR, zu dem
// irgendwo unter delivery/requirements/ ein Entwurf mit dieser Herkunft liegt,
// ist bearbeitet. Kein Zähler — ein Lauf, der nach vier Entwürfen abbricht,
// hinterlässt genau vier bearbeitete BRs, und ein gelöschter Entwurf macht sein
// BR wieder offen.
//
// Annahme (sichtbar, weil das Requirement es offen lässt): Ein Entwurf, den der
// Betreiber nach ready/ freigibt oder der danach umgesetzt in done/ liegt, ist
// nicht "von Hand verschoben" im Sinne der Constraints — sonst würde jede
// Freigabe das BR wieder öffnen. Gezählt wird deshalb über alle Unterordner von
// delivery/requirements/; erst ein Entwurf, der dort ganz verschwindet, gibt
// sein BR wieder frei.

/** Wohin der Betreiber seine Business-Requirements-Dokumente legt. */
export const BUSINESS_REQUIREMENTS_DIR = "delivery/business-requirements";

/** Die Beschreibung des Ordners — kein Dokument, auch wenn sie .md heißt. */
export const BUSINESS_REQUIREMENTS_README = "README.md";

/**
 * Wo der Worker festhält, dass ein BR schon gebaut ist (AC9). Dafür entsteht
 * kein Entwurf — aber ohne eine Spur im Repo gälte das BR beim nächsten Lauf
 * wieder als offen und würde endlos neu geprüft. Löscht der Betreiber die
 * Notiz, ist das BR wieder offen, genau wie bei einem gelöschten Entwurf.
 */
export const ALREADY_BUILT_DIR = `${BUSINESS_REQUIREMENTS_DIR}/schon-gebaut`;

/** Wie viele BRs ein Lauf höchstens bearbeitet (Constraint: 10). */
export const BUSINESS_REQUIREMENTS_PER_RUN = 10;

/**
 * Wie viele erfolgreiche Läufe dieser Task je Repo und Woche hat — sein eigenes
 * Wochenkontingent, getrennt vom Wochenbudget für Bugs und Requirements
 * (req-044). Zusammen mit "höchstens einmal am Tag" heißt das: höchstens 50
 * Entwürfe pro Woche und Repo; ein Dokument mit 208 BRs ist in gut vier Wochen
 * durch, ohne an einem einzigen Tag die übrigen Repos zu verdrängen.
 */
export const BUSINESS_REQUIREMENTS_WEEKLY_RUNS = 5;

/** Die Frontmatter-Felder, an denen ein Entwurf seine Herkunft trägt (AC3). */
export const BR_KEY_FIELD = "business_requirement";
export const BR_DOC_FIELD = "business_requirements_dokument";

/** Die Ordner unter delivery/requirements/, in denen ein Entwurf liegen kann. */
export const REQUIREMENT_FOLDERS = ["draft", "ready", "in-progress", "done", "failed"].map(
  (f) => `${REQUIREMENTS_DIR}/${f}`,
);

export type BusinessRequirement = {
  /** Dateiname des Dokuments in BUSINESS_REQUIREMENTS_DIR. */
  doc: string;
  /** Die Kennung im Dokument — oder, ohne Kennung, die Überschrift. */
  key: string;
  /** Die Überschrift, wie sie im Dokument steht. */
  heading: string;
  /** Der ganze Abschnitt, Überschrift eingeschlossen. */
  text: string;
};

/**
 * Die Dokumente in fester Reihenfolge (AC15): nach Dateiname. Die README des
 * Ordners ist keines, Unterordner (schon-gebaut/) auch nicht.
 */
export function businessRequirementDocs(files: string[]): string[] {
  return files
    .filter((f) => f.toLowerCase().endsWith(".md"))
    .filter((f) => f.toLowerCase() !== BUSINESS_REQUIREMENTS_README.toLowerCase())
    .sort();
}

/**
 * Eine Kennung am Anfang einer Überschrift: Großbuchstaben, dann eine Nummer —
 * "BR-001", "BR 12", "FR-3.2", "REQ_7". "Kapitel 3" ist keine (klein
 * geschrieben), "1.2 Login" auch nicht (keine Buchstaben davor).
 */
const ID_AT_START = /^([A-Z][A-Z0-9]{0,9}[-_ ]?\d+(?:\.\d+)*)(?![\w.])/;

const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;

type Heading = { line: number; level: number; text: string; id: string | null };

/** Überschrift ohne Hervorhebung: "**BR-001** Login" → "BR-001 Login". */
function plain(text: string): string {
  return text
    .replace(/[*`[\]]/g, "")
    .replace(/(^|\s)_+|_+(?=\s|$)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function headingsOf(lines: string[]): Heading[] {
  const out: Heading[] = [];
  let inFence = false;
  lines.forEach((line, i) => {
    if (FENCE.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const m = line.match(HEADING);
    if (!m) return;
    const text = plain(m[2]);
    if (!text) return;
    const id = text.match(ID_AT_START);
    out.push({ line: i, level: m[1].length, text, id: id ? id[1] : null });
  });
  return out;
}

/**
 * Welche Überschriften BRs sind. Tragen welche eine Kennung, genau die — der
 * Rest ist Gliederung. Sonst die Ebene, die am häufigsten vorkommt (bei
 * Gleichstand die höhere, damit Unterabschnitte eines BR in ihm aufgehen);
 * die Titelzeile "# ..." zählt dabei nur, wenn es keine andere Ebene gibt.
 */
function brHeadings(all: Heading[]): Heading[] {
  const withId = all.filter((h) => h.id);
  if (withId.length > 0) return withId;
  const counts = new Map<number, number>();
  for (const h of all) counts.set(h.level, (counts.get(h.level) ?? 0) + 1);
  const levels = [...counts.keys()].filter((l) => l > 1 || counts.size === 1);
  if (levels.length === 0) return [];
  levels.sort((a, b) => counts.get(b)! - counts.get(a)! || a - b);
  return all.filter((h) => h.level === levels[0]);
}

/**
 * Die BRs eines Dokuments, in seiner Reihenfolge. Ein BR reicht von seiner
 * Überschrift bis zur nächsten BR-Überschrift oder zur nächsten Überschrift
 * derselben oder einer höheren Ebene — tiefer liegende Abschnitte gehören dazu.
 *
 * Doppelte Schlüssel werden nur einmal genommen: Zwei BRs, die sich nicht
 * unterscheiden lassen, könnten nie beide als bearbeitet gelten.
 */
export function parseBusinessRequirements(doc: string, md: string): BusinessRequirement[] {
  const lines = md.split("\n");
  const all = headingsOf(lines);
  const brs = brHeadings(all);
  const brLines = new Set(brs.map((h) => h.line));
  const seen = new Set<string>();
  const out: BusinessRequirement[] = [];
  for (const h of brs) {
    const end =
      all.find((o) => o.line > h.line && (brLines.has(o.line) || o.level <= h.level))?.line ??
      lines.length;
    const key = h.id ?? h.text;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      doc,
      key,
      heading: h.text,
      text: lines.slice(h.line, end).join("\n").trim(),
    });
  }
  return out;
}

/** Ein Wert aus dem Frontmatter einer .md, ohne Anführungszeichen — oder null. */
export function frontmatterValue(md: string, field: string): string | null {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+)\s*:\s*(.*)$/);
    if (!kv || kv[1] !== field) continue;
    const raw = kv[2].trim();
    if (/^".*"$/.test(raw)) {
      try {
        return JSON.parse(raw);
      } catch {
        return raw.slice(1, -1);
      }
    }
    if (/^'.*'$/.test(raw)) return raw.slice(1, -1).replace(/''/g, "'");
    return raw || null;
  }
  return null;
}

/** Ein Frontmatter-Feld setzen (ersetzen oder anhängen); ohne Frontmatter eines anlegen. */
export function setFrontmatterValue(md: string, field: string, value: string): string {
  const line = `${field}: ${JSON.stringify(value)}`;
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return `---\n${line}\n---\n\n${md.replace(/^\s+/, "")}`;
  const body = m[1].split(/\r?\n/);
  const at = body.findIndex((l) => new RegExp(`^${field}\\s*:`).test(l));
  if (at >= 0) body[at] = line;
  else body.push(line);
  return `---\n${body.join("\n")}\n---${md.slice(m[0].length)}`;
}

/** Der Schlüssel, unter dem ein BR als bearbeitet gilt. */
export function brId(doc: string, key: string): string {
  return `${doc}\u0000${key}`;
}

/** Aus welchem BR stammt diese .md (Entwurf oder Schon-gebaut-Notiz)? */
export function originOf(md: string): string | null {
  const doc = frontmatterValue(md, BR_DOC_FIELD);
  const key = frontmatterValue(md, BR_KEY_FIELD);
  return doc && key ? brId(doc, key) : null;
}

/** Die BRs, die noch keinen Entwurf (und keine Schon-gebaut-Notiz) haben, in Reihenfolge. */
export function openBusinessRequirements(
  all: BusinessRequirement[],
  processed: Set<string>,
): BusinessRequirement[] {
  return all.filter((br) => !processed.has(brId(br.doc, br.key)));
}

/** Hat der Entwurf Abnahmekriterien (AC2)? Ohne sie ist er kein Requirement. */
export function draftHasCriteria(md: string): boolean {
  return criteriaOf(md).length > 0;
}

/**
 * Der Entwurf mit seiner Herkunft (AC3): Frontmatter-Felder vom Worker gesetzt,
 * nicht Claudes Formulierung überlassen — an ihnen hängt der Fortschritt. Und
 * ein Abschnitt "# Herkunft", falls Claude das BR im Text nirgends nennt.
 */
export function withBusinessOrigin(md: string, br: BusinessRequirement): string {
  const docPath = `${BUSINESS_REQUIREMENTS_DIR}/${br.doc}`;
  let out = setFrontmatterValue(md, BR_DOC_FIELD, br.doc);
  out = setFrontmatterValue(out, BR_KEY_FIELD, br.key);
  const body = out.replace(/^---\r?\n[\s\S]*?\r?\n---/, "");
  if (body.includes(br.key) && body.includes(docPath)) return out;
  return `${out.replace(/\s*$/, "")}\n\n# Herkunft\n\nBusiness Requirement "${br.key}" aus \`${docPath}\`.\n`;
}

/** Dateiname der Schon-gebaut-Notiz eines BR. */
export function alreadyBuiltPath(br: BusinessRequirement): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "br";
  return `${ALREADY_BUILT_DIR}/${slug(br.doc.replace(/\.md$/i, ""))}--${slug(br.key)}.md`;
}

/** Inhalt der Schon-gebaut-Notiz (AC9). */
export function alreadyBuiltContent(br: BusinessRequirement, reason: string, date: string): string {
  return [
    "---",
    `${BR_DOC_FIELD}: ${JSON.stringify(br.doc)}`,
    `${BR_KEY_FIELD}: ${JSON.stringify(br.key)}`,
    `geprueft: ${date}`,
    "---",
    "",
    `# Schon gebaut: ${br.heading}`,
    "",
    `Für dieses Business Requirement ist kein Entwurf entstanden — es ist in`,
    `diesem Repo bereits gebaut.`,
    "",
    `Begründung: ${reason}`,
    "",
    `Löschst du diese Datei, gilt das Business Requirement wieder als offen.`,
    "",
  ].join("\n");
}

/** Kennzeile in Claudes Antwort: das BR ist bereits gebaut (AC9). */
export const BR_ALREADY_BUILT_MARKER = "SCHON GEBAUT:";
/** Kennzeile in Claudes Antwort: das BR widerspricht der Vision (AC10). */
export const BR_AGAINST_VISION_MARKER = "WIDERSPRUCH ZUR VISION:";

/** Die Begründung hinter einer Kennzeile in Claudes Antwort, oder null. */
export function markedReason(answer: string, marker: string): string | null {
  for (const line of answer.split("\n")) {
    const text = line.trim().replace(/^[*_`>\s-]+|[*_`]+$/g, "");
    if (text.toUpperCase().startsWith(marker)) {
      return text.slice(marker.length).replace(/^[*_`\s]+/, "").trim() || "ohne Begründung";
    }
  }
  return null;
}
