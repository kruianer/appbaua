import { promises as fs } from "node:fs";
import path from "node:path";
import {
  BR_FOLDERS,
  BR_LAYERS,
  type BrLayering,
  frontmatterValue,
  isBrLayer,
  withLayering,
} from "./business-requirements";
import { checkLayering, countByLayer, type BrFile } from "./business-requirements-files";

// req-071: Schicht und `baut_auf` je Business Requirement — beim Aufteilen
// eines Sammeldokuments und beim Nachtragen in vorhandene Dateien.
//
// Welche Schicht eine Anforderung hat und worauf sie aufbaut, entscheidet der
// Skill im Gespräch (das ist Urteil, kein Code). Er schreibt seine Entscheidung
// in eine Schichten-Datei (JSON), und dieses Werkzeug trägt sie ein — nur ins
// Frontmatter, der Text bleibt Zeichen für Zeichen, wie er war. Es verweigert,
// solange eine Datei leer bliebe, ein Wert unbekannt ist oder `baut_auf` eine
// Kennung nennt, die es nicht gibt.

/** Die Schichten-Datei: Kennung → Schicht und `baut_auf`. */
export type LayeringMap = Map<string, BrLayering>;

/**
 * Eine Schichten-Datei lesen:
 * `{ "KAR-07": { "schicht": "funktion", "baut_auf": ["KAR-01"] }, … }`.
 * Was nicht in dieses Format passt, steht in `problems`.
 */
export function parseLayeringJson(json: string): { map: LayeringMap; problems: string[] } {
  const map: LayeringMap = new Map();
  const problems: string[] = [];
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (err) {
    return { map, problems: [`Schichten-Datei ist kein gültiges JSON: ${String(err)}`] };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { map, problems: ["Schichten-Datei: erwartet ein Objekt Kennung → { schicht, baut_auf }"] };
  }
  for (const [id, raw] of Object.entries(data as Record<string, unknown>)) {
    const entry = (raw ?? {}) as { schicht?: unknown; baut_auf?: unknown };
    const schicht = typeof entry.schicht === "string" ? entry.schicht : "";
    const bautAuf = Array.isArray(entry.baut_auf) ? entry.baut_auf.map(String) : null;
    if (bautAuf === null) {
      problems.push(`${id}: baut_auf fehlt oder ist keine Liste (baut auf nichts auf: [])`);
      continue;
    }
    map.set(id, { schicht, baut_auf: bautAuf });
  }
  return { map, problems };
}

/**
 * Passt die Schichten-Datei zu diesen Kennungen? Jede braucht einen Eintrag mit
 * einer der vier Schichten; jede Kennung in `baut_auf` muss es geben
 * (`known`). Einträge für Kennungen, die nicht dazugehören, fallen auch auf —
 * meist ein Tippfehler.
 */
export function checkLayeringMap(ids: string[], map: LayeringMap, known: Set<string>): string[] {
  const problems: string[] = [];
  const allowed = BR_LAYERS.join(", ");
  const wanted = new Set(ids);
  for (const id of ids) {
    const l = map.get(id);
    if (!l) {
      problems.push(`${id}: keine Schicht in der Schichten-Datei — keine darf leer bleiben`);
      continue;
    }
    if (!isBrLayer(l.schicht)) {
      problems.push(`${id}: ${l.schicht ? `unbekannte Schicht "${l.schicht}"` : "keine Schicht"} — erlaubt: ${allowed}`);
    }
    for (const dep of l.baut_auf) {
      if (dep === id) problems.push(`${id}: baut_auf nennt die eigene Kennung`);
      else if (!known.has(dep)) problems.push(`${id}: baut_auf nennt ${dep} — diese Kennung gibt es nicht`);
    }
  }
  for (const id of map.keys()) {
    if (!wanted.has(id)) problems.push(`${id}: steht in der Schichten-Datei, ist aber keine der Anforderungen hier`);
  }
  return problems;
}

