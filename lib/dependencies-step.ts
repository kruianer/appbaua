import type { ClaudeOutcome } from "./claude-runner";
import type { ExecuteDeps, StepDecision } from "./execute-step";
import { RECURRING_MD } from "./run-log";
import { isRateLimit, pauseUntilFrom } from "./rate-limit";
import { AUTH_EXPIRED_MESSAGE, AUTH_EXPIRED_PAUSE_MS, isAuthExpired } from "./auth-expired";
import { NETWORK_ABORT_MESSAGE, NETWORK_ABORT_PAUSE_MS, isNetworkAbort } from "./network-abort";
import {
  BR_FOLDERS,
  bautAufOf,
  businessRequirementFiles,
  frontmatterValue,
  parseBusinessRequirementFile,
  withBautAuf,
} from "./business-requirements";
import { BR_FOLDER_ORDER } from "./business-requirements-files";

// req-072: der Task "Abhängigkeiten".
//
// Einmal am Tag je Repo sieht er die Business Requirements in ready/ durch und
// legt die nach planning/, deren `baut_auf` stimmt: Jede Grundlage liegt in
// planning/ oder done/, ist also mindestens geplant. Ob sie fertig gebaut ist,
// prüft niemand — der Planer übergibt in Baureihenfolge (req-073).
//
// Was der Worker selbst entscheiden kann, entscheidet er selbst: wo eine
// Kennung liegt, ob es sie gibt, was danach wohin geht. Claude bekommt EINEN
// Lauf mit einer Übersicht (Kennung, Titel, Schicht, Ordner) über alle Business
// Requirements und der Liste der Dateien in ready/ — nur die öffnet es ganz. Es
// antwortet mit Zeilen: was in `baut_auf` fehlt (mit Grund), und wo es an einem
// gesetzten Eintrag zweifelt. Ändern darf es nichts; was es anfasst, wird
// verworfen. Eingetragen wird vom Worker, und nur ergänzt — ein Eintrag, den
// der Betreiber gesetzt hat, bleibt immer.
//
// Der Lauf bleibt unter dreißig Minuten (AC9): Claude bekommt höchstens
// DEPENDENCIES_CLAUDE_LIMIT_MS. Reicht das nicht oder scheitert der Lauf, prüft
// der Worker trotzdem, was eingetragen ist — nur ohne Ergänzungen; Dateien ohne
// `baut_auf` bleiben dann in ready/, bis ein Lauf sie wirklich geprüft hat.
//
// Annahme (sichtbar, weil das Requirement es offen lässt): Wird eine Grundlage
// im selben Lauf nach planning/ gelegt, gilt sie für das, was auf ihr aufbaut,
// schon in diesem Lauf als geplant — sonst bräuchte eine Kette aus fünf
// Business Requirements fünf Tage.

/** Die Verlaufsbezeichnung des Tasks. */
export const DEPENDENCIES_LABEL = "Abhängigkeiten";

/** Höchstens so lange darf Claude prüfen — der ganze Lauf bleibt unter 30 Minuten (AC9). */
export const DEPENDENCIES_CLAUDE_LIMIT_MS = 20 * 60 * 1000;

/** Kennzeile in Claudes Antwort: `ERGÄNZUNG: KAR-07 baut auf KAR-01 — <Grund>`. */
export const ADDITION_MARKER = "ERGÄNZUNG:";
/** Kennzeile in Claudes Antwort: `ZWEIFEL: KAR-07 — <woran>`. */
export const DOUBT_MARKER = "ZWEIFEL:";

/** Ein Business Requirement als Datei, wie der Task es sieht. */
export type BrEntry = {
  folder: string;
  file: string;
  id: string;
  titel: string;
  schicht: string | null;
  content: string;
  /** null: kein `baut_auf`-Feld (alter Bestand). */
  bautAuf: string[] | null;
};

export type Addition = { id: string; dep: string; grund: string };
export type Doubt = { id: string; text: string };

export function toEntry(folder: string, file: string, content: string): BrEntry {
  const br = parseBusinessRequirementFile(file, content);
  return {
    folder,
    file,
    id: br.key,
    titel: frontmatterValue(content, "titel") ?? br.heading,
    schicht: br.schicht ?? null,
    content,
    bautAuf: bautAufOf(content),
  };
}

/** Der Ordnername ohne delivery/business-requirements/ davor. */
function short(folder: string): string {
  return folder.split("/").pop() ?? folder;
}

