import { promises as fs } from "node:fs";
import path from "node:path";
import {
  BR_FOLDERS,
  BUSINESS_REQUIREMENTS_DIR,
  businessRequirementDocs,
  businessRequirementFiles,
} from "./business-requirements";
import { listReady, repoDir } from "./workspace";

// bug-048: Ob ein Repo überhaupt ein Business-Requirements-Dokument hat, lässt
// sich am Repo ablesen — bevor ein Lauf beginnt. Ohne diese Vorabprüfung
// belegte der Task in jedem Repo ohne Dokument einen Platz der gleichzeitigen
// Läufe, stand in der Aktivität als laufend und holte das Repo neu, nur um
// danach festzustellen, dass nichts zu tun ist.
//
// Gelesen wird die Arbeitskopie, die der Worker ohnehin von dem Repo hält: Die
// Schritte vor diesem (Bugs, Requirements …) haben sie in derselben Runde
// gerade auf den Stand des Remotes gebracht. Gibt es noch keine Arbeitskopie,
// weiß der Worker es nicht — dann beginnt der Lauf wie bisher, holt das Repo
// und überspringt still, falls wirklich nichts da ist.

/**
 * Liegt in `dir` Arbeit für den Task: ein Business-Requirements-Dokument
 * (README zählt nicht) oder — seit req-070 — eine Business-Requirement-Datei
 * in ready/ oder in-progress/? Dateien in draft/, done/ und failed/ sind keine.
 */
export async function hasBusinessRequirementDocs(dir: string): Promise<boolean> {
  const files = await listReady(dir, BUSINESS_REQUIREMENTS_DIR);
  if (businessRequirementDocs(files).length > 0) return true;
  for (const folder of [BR_FOLDERS.ready, BR_FOLDERS.inProgress]) {
    if (businessRequirementFiles(await listReady(dir, folder)).length > 0) return true;
  }
  return false;
}

/**
 * Soll für dieses Repo ein Lauf "Business Requirements" beginnen? Nein nur,
 * wenn die Arbeitskopie existiert und kein Dokument enthält; im Zweifel ja.
 */
export async function businessRequirementsMayWait(
  repoUrl: string,
  root?: string,
  hasWork: (dir: string) => Promise<boolean> = hasBusinessRequirementDocs,
): Promise<boolean> {
  const dir = root === undefined ? repoDir(repoUrl) : repoDir(repoUrl, root);
  const known = await fs
    .stat(path.join(dir, ".git"))
    .then(() => true)
    .catch(() => false);
  if (!known) return true;
  return hasWork(dir);
}

/**
 * req-072: Liegt in `dir` ein Business Requirement in ready/ — das einzige, was
 * der Task "Abhängigkeiten" prüft?
 */
export async function hasBusinessRequirementsReady(dir: string): Promise<boolean> {
  return businessRequirementFiles(await listReady(dir, BR_FOLDERS.ready)).length > 0;
}

/**
 * req-072: Soll für dieses Repo ein Lauf "Abhängigkeiten" beginnen? Nein nur,
 * wenn die Arbeitskopie existiert und ready/ leer ist — wie bei bug-048 kostet
 * ein Repo ohne Arbeit dann weder einen Platz noch ein Holen des Repos.
 */
export function dependenciesMayWait(repoUrl: string, root?: string): Promise<boolean> {
  return businessRequirementsMayWait(repoUrl, root, hasBusinessRequirementsReady);
}

/**
 * req-073: Liegt in `dir` ein Business Requirement in planning/ — der Eingang
 * des Planers?
 */
export async function hasBusinessRequirementsPlanning(dir: string): Promise<boolean> {
  return businessRequirementFiles(await listReady(dir, BR_FOLDERS.planning)).length > 0;
}

/**
 * req-073: Soll für dieses Repo ein Lauf "Planer" beginnen? Nein nur, wenn die
 * Arbeitskopie existiert und planning/ leer ist — wie bei bug-048.
 */
export function plannerMayWait(repoUrl: string, root?: string): Promise<boolean> {
  return businessRequirementsMayWait(repoUrl, root, hasBusinessRequirementsPlanning);
}
