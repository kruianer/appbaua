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

// Wie viele Läufe dieser Task je Repo und Woche bzw. Tag bekommt, steht seit
// req-065 in den Einstellungen (business-requirements-pace.ts) — nicht mehr hier.

/** Die Frontmatter-Felder, an denen ein Entwurf seine Herkunft trägt (AC3). */
export const BR_KEY_FIELD = "business_requirement";
export const BR_DOC_FIELD = "business_requirements_dokument";

/** Die Ordner unter delivery/requirements/, in denen ein Entwurf liegen kann. */
export const REQUIREMENT_FOLDERS = ["draft", "ready", "in-progress", "done", "failed"].map(
  (f) => `${REQUIREMENTS_DIR}/${f}`,
);

export type BusinessRequirement = {
  /**
   * Dateiname des Dokuments in BUSINESS_REQUIREMENTS_DIR — oder, bei einem
   * Business Requirement als eigener Datei (req-070), deren Dateiname.
   */
  doc: string;
  /**
   * Nur bei einem Business Requirement als eigener Datei (req-070): ihr
   * Dateiname in den Postfächern. Fehlt bei einem Abschnitt eines
   * Sammeldokuments.
   */
  file?: string;
  /** Die Kennung im Dokument — oder, ohne Kennung, die Überschrift. */
  key: string;
  /** Die Überschrift, wie sie im Dokument steht. */
  heading: string;
  /** Der ganze Abschnitt, Überschrift eingeschlossen. */
  text: string;
  /**
   * req-071: der Wert von `schicht` im Frontmatter, wie er dort steht — null,
   * wenn das Feld fehlt. Nur bei eigenen Dateien; ein Abschnitt eines
   * Sammeldokuments hat keine Schicht.
   */
  schicht?: string | null;
};

// req-071: Jedes Business Requirement nennt seine Schicht. Der Worker nimmt sie
// in dieser Reihenfolge — was vor allem anderen stehen muss, zuerst.

/** Die Schichten in der Reihenfolge, in der der Worker sie verarbeitet. */
export const BR_LAYERS = ["fundament", "stammdaten", "grundobjekt", "funktion"] as const;
export type BrLayer = (typeof BR_LAYERS)[number];

/** Ist das eine der vier Schichten? */
export function isBrLayer(value: string | null | undefined): value is BrLayer {
  return !!value && (BR_LAYERS as readonly string[]).includes(value);
}

/** Rang einer Schicht: 0 für fundament … 3 für funktion, 4 ohne/unbekannt (zuletzt). */
export function layerRank(schicht: string | null | undefined): number {
  return isBrLayer(schicht) ? BR_LAYERS.indexOf(schicht) : BR_LAYERS.length;
}

/**
 * Business Requirements in Schicht-Reihenfolge; innerhalb einer Schicht (und
 * unter denen ohne gültige Schicht) bleibt die Reihenfolge, wie sie kam — bei
 * Dateien eines Postfachs also nach Dateiname.
 */
export function byLayer<T extends { schicht?: string | null }>(brs: T[]): T[] {
  return brs
    .map((br, i) => ({ br, i }))
    .sort((a, b) => layerRank(a.br.schicht) - layerRank(b.br.schicht) || a.i - b.i)
    .map((x) => x.br);
}

/**
 * Was an der Schicht einer Datei nicht stimmt — für den Verlauf. null, wenn sie
 * eine der vier nennt (oder es ein Abschnitt eines Sammeldokuments ist, der nie
 * eine hat).
 */
export function layerNote(br: BusinessRequirement): string | null {
  if (!br.file || isBrLayer(br.schicht)) return null;
  if (br.schicht == null) return `${br.file} hat keine Schicht — zuletzt verarbeitet`;
  return `${br.file} nennt die unbekannte Schicht "${br.schicht}" — wie ohne Schicht behandelt, zuletzt verarbeitet`;
}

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

// req-070: ein Business Requirement je Datei, in Postfächern wie die
// Requirements. Der Ordner IST der Verarbeitungsstand — nicht eine Ableitung
// aus den Entwürfen. Geht ein Entwurf verloren, bleibt die Datei, wo sie ist.

/** Die Postfächer der Business Requirements als eigene Dateien (req-070). */
export const BR_FOLDERS = {
  /** noch nicht fertig geschrieben; der Worker rührt es nicht an */
  draft: `${BUSINESS_REQUIREMENTS_DIR}/draft`,
  /** fertig; daraus soll ein Entwurf werden */
  ready: `${BUSINESS_REQUIREMENTS_DIR}/ready`,
  /**
   * req-072: `baut_auf` ist geprüft — jede Grundlage ist mindestens geplant.
   * Gefüllt vom Task "Abhängigkeiten"; hier nimmt der Planer (req-073) sie.
   */
  planning: `${BUSINESS_REQUIREMENTS_DIR}/planning`,
  /** wird gerade verarbeitet — oder ein Lauf brach dabei ab */
  inProgress: `${BUSINESS_REQUIREMENTS_DIR}/in-progress`,
  /** ein Entwurf ist daraus entstanden (oder es ist schon gebaut) */
  done: `${BUSINESS_REQUIREMENTS_DIR}/done`,
  /** die Verarbeitung ist gescheitert; der Grund steht im Verlauf */
  failed: `${BUSINESS_REQUIREMENTS_DIR}/failed`,
} as const;