/** Die Übersicht für Claude: eine Zeile je Business Requirement, kein Volltext. */
export function overview(entries: BrEntry[]): string {
  return entries
    .map((e) => `${e.id} | ${e.titel} | ${e.schicht ?? "ohne Schicht"} | ${short(e.folder)}/`)
    .join("\n");
}

export function dependenciesPrompt(entries: BrEntry[]): string {
  const ready = entries.filter((e) => e.folder === BR_FOLDERS.ready);
  return [
    `Prüfe, worauf die Business Requirements in ${BR_FOLDERS.ready}/ aufbauen.`,
    ``,
    `Übersicht über ALLE Business Requirements dieses Repos (Kennung | Titel | Schicht | Ordner):`,
    `<<<`,
    overview(entries),
    `>>>`,
    ``,
    `Zu prüfen sind diese Dateien — öffne NUR sie ganz; alle anderen kennst du aus der Übersicht:`,
    ...ready.map(
      (e) =>
        `- ${e.folder}/${e.file} (baut_auf: ${e.bautAuf === null ? "fehlt" : `[${e.bautAuf.join(", ")}]`})`,
    ),
    ``,
    [
      `"baut_auf" nennt die Business Requirements, ohne die eines nicht gebaut werden kann.`,
      `Baut eines erkennbar auf ein anderes aus der Übersicht auf, das in seinem baut_auf`,
      `fehlt — etwa weil es inzwischen dazugekommen ist —, antworte mit einer Zeile`,
      `"${ADDITION_MARKER} <Kennung> baut auf <Kennung> — <Grund>". Fehlt das Feld ganz,`,
      `gilt dasselbe: nenne jede Grundlage so; nennst du keine, baut es auf nichts auf.`,
      `Nenne nur Kennungen aus der Übersicht und nur wirklich zwingende Grundlagen.`,
      `Du entfernst NIE etwas. Hältst du einen eingetragenen Eintrag für falsch, antworte`,
      `mit "${DOUBT_MARKER} <Kennung> — <woran du zweifelst>"; er bleibt trotzdem.`,
      `Ändere KEINE Datei, verschiebe nichts, committe/pushe NICHT — das macht der Worker.`,
      `Arbeite vollständig autonom; frage nichts.`,
    ].join(" "),
  ].join("\n");
}

const ADDITION_LINE = /^(\S+)\s+baut\s+auf\s+(\S+)(?:\s+[—–:-]+\s*(.*))?$/i;
const DOUBT_LINE = /^(\S+?):?(?:\s+[—–:-]*\s*(.*))?$/;