/**
 * AC12: Alles in eine Schicht zu legen, ist fast immer ein Zeichen, dass nicht
 * entschieden, sondern abgekürzt wurde. Ab vier Anforderungen muss jede
 * Schicht mindestens eine haben — außer der Betreiber hat es ausdrücklich so
 * bestätigt (`erlaubt`).
 */
export function checkDistribution(counts: Record<string, number>, erlaubt = false): string[] {
  const total = BR_LAYERS.reduce((n, l) => n + (counts[l] ?? 0), 0);
  if (erlaubt || total < BR_LAYERS.length) return [];
  return BR_LAYERS.filter((l) => !counts[l]).map(
    (l) =>
      `Schicht ${l} bliebe leer — jede Schicht sollte mindestens ein Business Requirement haben; ` +
      `bestätigt der Betreiber das ausdrücklich, mit --leere-schicht-ok aufrufen`,
  );
}

/** Die Verteilung je Schicht als Zeilen für den Betreiber. */
export function distributionLines(counts: Record<string, number>): string[] {
  return [...BR_LAYERS, "ohne"].map((l) => `Schicht ${l}: ${counts[l] ?? 0}`);
}

export type BackfillPlan = {
  /** Die Dateien mit eingetragener Schicht — nur die, die sich ändern. */
  changes: BrFile[];
  /** Verteilung je Schicht über alle wartenden Dateien, wie sie danach wäre. */
  counts: Record<string, number>;
  problems: string[];
};

/**
 * AC11: Schicht und `baut_auf` in vorhandene Dateien nachtragen. Betroffen sind
 * alle, die noch nicht verarbeitet sind (draft/, ready/, in-progress/,
 * failed/); done/ bleibt unberührt — die Schicht wirkt nur auf das, was noch
 * wartet. `baut_auf` darf auf jede Kennung im Repo zeigen, auch in done/.
 */
export function planBackfill(files: BrFile[], map: LayeringMap, leereSchichtOk = false): BackfillPlan {
  const waiting = files.filter((f) => f.folder !== BR_FOLDERS.done);
  const known = new Set(files.map((f) => frontmatterValue(f.content, "id")).filter((x): x is string => !!x));
  const ids: string[] = [];
  const problems: string[] = [];
  for (const f of waiting) {
    const id = frontmatterValue(f.content, "id");
    if (!id) problems.push(`${f.folder}/${f.name}: keine Kennung im Frontmatter (id: ...)`);
    else ids.push(id);
  }
  problems.push(...checkLayeringMap(ids, map, known));

  const after: BrFile[] = files.map((f) => {
    const id = frontmatterValue(f.content, "id");
    const l = id ? map.get(id) : undefined;
    if (f.folder === BR_FOLDERS.done || !l) return f;
    return { ...f, content: withLayering(f.content, l) };
  });
  const changes = after.filter((f, i) => f.content !== files[i].content);
  // Zurücklesen: Was eingetragen ist, besteht dieselbe Prüfung wie beim Ablegen.
  if (problems.length === 0) problems.push(...checkLayering(after));
  const counts = countByLayer(after.filter((f) => f.folder !== BR_FOLDERS.done));
  problems.push(...checkDistribution(counts, leereSchichtOk));
  return { changes, counts, problems };
}

/** Den Plan schreiben. Verweigert, solange er Probleme hat. */
export async function applyBackfill(repoDir: string, plan: BackfillPlan): Promise<void> {
  if (plan.problems.length > 0) throw new Error(plan.problems.join("; "));
  for (const f of plan.changes) await fs.writeFile(path.join(repoDir, f.folder, f.name), f.content);
}

/** Eine Schichten-Datei vom Datenträger lesen. */
export async function readLayeringFile(file: string): Promise<{ map: LayeringMap; problems: string[] }> {
  const json = await fs.readFile(path.resolve(file), "utf8").catch(() => null);
  if (json === null) return { map: new Map(), problems: [`Schichten-Datei ${file} nicht gefunden`] };
  return parseLayeringJson(json);
}