/** Die .md-Dateien eines Postfachs in fester Reihenfolge (nach Dateiname). */
export function businessRequirementFiles(files: string[]): string[] {
  return files
    .filter((f) => f.toLowerCase().endsWith(".md"))
    .filter((f) => f.toLowerCase() !== BUSINESS_REQUIREMENTS_README.toLowerCase())
    .sort();
}

/** Der Teil einer .md nach dem Frontmatter. */
function withoutFrontmatter(md: string): string {
  return md.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "");
}

/**
 * Ein Business Requirement als eigene Datei lesen (req-070). Die Kennung steht
 * im Frontmatter (`id`); fehlt sie, gilt die Kennung der ersten Überschrift,
 * zuletzt der Dateiname. Der Text ist alles nach dem Frontmatter, unverändert.
 */
export function parseBusinessRequirementFile(file: string, md: string): BusinessRequirement {
  const text = withoutFrontmatter(md).trim();
  const first = headingsOf(text.split("\n"))[0];
  const key = frontmatterValue(md, "id") ?? first?.id ?? file.replace(/\.md$/i, "");
  const heading = frontmatterValue(md, "titel") ?? first?.text ?? key;
  return { doc: file, file, key, heading, text, schicht: frontmatterValue(md, "schicht") };
}

/** Wo ein BR nach seiner Verarbeitung liegt — der Pfad, den der Entwurf nennt. */
export function businessRequirementPath(br: BusinessRequirement): string {
  return br.file ? `${BR_FOLDERS.done}/${br.file}` : `${BUSINESS_REQUIREMENTS_DIR}/${br.doc}`;
}

/** Ein Wort für den Dateinamen: klein, ohne Umlaute und Sonderzeichen. */
export function slugOf(s: string, max = 60): string {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max) || "br"
  );
}

/**
 * Der Dateiname eines Business Requirements als eigener Datei (req-070): die
 * Kennung unverändert vorn, dann der Titel als Slug — `EVT-09-drinks-hinzufuegen.md`.
 */
export function businessRequirementFileName(key: string, heading: string): string {
  const id = key.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "BR";
  const rest = heading.startsWith(key) ? heading.slice(key.length) : heading;
  const title = slugOf(rest, 50).replace(/-+$/, "") || "br";
  return title === "br" ? `${id}.md` : `${id}-${title}.md`;
}

/** req-071: Schicht und Abhängigkeiten eines Business Requirements. */
export type BrLayering = { schicht: string; baut_auf: string[] };

/** Die Frontmatter-Zeile `baut_auf: [...]` — eine Liste, auch wenn sie leer ist. */
export function bautAufLine(ids: string[]): string {
  return `baut_auf: [${ids.map((id) => JSON.stringify(id)).join(", ")}]`;
}

/**
 * Der Inhalt einer Business-Requirement-Datei: Frontmatter mit Kennung und
 * Titel, darunter der Text unverändert. `herkunft` nennt das Sammeldokument,
 * aus dem die Datei beim Aufteilen entstand; `layering` Schicht und
 * `baut_auf` (req-071).
 */
export function businessRequirementFileContent(
  br: { key: string; heading: string; text: string },
  herkunft?: string,
  layering?: BrLayering,
): string {
  const head = ["---", `id: ${JSON.stringify(br.key)}`, `titel: ${JSON.stringify(br.heading)}`];
  if (layering) head.push(`schicht: ${layering.schicht}`, bautAufLine(layering.baut_auf));
  if (herkunft) head.push(`herkunft: ${JSON.stringify(herkunft)}`);
  head.push("---", "");
  return `${head.join("\n")}\n${br.text}\n`;
}

/** Die Zeilen des Frontmatters, oder null ohne Frontmatter. */
function frontmatterLines(md: string): string[] | null {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return m ? m[1].split(/\r?\n/) : null;
}

/** Ein Listeneintrag ohne Anführungszeichen. */
function unquote(s: string): string {
  const t = s.trim();
  if (/^".*"$/.test(t)) {
    try {
      return JSON.parse(t);
    } catch {
      return t.slice(1, -1);
    }
  }
  if (/^'.*'$/.test(t)) return t.slice(1, -1).replace(/''/g, "'");
  return t;
}

/**
 * req-071: worauf ein Business Requirement aufbaut — die Kennungen aus
 * `baut_auf`. `[]`, wenn es auf nichts aufbaut; null, wenn das Feld fehlt
 * ("noch nicht gefragt"). Liest `[A, "B"]` ebenso wie eine YAML-Liste mit `- A`.
 */
