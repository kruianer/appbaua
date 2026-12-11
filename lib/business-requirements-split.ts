import { promises as fs } from "node:fs";
import path from "node:path";
import {
  ALREADY_BUILT_DIR,
  BR_FOLDERS,
  BUSINESS_REQUIREMENTS_DIR,
  REQUIREMENT_FOLDERS,
  brId,
  businessRequirementFileContent,
  businessRequirementFileName,
  businessRequirementSections,
  frontmatterValue,
  originOf,
  parseBusinessRequirementFile,
} from "./business-requirements";
import { countByLayer, readBusinessRequirementFiles } from "./business-requirements-files";
import {
  type LayeringMap,
  checkDistribution,
  checkLayeringMap,
  distributionLines,
} from "./business-requirements-layering";

// req-070: ein Sammeldokument einmalig in eine Datei je Business Requirement
// aufteilen. Bereits verarbeitete Anforderungen (es gibt einen Entwurf oder
// eine Schon-gebaut-Notiz mit dieser Herkunft) gehen nach done/, die offenen
// nach ready/, das Sammeldokument verschwindet.
//
// Der Text jeder Anforderung wird WÖRTLICH übernommen — genau der Abschnitt,
// den der Worker bisher an Claude gegeben hat. Kein Modell formuliert hier
// etwas: Das Aufteilen ist Code, damit nichts zusammengefasst oder dazuerfunden
// werden kann (AC10), und es zählt nach, dass keine Anforderung verloren geht
// oder doppelt entsteht (AC9).

/** Wohin, was im Dokument keine Anforderung ist (Einleitung, Glossar …). */
export const OVERVIEW_DIR = `${BUSINESS_REQUIREMENTS_DIR}/ueberblick`;

export type SplitFile = { folder: string; name: string; content: string };

export type SplitPlan = {
  doc: string;
  /** Anforderungen im Dokument — so, wie der Parser des Workers sie zählt. */
  total: number;
  files: SplitFile[];
  /** Was zwischen den Anforderungen stand, unverändert; null, wenn nichts. */
  overview: string | null;
  /** Was das Aufteilen verhindert. Leer = es darf geschrieben werden. */
  problems: string[];
  /**
   * req-071: ob jede Datei Schicht und `baut_auf` trägt. Ohne Schichten-Datei
   * lässt sich der Plan ansehen, aber nicht schreiben.
   */
  layered: boolean;
};

/** req-071: Schichten fürs Aufteilen — aus der Schichten-Datei des Skills. */
export type SplitLayering = {
  layering?: LayeringMap;
  /** Kennungen, die es außerhalb des Dokuments schon gibt (für `baut_auf`). */
  knownIds?: Set<string>;
  /** Der Betreiber hat bestätigt, dass eine Schicht leer bleiben darf. */
  leereSchichtOk?: boolean;
};

/** Der Text außerhalb aller Anforderungen, in Reihenfolge. */
function outsideSections(md: string, texts: string[]): string | null {
  const parts: string[] = [];
  let cursor = 0;
  for (const text of texts) {
    const at = md.indexOf(text, cursor);
    if (at < 0) continue;
    parts.push(md.slice(cursor, at));
    cursor = at + text.length;
  }
  parts.push(md.slice(cursor));
  const rest = parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join("\n\n");
  return rest || null;
}

/**
 * Was beim Aufteilen von `doc` entstünde. `processed` sind die Herkünfte
 * (brId) der schon verarbeiteten Anforderungen. Schreibt nichts.
 */
export function planSplit(
  doc: string,
  md: string,
  processed: Set<string>,
  opts: SplitLayering = {},
): SplitPlan {
  const sections = businessRequirementSections(doc, md);
  const problems: string[] = [];

  const count = new Map<string, number>();
  for (const s of sections) count.set(s.key, (count.get(s.key) ?? 0) + 1);
  for (const [key, n] of count) {
    if (n > 1) problems.push(`Kennung ${key} steht ${n}× im Dokument — erst klären, dann aufteilen`);
  }
  if (sections.length === 0) problems.push("keine Anforderung im Dokument gefunden");

  const files: SplitFile[] = sections.map((s) => {
    const folder = processed.has(brId(doc, s.key)) ? BR_FOLDERS.done : BR_FOLDERS.ready;
    return {
      folder,
      name: businessRequirementFileName(s.key, s.heading),
      content: businessRequirementFileContent(s, doc, opts.layering?.get(s.key)),
    };
  });

  // req-071 AC10: Beim Aufteilen hat jede Datei eine Schicht — keine bleibt leer.
  if (opts.layering) {
    const keys = sections.map((s) => s.key);
    const known = new Set([...(opts.knownIds ?? []), ...keys]);
    problems.push(...checkLayeringMap(keys, opts.layering, known));
    const counts = countByLayer(files);
    problems.push(...checkDistribution(counts, opts.leereSchichtOk));
  }

  // Nachzählen und Zurücklesen: genau so viele Dateien wie Anforderungen, jeder
  // Name einmal, und jede Datei liest der Worker mit derselben Kennung und
  // demselben Text, die im Dokument standen.
  const names = new Set(files.map((f) => f.name));
  if (names.size !== files.length) problems.push("zwei Anforderungen ergäben denselben Dateinamen");
  files.forEach((f, i) => {
    const back = parseBusinessRequirementFile(f.name, f.content);
    if (back.key !== sections[i].key || back.text !== sections[i].text) {
      problems.push(`${f.name}: liest sich nicht wie im Dokument zurück`);
    }
  });

  return {
    doc,
    total: sections.length,
    files,
    overview: outsideSections(md, sections.map((s) => s.text)),
    problems,
    layered: !!opts.layering,
  };
}

