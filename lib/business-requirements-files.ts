import { promises as fs } from "node:fs";
import path from "node:path";
import {
  BR_FOLDERS,
  BR_LAYERS,
  bautAufOf,
  businessRequirementFileName,
  isBrLayer,
  businessRequirementFiles,
  frontmatterValue,
  parseBusinessRequirementFile,
} from "./business-requirements";

// req-070: Business Requirements als eigene Dateien — die Prüfung, die die
// Skills (capture-business-requirements, Aufteilen eines Sammeldokuments)
// gegen den echten Parser des Workers laufen lassen, bevor sie etwas ablegen.
// Rein lesend; geschrieben wird nur beim Aufteilen
// (business-requirements-split.ts).

/** Die Postfächer in der Reihenfolge, in der sie berichtet werden. */
export const BR_FOLDER_ORDER = [
  BR_FOLDERS.draft,
  BR_FOLDERS.ready,
  BR_FOLDERS.planning,
  BR_FOLDERS.inProgress,
  BR_FOLDERS.done,
  BR_FOLDERS.failed,
] as const;

export type BrFile = { folder: string; name: string; content: string };

/** Alle Business-Requirement-Dateien eines Repos, über alle Postfächer. */
export async function readBusinessRequirementFiles(repoDir: string): Promise<BrFile[]> {
  const out: BrFile[] = [];
  for (const folder of BR_FOLDER_ORDER) {
    const names = await fs.readdir(path.join(repoDir, folder)).catch(() => [] as string[]);
    for (const name of businessRequirementFiles(names)) {
      out.push({ folder, name, content: await fs.readFile(path.join(repoDir, folder, name), "utf8") });
    }
  }
  return out;
}

/**
 * Was an diesen Dateien nicht stimmt — leer, wenn der Worker jede so liest, wie
 * sie gemeint ist: Kennung im Frontmatter (`id`), dieselbe Kennung vorn im
 * Dateinamen, Text unter dem Frontmatter, und keine Kennung zweimal (über alle
 * Postfächer hinweg — sonst wären es zwei Anforderungen mit einer Identität).
 */
export function checkBusinessRequirementFiles(files: BrFile[]): string[] {
  const problems: string[] = [];
  const seen = new Map<string, string>();
  for (const f of files) {
    const where = `${f.folder}/${f.name}`;
    const id = frontmatterValue(f.content, "id");
    if (!id) {
      problems.push(`${where}: keine Kennung im Frontmatter (id: ...)`);
      continue;
    }
    const br = parseBusinessRequirementFile(f.name, f.content);
    const prefix = businessRequirementFileName(id, "").replace(/\.md$/, "");
    if (f.name !== `${prefix}.md` && !f.name.startsWith(`${prefix}-`)) {
      problems.push(`${where}: Dateiname beginnt nicht mit der Kennung ${id}`);
    }
    if (!br.text) problems.push(`${where}: kein Text unter dem Frontmatter`);
    const before = seen.get(id);
    if (before) problems.push(`${where}: Kennung ${id} gibt es schon in ${before}`);
    else seen.set(id, where);
  }
  return [...problems, ...checkLayering(files)];
}

/**
 * req-071: Jede Datei, die noch wartet, nennt ihre Schicht und worauf sie
 * aufbaut — `baut_auf: []` ausdrücklich, wenn auf nichts, damit "noch nicht
 * gefragt" und "hängt von nichts ab" unterscheidbar bleiben. Jede Kennung in
 * `baut_auf` muss es geben (in irgendeinem Postfach). Dateien in done/ sind
 * verarbeitet und werden nicht mehr angefasst; sie prüft das nicht.
 */
export function checkLayering(files: BrFile[]): string[] {
  const problems: string[] = [];
  const ids = new Set(files.map((f) => frontmatterValue(f.content, "id")).filter(Boolean));
  const allowed = BR_LAYERS.join(", ");
  for (const f of files) {
    if (f.folder === BR_FOLDERS.done) continue;
    const where = `${f.folder}/${f.name}`;
    const id = frontmatterValue(f.content, "id");
    const schicht = frontmatterValue(f.content, "schicht");
    if (!schicht) problems.push(`${where}: keine Schicht (schicht: ${allowed})`);
    else if (!isBrLayer(schicht)) problems.push(`${where}: unbekannte Schicht "${schicht}" — erlaubt: ${allowed}`);
    const bautAuf = bautAufOf(f.content);
    if (bautAuf === null) {
      problems.push(`${where}: kein baut_auf (baut auf nichts auf: baut_auf: [])`);
      continue;
    }
    for (const dep of bautAuf) {
      if (dep === id) problems.push(`${where}: baut_auf nennt die eigene Kennung ${dep}`);
      else if (!ids.has(dep)) problems.push(`${where}: baut_auf nennt ${dep} — diese Kennung gibt es nicht`);
    }
  }
  return problems;
}

/** req-071: wie viele Dateien je Schicht — für die Verteilung. "ohne" zählt fehlende und unbekannte. */
export function countByLayer(files: BrFile[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries([...BR_LAYERS, "ohne"].map((l) => [l, 0]));
  for (const f of files) {
    const s = frontmatterValue(f.content, "schicht");
    out[isBrLayer(s) ? s : "ohne"] += 1;
  }
  return out;
}

/** Wie viele Dateien je Postfach liegen — für den Bericht an den Betreiber. */
export function countByFolder(files: BrFile[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const folder of BR_FOLDER_ORDER) out[folder] = files.filter((f) => f.folder === folder).length;
  return out;
}