export function bautAufOf(md: string): string[] | null {
  const lines = frontmatterLines(md);
  if (!lines) return null;
  const at = lines.findIndex((l) => /^baut_auf\s*:/.test(l));
  if (at < 0) return null;
  const raw = lines[at].replace(/^baut_auf\s*:/, "").trim();
  if (raw.startsWith("[")) {
    const inner = raw.replace(/^\[/, "").replace(/\]\s*$/, "");
    return inner.split(",").map(unquote).filter(Boolean);
  }
  if (raw) return [unquote(raw)];
  const out: string[] = [];
  for (const l of lines.slice(at + 1)) {
    const item = l.match(/^\s+-\s*(.*)$/);
    if (!item) break;
    if (unquote(item[1])) out.push(unquote(item[1]));
  }
  return out;
}

/**
 * req-072: nur `baut_auf` setzen (ersetzen oder nach Schicht, Titel bzw.
 * Kennung einfügen). Die Schicht und alles andere bleiben, wie sie waren.
 */
export function withBautAuf(md: string, ids: string[]): string {
  const m = md.match(/^---(\r?\n)([\s\S]*?)\r?\n---/);
  if (!m) return `---\n${bautAufLine(ids)}\n---\n\n${md}`;
  const nl = m[1];
  const lines = m[2].split(/\r?\n/);
  const kept: string[] = [];
  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^baut_auf\s*:/.test(lines[i])) {
      while (i + 1 < lines.length && /^\s+-/.test(lines[i + 1])) i++;
      at = kept.length;
      continue;
    }
    kept.push(lines[i]);
  }
  if (at < 0) {
    const anchor = ["schicht", "titel", "id"]
      .map((f) => kept.findIndex((l) => new RegExp(`^${f}\\s*:`).test(l)))
      .find((i) => i >= 0);
    at = anchor === undefined ? kept.length : anchor + 1;
  }
  kept.splice(at, 0, bautAufLine(ids));
  return `---${nl}${kept.join(nl)}${nl}---${md.slice(m[0].length)}`;
}

/**
 * req-071: Schicht und `baut_auf` ins Frontmatter einer Datei schreiben
 * (ersetzen oder nach dem Titel einfügen). Alles andere — übrige Felder und der
 * ganze Text darunter — bleibt Zeichen für Zeichen, wie es war.
 */
export function withLayering(md: string, layering: BrLayering): string {
  const m = md.match(/^---(\r?\n)([\s\S]*?)\r?\n---/);
  if (!m) {
    return `---\nschicht: ${layering.schicht}\n${bautAufLine(layering.baut_auf)}\n---\n\n${md}`;
  }
  const nl = m[1];
  const lines = m[2].split(/\r?\n/);
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^schicht\s*:/.test(lines[i])) continue;
    if (/^baut_auf\s*:/.test(lines[i])) {
      while (i + 1 < lines.length && /^\s+-/.test(lines[i + 1])) i++;
      continue;
    }
    kept.push(lines[i]);
  }
  const after = kept.findIndex((l) => /^titel\s*:/.test(l));
  const anchor = after >= 0 ? after : kept.findIndex((l) => /^id\s*:/.test(l));
  kept.splice(anchor + 1, 0, `schicht: ${layering.schicht}`, bautAufLine(layering.baut_auf));
  return `---${nl}${kept.join(nl)}${nl}---${md.slice(m[0].length)}`;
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
  const seen = new Set<string>();
  return businessRequirementSections(doc, md).filter((br) => {
    if (seen.has(br.key)) return false;
    seen.add(br.key);
    return true;
  });
}

/**
 * Alle BR-Abschnitte eines Dokuments, auch doppelte Schlüssel. Fürs Aufteilen
 * (req-070): Dort darf keine Anforderung still verschwinden, also müssen
 * Dubletten sichtbar sein, statt übergangen zu werden.
 */
export function businessRequirementSections(doc: string, md: string): BusinessRequirement[] {
  const lines = md.split("\n");
  const all = headingsOf(lines);
  const brs = brHeadings(all);
  const brLines = new Set(brs.map((h) => h.line));
  return brs.map((h) => {
    const end =
      all.find((o) => o.line > h.line && (brLines.has(o.line) || o.level <= h.level))?.line ??
      lines.length;
    return {
      doc,
      key: h.id ?? h.text,
      heading: h.text,
      text: lines.slice(h.line, end).join("\n").trim(),
    };
  });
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
  const docPath = businessRequirementPath(br);
  let out = setFrontmatterValue(md, BR_DOC_FIELD, br.doc);
  out = setFrontmatterValue(out, BR_KEY_FIELD, br.key);
  const body = out.replace(/^---\r?\n[\s\S]*?\r?\n---/, "");
  if (body.includes(br.key) && body.includes(docPath)) return out;
  return `${out.replace(/\s*$/, "")}\n\n# Herkunft\n\nBusiness Requirement "${br.key}" aus \`${docPath}\`.\n`;
}

/** Dateiname der Schon-gebaut-Notiz eines BR. */
export function alreadyBuiltPath(br: BusinessRequirement): string {
  const slug = (s: string) => slugOf(s);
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