/** Die Herkünfte aller Entwürfe und Schon-gebaut-Notizen im Repo. */
export async function processedInRepo(repoDir: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (const folder of [...REQUIREMENT_FOLDERS, ALREADY_BUILT_DIR]) {
    const names = await fs.readdir(path.join(repoDir, folder)).catch(() => [] as string[]);
    for (const name of names.filter((n) => n.toLowerCase().endsWith(".md"))) {
      const md = await fs.readFile(path.join(repoDir, folder, name), "utf8").catch(() => null);
      const origin = md ? originOf(md) : null;
      if (origin) out.add(origin);
    }
  }
  return out;
}

/** Den Plan für ein Dokument im Repo aufstellen. */
export async function planSplitInRepo(
  repoDir: string,
  doc: string,
  opts: SplitLayering = {},
): Promise<SplitPlan> {
  const md = await fs.readFile(path.join(repoDir, BUSINESS_REQUIREMENTS_DIR, doc), "utf8");
  const existing = await readBusinessRequirementFiles(repoDir);
  const knownIds = new Set(
    existing.map((f) => frontmatterValue(f.content, "id")).filter((x): x is string => !!x),
  );
  const plan = planSplit(doc, md, await processedInRepo(repoDir), { ...opts, knownIds });
  for (const f of plan.files) {
    for (const folder of Object.values(BR_FOLDERS)) {
      const exists = await fs
        .stat(path.join(repoDir, folder, f.name))
        .then(() => true)
        .catch(() => false);
      if (exists) plan.problems.push(`${folder}/${f.name} gibt es schon`);
    }
  }
  return plan;
}

/**
 * Den Plan schreiben: die Dateien, den Überblick, und das Sammeldokument
 * entfernen. Verweigert, solange der Plan Probleme hat.
 */
export async function applySplit(repoDir: string, plan: SplitPlan): Promise<void> {
  if (plan.problems.length > 0) throw new Error(plan.problems.join("; "));
  if (!plan.layered) throw new Error("ohne Schichten wird nicht aufgeteilt (req-071) — --schichten <datei.json>");
  for (const f of plan.files) {
    await fs.mkdir(path.join(repoDir, f.folder), { recursive: true });
    await fs.writeFile(path.join(repoDir, f.folder, f.name), f.content);
  }
  if (plan.overview) {
    await fs.mkdir(path.join(repoDir, OVERVIEW_DIR), { recursive: true });
    await fs.writeFile(path.join(repoDir, OVERVIEW_DIR, plan.doc), `${plan.overview}\n`);
  }
  await fs.rm(path.join(repoDir, BUSINESS_REQUIREMENTS_DIR, plan.doc));
}

/** Die Zahlen für den Betreiber. */
export function splitSummary(plan: SplitPlan): string[] {
  const done = plan.files.filter((f) => f.folder === BR_FOLDERS.done).length;
  const ready = plan.files.filter((f) => f.folder === BR_FOLDERS.ready).length;
  return [
    `Anforderungen im Dokument: ${plan.total}`,
    `nach ${BR_FOLDERS.done}/: ${done}`,
    `nach ${BR_FOLDERS.ready}/: ${ready}`,
    `Summe: ${done + ready}${done + ready === plan.total ? " (stimmt)" : " (STIMMT NICHT)"}`,
    plan.overview ? `Überblick nach ${OVERVIEW_DIR}/${plan.doc}` : "kein Überblick (nur Anforderungen)",
    ...(plan.layered
      ? distributionLines(countByLayer(plan.files))
      : [`Kennungen: ${plan.files.map((f) => frontmatterValue(f.content, "id")).join(", ")}`]),
  ];
}