/** Die Zeilen aus Claudes Antwort, die mit einer Kennzeile beginnen. */
function markedLines(answer: string, marker: string): string[] {
  const out: string[] = [];
  for (const line of answer.split("\n")) {
    const text = line.trim().replace(/^[*_`>\s-]+|[*_`]+$/g, "");
    const upper = text.toUpperCase();
    if (upper.startsWith(marker) || upper.startsWith(marker.replace("Ä", "AE"))) {
      out.push(text.slice(text.indexOf(":") + 1).replace(/^[*_`\s]+/, "").trim());
    }
  }
  return out;
}

/** Ergänzungen und Zweifel aus Claudes Antwort. */
export function parseDependencyAnswer(answer: string): { additions: Addition[]; doubts: Doubt[] } {
  const clean = (s: string) => s.replace(/^["'`]+|["'`,.;:]+$/g, "");
  const additions: Addition[] = [];
  // Bericht und Zusammenfassung können dieselbe Zeile tragen — jede zählt einmal.
  const unique = (lines: string[]) => [...new Set(lines)];
  for (const rest of unique(markedLines(answer, ADDITION_MARKER))) {
    const m = rest.match(ADDITION_LINE);
    if (m) additions.push({ id: clean(m[1]), dep: clean(m[2]), grund: (m[3] ?? "").trim() || "ohne Begründung" });
  }
  const doubts: Doubt[] = [];
  for (const rest of unique(markedLines(answer, DOUBT_MARKER))) {
    const m = rest.match(DOUBT_LINE);
    if (m) doubts.push({ id: clean(m[1]), text: (m[2] ?? "").trim() || "ohne Begründung" });
  }
  return { additions, doubts };
}

export type DependencyPlan = {
  /** Geänderte Inhalte von Dateien in ready/ (ergänztes oder nachgetragenes `baut_auf`). */
  writes: { file: string; content: string }[];
  /** Was nach planning/ geht, in dieser Reihenfolge. */
  moves: BrEntry[];
  /** Was ergänzt wurde (nur gültige Ergänzungen). */
  added: Addition[];
  /** Dateien, in die das fehlende Feld nachgetragen wurde. */
  backfilled: string[];
  /** Was in ready/ bleibt, mit Grund. */
  waiting: { entry: BrEntry; reason: string }[];
  /** Weitere Zeilen für den Verlauf: verworfene Ergänzungen, Zweifel. */
  notes: string[];
};

/**
 * Was der Lauf tut — rein, ohne Dateisystem. `checked`: hat Claude die Dateien
 * in ready/ wirklich geprüft? Nur dann wird ein fehlendes `baut_auf`
 * nachgetragen; sonst bleibt so eine Datei in ready/.
 */
export function planDependencies(
  entries: BrEntry[],
  answer: { additions: Addition[]; doubts: Doubt[] },
  checked: boolean,
): DependencyPlan {
  const where = new Map<string, string>();
  for (const e of entries) if (!where.has(e.id)) where.set(e.id, e.folder);
  const ready = entries.filter((e) => e.folder === BR_FOLDERS.ready);
  const readyIds = new Set(ready.map((e) => e.id));
  const plan: DependencyPlan = { writes: [], moves: [], added: [], backfilled: [], waiting: [], notes: [] };

  const deps = new Map<BrEntry, string[] | null>();
  for (const e of ready) {
    const own = e.bautAuf === null ? (checked ? [] : null) : [...e.bautAuf];
    if (own !== null && checked) {
      for (const a of answer.additions.filter((a) => a.id === e.id)) {
        if (own.includes(a.dep)) continue;
        if (a.dep === e.id) {
          plan.notes.push(`Ergänzung für ${e.id} verworfen: nennt die eigene Kennung`);
          continue;
        }
        if (!where.has(a.dep)) {
          plan.notes.push(`Ergänzung ${a.dep} für ${e.id} verworfen: diese Kennung gibt es nicht`);
          continue;
        }
        own.push(a.dep);
        plan.added.push(a);
      }
    }
    deps.set(e, own);
    if (own === null) continue;
    if (e.bautAuf === null) plan.backfilled.push(e.file);
    if (e.bautAuf === null || own.length !== e.bautAuf.length) {
      plan.writes.push({ file: e.file, content: withBautAuf(e.content, own) });
    }
  }
  for (const a of answer.additions) {
    if (!readyIds.has(a.id)) plan.notes.push(`Ergänzung für ${a.id} verworfen: liegt nicht in ready/`);
  }
  for (const d of answer.doubts) plan.notes.push(`Zweifel an baut_auf von ${d.id}: ${d.text} — bleibt, wie es ist`);

  // Was mindestens geplant ist; wächst mit jedem, das in diesem Lauf nach planning/ geht.
  const planned = new Set(
    entries.filter((e) => e.folder === BR_FOLDERS.planning || e.folder === BR_FOLDERS.done).map((e) => e.id),
  );
  let open = ready.filter((e) => deps.get(e) !== null);
  for (let changed = true; changed; ) {
    changed = false;
    const still: BrEntry[] = [];
    for (const e of open) {
      if (deps.get(e)!.every((dep) => planned.has(dep))) {
        plan.moves.push(e);
        planned.add(e.id);
        changed = true;
      } else still.push(e);
    }
    open = still;
  }

  for (const e of ready) {
    const own = deps.get(e)!;
    if (own === null) {
      plan.waiting.push({ entry: e, reason: `${e.file} hat kein baut_auf und wurde nicht geprüft` });
      continue;
    }
    if (plan.moves.includes(e)) continue;
    const unknown = own.filter((dep) => !where.has(dep));
    const pending = own.filter((dep) => where.has(dep) && !planned.has(dep));
    const parts: string[] = [];
    if (pending.length) {
      parts.push(`wartet auf ${pending.map((dep) => `${dep} (${short(where.get(dep)!)}/)`).join(", ")}`);
    }
    if (unknown.length) {
      parts.push(`baut_auf nennt ${unknown.join(", ")} — ${unknown.length === 1 ? "diese Kennung gibt" : "diese Kennungen gibt"} es nicht`);
    }
    plan.waiting.push({ entry: e, reason: `${e.id} ${parts.join("; ")}` });
  }
  return plan;
}

/** Die Verlaufszeile eines Laufs. */
export function dependenciesSummary(plan: DependencyPlan, readyCount: number, claudeNote: string | null): string {
  const parts = [
    plan.moves.length
      ? `${plan.moves.length} von ${readyCount} Business Requirements nach planning/: ${plan.moves.map((e) => e.id).join(", ")}`
      : `keines von ${readyCount} Business Requirements nach planning/`,
  ];
  if (claudeNote) parts.push(claudeNote);
  for (const a of plan.added) parts.push(`baut_auf ergänzt: ${a.id} baut auf ${a.dep} — ${a.grund}`);
  for (const f of plan.backfilled) parts.push(`baut_auf nachgetragen in ${f}`);
  parts.push(...plan.notes);
  for (const w of plan.waiting) parts.push(`bleibt in ready/: ${w.reason}`);
  return parts.join("; ");
}

export type DependenciesContext = {
  d: ExecuteDeps;
  dir: string;
  branch: string;
  token: string;
  /** Claude in diesem Repo laufen lassen, höchstens `limitMs` lang. */
  claude: (prompt: string, limitMs: number) => Promise<ClaudeOutcome>;
};

/** Alle Business-Requirement-Dateien des Repos, über alle Postfächer. */
export async function readEntries(d: ExecuteDeps, dir: string): Promise<BrEntry[]> {
  const out: BrEntry[] = [];
  for (const folder of BR_FOLDER_ORDER) {
    for (const file of businessRequirementFiles(await d.listReady(dir, folder))) {
      const content = await d.readRepoFile(dir, `${folder}/${file}`).catch(() => null);
      if (content !== null) out.push(toEntry(folder, file, content));
    }
  }
  return out;
}

/** Einen Lauf abarbeiten. "skip", wenn in ready/ nichts liegt. */
export async function runDependencies(ctx: DependenciesContext): Promise<StepDecision> {
  const { d, dir, branch, token } = ctx;
  const entries = await readEntries(d, dir);
  const ready = entries.filter((e) => e.folder === BR_FOLDERS.ready);
  if (ready.length === 0) return { kind: "skip" };

  await d.setCurrentMd(`${ready.length} Business Requirements in ready/`).catch(() => {});
  const outcome = await ctx.claude(dependenciesPrompt(entries), DEPENDENCIES_CLAUDE_LIMIT_MS);
  // Claude prüft nur; was es angefasst hat, geht nicht mit.
  await d.discardChanges(dir).catch(() => {});
  await d.setCurrentMd(null).catch(() => {});

  if (!outcome.ok) {
    // Wie bei jedem Task: Rate-Limit, abgelaufene Anmeldung, Netzabbruch sind
    // eine Pause — nichts wird verschoben, der nächste Lauf prüft erneut.
    if (isAuthExpired(outcome.summary)) {
      return { kind: "auth-expired", message: AUTH_EXPIRED_MESSAGE, pauseUntil: d.now().getTime() + AUTH_EXPIRED_PAUSE_MS, md: RECURRING_MD };
    }
    if (isRateLimit(outcome.summary)) {
      return { kind: "rate-limited", message: `Rate-Limit: ${outcome.summary}`, pauseUntil: pauseUntilFrom(outcome.summary, d.now().getTime()), md: RECURRING_MD };
    }
    if (isNetworkAbort(outcome.summary)) {
      return { kind: "network-abort", message: `${NETWORK_ABORT_MESSAGE}: ${outcome.summary}`, pauseUntil: d.now().getTime() + NETWORK_ABORT_PAUSE_MS, md: RECURRING_MD };
    }
  }

  const answer = outcome.ok ? parseDependencyAnswer(`${outcome.report}\n${outcome.summary}`) : { additions: [], doubts: [] };
  const plan = planDependencies(entries, answer, outcome.ok);
  const claudeNote = outcome.ok
    ? null
    : `Prüfung durch Claude nicht abgeschlossen (${outcome.summary}) — nur eingetragene baut_auf geprüft, nichts ergänzt`;

  for (const w of plan.writes) await d.writeRepoFile(dir, `${BR_FOLDERS.ready}/${w.file}`, w.content);
  // planning/ fehlt in älteren Repos — moveMd legt den Ordner an (AC10).
  for (const e of plan.moves) await d.moveMd(dir, `${BR_FOLDERS.ready}/${e.file}`, `${BR_FOLDERS.planning}/${e.file}`);

  const summary = dependenciesSummary(plan, ready.length, claudeNote);
  if (plan.writes.length > 0 || plan.moves.length > 0) {
    const pushed = await d
      .commitAndPush(dir, `worker: Abhängigkeiten geprüft, ${plan.moves.length} nach planning/`, token, { branch })
      .catch((err: unknown) => ({ pushed: false, detail: String(err) }));
    if (!pushed.pushed) {
      return { kind: "error", message: `Push fehlgeschlagen: ${pushed.detail} — ${summary}`, md: RECURRING_MD };
    }
  }
  return { kind: "success", message: summary, md: RECURRING_MD };
}
