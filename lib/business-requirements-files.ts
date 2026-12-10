import { promises as fs } from "node:fs";
import path from "node:path";
import {
  BR_FOLDERS,
  businessRequirementFileName,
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
  return problems;
}

/** Wie viele Dateien je Postfach liegen — für den Bericht an den Betreiber. */
export function countByFolder(files: BrFile[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const folder of BR_FOLDER_ORDER) out[folder] = files.filter((f) => f.folder === folder).length;
  return out;
}
