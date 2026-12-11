import type { ClaudeOutcome } from "./claude-runner";
import type { ExecuteDeps, StepDecision } from "./execute-step";
import { RECURRING_MD, type RunLogEntry } from "./run-log";
import { isRateLimit, pauseUntilFrom } from "./rate-limit";
import { AUTH_EXPIRED_MESSAGE, AUTH_EXPIRED_PAUSE_MS, isAuthExpired } from "./auth-expired";
import { NETWORK_ABORT_MESSAGE, NETWORK_ABORT_PAUSE_MS, isNetworkAbort } from "./network-abort";
import { REQUIREMENTS_DIR, newMdFiles, sortedMds } from "./task-source";
import { DONE_REQUIREMENTS_DIR } from "./doc-site";
import {
  BR_AGAINST_VISION_MARKER,
  BR_ALREADY_BUILT_MARKER,
  BR_DOC_FIELD,
  BR_FOLDERS,
  BR_KEY_FIELD,
  REQUIREMENT_FOLDERS,
  alreadyBuiltContent,
  alreadyBuiltPath,
  draftHasCriteria,
  layerRank,
  markedReason,
  parseBusinessRequirementFile,
  setFrontmatterValue,
  slugOf,
  withBusinessOrigin,
} from "./business-requirements";
import { readEntries, type BrEntry } from "./dependencies-step";
import { DEFAULT_PLANNER_LIMIT } from "./planner-limit";

// req-073: der Task "Planer".
//
// Er nimmt die Business Requirements aus planning/ — dort legt sie der Task
// "Abhängigkeiten" ab, wenn ihr `baut_auf` stimmt (req-072) — und übergibt sie
// dem Worker: je Business Requirement ein Functional Requirement in
// delivery/requirements/ready/, das Business Requirement selbst nach done/.
//
// Der Kern ist die Reihenfolge. Der Worker arbeitet die Requirements eines
// Repos der Reihe nach ab, nach Dateiname, also nach Nummer. Bekommt eine
// Grundlage immer die kleinere Nummer als das, was darauf aufbaut, ist sie
// gebaut, bevor das Abhängige beginnt — ohne dass hier jemand prüft, ob sie
// fertig ist. Deshalb vergibt der Worker die Nummer selbst, nicht Claude.
//
// Die Reihenfolge entscheidet der Worker allein, aus einer Übersicht (Kennung,
// Titel, Schicht, baut_auf, Ordner): Grundlagen vor dem, was darauf aufbaut;
// unter Gleichrangigen nach Schicht (req-071), dann nach Dateiname. Claude
// bekommt je Kandidat einen eigenen Lauf und öffnet nur diese eine Datei ganz.
//
// Das Vorzugslimit bremst: Liegen schon N unbearbeitete Requirements in
// ready/, übergibt er nichts und wartet auf den Worker. Sonst höchstens so
// viele, dass es danach N sind — und nie mehr als PLANNER_MAX_PER_RUN.
//
// Annahmen (sichtbar, weil das Requirement sie offen lässt):
// - Eine Grundlage in done/ gilt als übergeben, egal ob über den Planer oder
//   früher über den Task "Business Requirements" — wie bei req-072.
// - Scheitert ein Kandidat, bleibt, was auf ihm aufbaut, in diesem Lauf in
//   planning/ — sonst bekäme das Abhängige eine Nummer ohne Grundlage davor.
// - Ist ein Business Requirement schon gebaut (Claude sagt "SCHON GEBAUT:"),
//   entsteht kein Functional Requirement; es geht mit einer Notiz nach done/
//   wie beim Task "Business Requirements". Widerspricht es der Vision, geht es
//   nach failed/ — der Planer übergibt ohne Rückfrage, also nichts, was der
//   Vision widerspricht.
// - "Wartet auf den Worker" und andere Läufe, die nichts bewegen, stehen nur
//   dann im Verlauf, wenn sich gegenüber der letzten Zeile etwas geändert hat
//   — sonst stünde dort alle fünf Minuten dasselbe.

/** Die Verlaufsbezeichnung des Tasks. */
export const PLANNER_LABEL = "Planer";

/** Höchstens so viele Kandidaten je Lauf — und so viele Dateien im Volltext (AC8). */
export const PLANNER_MAX_PER_RUN = 20;

/** Höchstens so lange darf Claude in einem Lauf schreiben — der Lauf bleibt unter 20 Minuten (AC8). */
export const PLANNER_CLAUDE_LIMIT_MS = 18 * 60 * 1000;

/** Womit die Verlaufszeile beginnt, wenn ready/ voll ist (AC4). */
export const PLANNER_WAIT_PREFIX = "Wartet auf den Worker";

/** Der Ordnername ohne delivery/business-requirements/ davor. */
function short(folder: string): string {
  return folder.split("/").pop() ?? folder;
}

/** Ein Kandidat in Baureihenfolge, mit dem Grund für seinen Platz. */
export type Planned = { entry: BrEntry; deps: string[]; why: string };

export type PlannerOrder = {
  /** Alles, was übergeben werden kann, in Baureihenfolge. */
  order: Planned[];
  /** Kreise aus Kennungen, z.B. ["A", "B"] für A → B → A. */
  cycles: string[][];
  /** Was nicht übergeben werden kann, mit Grund. */
  blocked: { entry: BrEntry; reason: string }[];
  /** Dateien ohne `baut_auf` — behandelt als "hängt von nichts ab" (AC10). */
  withoutField: string[];
};

/**
 * Die Baureihenfolge der Business Requirements in planning/ — rein, ohne
 * Dateisystem und ohne Claude. Eine Grundlage gilt als übergeben, wenn sie in
 * done/ liegt; liegt sie in planning/, muss sie vorher an die Reihe kommen;
 * überall sonst (draft/, ready/, in-progress/, failed/) oder gar nicht
 * vorhanden, ist sie noch nicht einmal geplant (AC6).
 */
export function planOrder(entries: BrEntry[]): PlannerOrder {
  const folders = new Map<string, Set<string>>();
  for (const e of entries) {
    if (!folders.has(e.id)) folders.set(e.id, new Set());
    folders.get(e.id)!.add(e.folder);
  }
  const isDone = (id: string) => folders.get(id)?.has(BR_FOLDERS.done) ?? false;
  const planning = entries
    .filter((e) => e.folder === BR_FOLDERS.planning)
    .sort((a, b) => layerRank(a.schicht) - layerRank(b.schicht) || a.file.localeCompare(b.file));
  const byId = new Map<string, BrEntry>();
  for (const e of planning) if (!byId.has(e.id)) byId.set(e.id, e);

  const withoutField = planning.filter((e) => e.bautAuf === null).map((e) => e.file);
  const depsOf = (e: BrEntry) => [...new Set(e.bautAuf ?? [])];
  /** Grundlagen, die selbst noch in planning/ liegen (und nicht schon in done/). */
  const inPlanning = (e: BrEntry) => depsOf(e).filter((d) => !isDone(d) && byId.has(d));

  // Kreise: starke Zusammenhangskomponenten (Tarjan) unter planning/.
  const cycles: string[][] = [];
  const inCycle = new Set<string>();
  {
    let index = 0;
    const idx = new Map<string, number>();
    const low = new Map<string, number>();
    const stack: string[] = [];
    const onStack = new Set<string>();
    const visit = (id: string) => {
      idx.set(id, index);
      low.set(id, index);
      index += 1;
      stack.push(id);
      onStack.add(id);
      for (const dep of inPlanning(byId.get(id)!)) {
        if (!idx.has(dep)) {
          visit(dep);
          low.set(id, Math.min(low.get(id)!, low.get(dep)!));
        } else if (onStack.has(dep)) {
          low.set(id, Math.min(low.get(id)!, idx.get(dep)!));
        }
      }
      if (low.get(id) === idx.get(id)) {
        const comp: string[] = [];
        let top: string;
        do {
          top = stack.pop()!;
          onStack.delete(top);
          comp.push(top);
        } while (top !== id);
        const selfLoop = comp.length === 1 && inPlanning(byId.get(id)!).includes(id);
        if (comp.length > 1 || selfLoop) {
          comp.reverse();
          cycles.push(comp);
          for (const c of comp) inCycle.add(c);
        }
      }
    };
    for (const e of byId.values()) if (!idx.has(e.id)) visit(e.id);
  }

  // Was nicht übergeben werden kann — und alles, was darauf aufbaut.
  const blockedReason = new Map<string, string | null>();
  const reasonFor = (id: string): string | null => {
    if (blockedReason.has(id)) return blockedReason.get(id)!;
    const e = byId.get(id)!;
    let reason: string | null = null;
    if (inCycle.has(id)) {
      reason = `${id} steht in einem Kreis`;
    } else {
      const parts: string[] = [];
      for (const dep of depsOf(e)) {
        if (isDone(dep)) continue;
        if (byId.has(dep)) {
          const inner = reasonFor(dep);
          if (inner) parts.push(`wartet auf ${dep}, das nicht übergeben werden kann`);
          continue;
        }
        const where = folders.get(dep);
        if (!where) parts.push(`baut_auf nennt ${dep} — diese Kennung gibt es nicht`);
        else {
          const at = [...where].map((f) => `${short(f)}/`).join(", ");
          parts.push(`Grundlage ${dep} liegt noch in ${at} — noch nicht einmal geplant`);
        }
      }
      if (parts.length) reason = `${id}: ${parts.join("; ")}`;
    }
    blockedReason.set(id, reason);
    return reason;
  };
  for (const id of byId.keys()) reasonFor(id);

  // Baureihenfolge (Kahn): immer das erste in Schicht- und Dateinamen-
  // Reihenfolge, dessen Grundlagen in planning/ schon davor stehen.
  const open = [...byId.values()].filter((e) => !blockedReason.get(e.id));
  const placed = new Set<string>();
  const order: Planned[] = [];
  while (open.length) {
    const i = open.findIndex((e) => inPlanning(e).every((d) => placed.has(d)));
    if (i < 0) break; // kann nicht passieren — Kreise sind oben aussortiert
    const [e] = open.splice(i, 1);
    placed.add(e.id);
    const deps = depsOf(e);
    const why = deps.length
      ? `baut auf ${deps.map((d) => (isDone(d) ? `${d} (schon übergeben)` : `${d} (davor)`)).join(", ")}`
      : e.bautAuf === null
        ? "kein baut_auf — hängt von nichts ab"
        : "hängt von nichts ab";
    order.push({ entry: e, deps, why: `${why}, Schicht ${e.schicht ?? "keine"}` });
  }

  const blocked = [...byId.values()]
    .filter((e) => blockedReason.get(e.id))
    .map((e) => ({ entry: e, reason: blockedReason.get(e.id)! }));
  // Doppelte Kennungen in planning/: nur die erste zählt, die übrigen bleiben liegen.
  for (const e of planning) {
    if (byId.get(e.id) !== e) blocked.push({ entry: e, reason: `${e.file}: Kennung ${e.id} steht doppelt in planning/` });
  }
  return { order, cycles, blocked, withoutField };
}

/** Die höchste req-Nummer über alle Ordner unter delivery/requirements/. */
export function highestRequirementNumber(names: string[]): number {
  let max = 0;
  for (const n of names) {
    const m = n.match(/^req-(\d+)/i);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

/** `req-074-drink-anlegen.md` — die Nummer dreistellig, damit der Dateiname die Reihenfolge trägt. */
export function requirementFileName(n: number, titel: string): string {
  const slug = slugOf(titel.replace(/^[A-Za-z]+-\d+\s*[:—–-]?\s*/, ""), 50).replace(/-+$/, "");
  return `req-${String(n).padStart(3, "0")}-${slug}.md`;
}

export function plannerPrompt(args: {
  planningPath: string;
  donePath: string;
  key: string;
  targetPath: string;
  id: string;
  foundations: string[];
}): string {
  return [
    `Schreibe aus dem Business Requirement "${args.key}" (${args.planningPath}) genau ein`,
    `Functional Requirement. Lies dazu NUR diese eine Business-Requirement-Datei ganz.`,
    args.foundations.length
      ? `Es baut auf ${args.foundations.join("; ")} auf — diese Grundlagen sind vorher an der Reihe; nimm sie als gegeben.`
      : `Es baut auf keinem anderen Business Requirement auf.`,
    ``,
    [
      `Lies delivery/vision.md (einschließlich ihrer Nicht-Ziele), die umgesetzten`,
      `Requirements in ${DONE_REQUIREMENTS_DIR}/, den Code und die CLAUDE.md dieses Repos.`,
      `Schreibe das Functional Requirement in GENAU diese Datei: ${args.targetPath}`,
      `(sie geht ohne weitere Freigabe an die Umsetzung), in derselben Form wie ein`,
      `von Hand geschriebenes Requirement: Frontmatter (id: ${args.id}, title, app,`,
      `area, priority, created, ${BR_DOC_FIELD}, ${BR_KEY_FIELD}), danach die`,
      `Abschnitte "# Goal (Why)", "# Function (What)", "# Acceptance Criteria" (als`,
      `Given/when/then-Kästchen "- [ ] ..." — mindestens eines, sonst ist es kein`,
      `Requirement), "# Out of Scope", "# Annahmen" und "# Herkunft" mit dem Satz`,
      `"Business Requirement \\"${args.key}\\" aus \`${args.donePath}\`.".`,
      `Frage nicht nach: Wo das Business Requirement eine Frage offen lässt, triff`,
      `die beste Annahme im Sinne der Vision und schreibe JEDE solche Annahme in den`,
      `Abschnitt "# Annahmen", jede als eigenen Punkt, der mit "Annahme:" beginnt.`,
      `Gibt es keine, steht dort "Keine — das Business Requirement lässt keine Frage offen.".`,
      `Ist das, was es beschreibt, in diesem Repo bereits gebaut, schreibe KEINE Datei`,
      `und antworte mit einer Zeile "${BR_ALREADY_BUILT_MARKER} <Grund>".`,
      `Widerspricht es der Vision, schreibe KEINE Datei und antworte mit einer Zeile`,
      `"${BR_AGAINST_VISION_MARKER} <worin der Widerspruch besteht>".`,
      `Ändere sonst NICHTS in diesem Repo — kein Code, keine andere Datei, verschiebe`,
      `nichts. Committe/pushe NICHT selbst. Arbeite vollständig autonom; frage nichts.`,
    ].join(" "),
  ].join("\n");
}

/** Was mit einem Kandidaten in diesem Lauf passiert ist. */
export type PlannerResult =
  | { planned: Planned; kind: "handed"; file: string }
  | { planned: Planned; kind: "already-built"; reason: string }
  | { planned: Planned; kind: "failed"; reason: string }
  /** Nicht angefasst: Grundlage gescheitert oder Zeit um — bleibt in planning/. */
  | { planned: Planned; kind: "left"; reason: string };

/** Die Verlaufszeile eines Laufs (AC9). */
export function plannerSummary(args: {
  results: PlannerResult[];
  plan: PlannerOrder;
  limit: number;
  readyBefore: number;
  free: number;
  planningLeft: number;
}): string {
  const { results, plan, limit, readyBefore, free } = args;
  const handed = results.filter((r) => r.kind === "handed");
  const parts: string[] = [];
  const room = `Vorzugslimit ${limit}, ${readyBefore} unbearbeitet in ready/ → ${free} frei`;
  if (handed.length) {
    parts.push(
      `${handed.length} ${handed.length === 1 ? "Business Requirement" : "Business Requirements"} übergeben (${room}), in dieser Reihenfolge: ` +
        handed
          .map((r, i) => `${i + 1}. ${r.planned.entry.id} → ${r.kind === "handed" ? r.file : ""} (${r.planned.why})`)
          .join("; "),
    );
    parts.push(
      `warum diese: die ersten in Baureihenfolge — jede Grundlage vor dem, was darauf aufbaut, sonst nach Schicht und Dateiname`,
    );
  } else {
    parts.push(`nichts übergeben (${room})`);
  }
  for (const r of results) {
    if (r.kind === "already-built") parts.push(`${r.planned.entry.id} ist schon gebaut, kein Functional Requirement: ${r.reason} — liegt jetzt in done/`);
    if (r.kind === "failed") parts.push(`${r.planned.entry.id} nach failed/: ${r.reason}`);
    if (r.kind === "left") parts.push(`${r.planned.entry.id} bleibt in planning/: ${r.reason}`);
  }
  for (const c of plan.cycles) {
    parts.push(`Kreis: ${[...c, c[0]].join(" → ")} — keines davon übergeben`);
  }
  for (const b of plan.blocked) {
    if (b.reason.endsWith("steht in einem Kreis")) continue; // steht schon als Kreis da
    parts.push(`bleibt in planning/: ${b.reason}`);
  }
  for (const f of plan.withoutField) parts.push(`${f} hat kein baut_auf — behandelt als "hängt von nichts ab"`);
  parts.push(`noch in planning/: ${args.planningLeft}`);
  return parts.join("; ");
}

export type PlannerContext = {
  d: ExecuteDeps;
  dir: string;
  branch: string;
  token: string;
  repoName: string;
  /** Der Verlauf bis hierher — um dieselbe Zeile nicht alle fünf Minuten zu wiederholen. */
  recentLog: RunLogEntry[];
  /** Claude in diesem Repo laufen lassen, höchstens `limitMs` lang. */
  claude: (prompt: string, limitMs: number) => Promise<ClaudeOutcome>;
};

const READY_REQUIREMENTS_DIR = `${REQUIREMENTS_DIR}/ready`;

/** Die letzte Verlaufszeile des Planers für dieses Repo. */
function lastMessage(log: RunLogEntry[], repoName: string): string | null {
  let best: RunLogEntry | null = null;
  for (const e of log) {
    if (e.repo !== repoName || e.taskType !== PLANNER_LABEL) continue;
    if (!best || e.startedAt > best.startedAt) best = e;
  }
  return best?.message ?? null;
}

/** Einen Lauf abarbeiten. "skip", wenn planning/ leer ist oder sich nichts geändert hat. */
export async function runPlanner(ctx: PlannerContext): Promise<StepDecision> {
  const { d, dir, branch, token } = ctx;
  const entries = await readEntries(d, dir);
  const planningCount = entries.filter((e) => e.folder === BR_FOLDERS.planning).length;
  if (planningCount === 0) return { kind: "skip" };

  const limit = await d.getPlannerLimit().catch(() => DEFAULT_PLANNER_LIMIT);
  const readyBefore = sortedMds(await d.listReady(dir, READY_REQUIREMENTS_DIR)).length;
  const free = Math.max(0, limit - readyBefore);
  /** Nichts bewegt und dasselbe wie zuletzt gesagt → still bleiben. */
  const quiet = (message: string): StepDecision =>
    lastMessage(ctx.recentLog, ctx.repoName) === message
      ? { kind: "skip" }
      : { kind: "success", message, md: RECURRING_MD };

  if (free === 0) {
    return quiet(
      `${PLANNER_WAIT_PREFIX}: ${readyBefore} unbearbeitete Requirements in ready/, Vorzugslimit ${limit} — nichts übergeben; ${planningCount} Business Requirements warten in planning/`,
    );
  }

  const plan = planOrder(entries);
  const candidates = plan.order.slice(0, Math.min(free, PLANNER_MAX_PER_RUN));

  let next = 0;
  for (const folder of REQUIREMENT_FOLDERS) {
    next = Math.max(next, highestRequirementNumber(await d.listReady(dir, folder)));
  }
  next += 1;

  const results: PlannerResult[] = [];
  const notHanded = new Set<string>();
  const deadline = d.now().getTime() + PLANNER_CLAUDE_LIMIT_MS;
  const summary = () =>
    plannerSummary({
      results,
      plan,
      limit,
      readyBefore,
      free,
      planningLeft: planningCount - results.filter((r) => r.kind !== "left").length,
    });

  /** Was bis zum Abbruch fertig wurde, sichern. */
  const keep = async (): Promise<string> => {
    await d.discardChanges(dir).catch(() => {});
    const res = await d.pushStages(dir, branch, token).catch(() => ({ pushed: 0, detail: "" }));
    return ` — ${summary()}${res.detail ? ` — ${res.detail}` : ""}`;
  };

  for (const planned of candidates) {
    const { entry } = planned;
    const failedDep = planned.deps.find((dep) => notHanded.has(dep));
    if (failedDep) {
      notHanded.add(entry.id);
      results.push({ planned, kind: "left", reason: `Grundlage ${failedDep} wurde in diesem Lauf nicht übergeben` });
      continue;
    }
    const remaining = deadline - d.now().getTime();
    if (remaining <= 0) {
      notHanded.add(entry.id);
      results.push({ planned, kind: "left", reason: "Zeit des Laufs um — kommt im nächsten Lauf dran" });
      continue;
    }

    const br = parseBusinessRequirementFile(entry.file, entry.content);
    const planningRel = `${BR_FOLDERS.planning}/${entry.file}`;
    const target = requirementFileName(next, entry.titel);
    const targetRel = `${READY_REQUIREMENTS_DIR}/${target}`;
    const id = target.match(/^(req-\d+)/)![1];
    const foundations = planned.deps.map((dep) => {
      const handedFor = results.find((r) => r.kind === "handed" && r.planned.entry.id === dep);
      return handedFor && handedFor.kind === "handed" ? `${dep} (${READY_REQUIREMENTS_DIR}/${handedFor.file})` : dep;
    });

    await d.setCurrentMd(entry.file).catch(() => {});
    const before = await d.listReady(dir, READY_REQUIREMENTS_DIR);
    const outcome = await ctx.claude(
      plannerPrompt({
        planningPath: planningRel,
        donePath: `${BR_FOLDERS.done}/${entry.file}`,
        key: entry.id,
        targetPath: targetRel,
        id,
        foundations,
      }),
      remaining,
    );

    if (!outcome.ok) {
      const pause = isAuthExpired(outcome.summary) || isRateLimit(outcome.summary) || isNetworkAbort(outcome.summary);
      if (pause) {
        // Eine Pause ist kein Fehlschlag: die Datei bleibt in planning/, was
        // bis hierher übergeben ist, bleibt übergeben.
        const kept = await keep();
        if (isAuthExpired(outcome.summary)) {
          return { kind: "auth-expired", message: `${AUTH_EXPIRED_MESSAGE}${kept}`, pauseUntil: d.now().getTime() + AUTH_EXPIRED_PAUSE_MS, md: RECURRING_MD };
        }
        if (isRateLimit(outcome.summary)) {
          return { kind: "rate-limited", message: `Rate-Limit: ${outcome.summary}${kept}`, pauseUntil: pauseUntilFrom(outcome.summary, d.now().getTime()), md: RECURRING_MD };
        }
        return { kind: "network-abort", message: `${NETWORK_ABORT_MESSAGE}: ${outcome.summary}${kept}`, pauseUntil: d.now().getTime() + NETWORK_ABORT_PAUSE_MS, md: RECURRING_MD };
      }
      await d.discardChanges(dir).catch(() => {});
      await d.moveMd(dir, planningRel, `${BR_FOLDERS.failed}/${entry.file}`);
      await d.commitLocal(dir, `worker: Planer — ${entry.id} gescheitert`);
      notHanded.add(entry.id);
      results.push({ planned, kind: "failed", reason: `Claude-Lauf: ${outcome.summary}` });
      continue;
    }

    const answer = `${outcome.report}\n${outcome.summary}`;
    // Die vorgegebene Datei — oder, falls Claude den Namen verfehlt hat, die
    // erste neue Datei in ready/. Die Nummer vergibt in jedem Fall der Worker.
    let content = await d.readRepoFile(dir, targetRel).catch(() => null);
    const created = newMdFiles(before, await d.listReady(dir, READY_REQUIREMENTS_DIR));
    if (content === null && created.length > 0) {
      content = await d.readRepoFile(dir, `${READY_REQUIREMENTS_DIR}/${created[0]}`).catch(() => null);
    }
    // Nur das Functional Requirement geht mit — was Claude sonst angefasst hat, nicht.
    await d.discardChanges(dir).catch(() => {});

    const againstVision = markedReason(answer, BR_AGAINST_VISION_MARKER);
    const built = markedReason(answer, BR_ALREADY_BUILT_MARKER);
    if (content && draftHasCriteria(content) && !againstVision) {
      const fr = withBusinessOrigin(setFrontmatterValue(content, "id", id), br);
      await d.writeRepoFile(dir, targetRel, fr);
      await d.moveMd(dir, planningRel, `${BR_FOLDERS.done}/${entry.file}`);
      await d.commitLocal(dir, `worker: Planer übergibt ${entry.id} als ${id}`);
      results.push({ planned, kind: "handed", file: target });
      next += 1;
      continue;
    }
    if (built && !content) {
      await d.writeRepoFile(dir, alreadyBuiltPath(br), alreadyBuiltContent(br, built, d.now().toISOString().slice(0, 10)));
      await d.moveMd(dir, planningRel, `${BR_FOLDERS.done}/${entry.file}`);
      await d.commitLocal(dir, `worker: Planer — ${entry.id} ist schon gebaut`);
      results.push({ planned, kind: "already-built", reason: built });
      continue;
    }
    const reason = againstVision
      ? `widerspricht der Vision: ${againstVision}`
      : content
        ? "Functional Requirement ohne Abnahmekriterien verworfen"
        : `kein Functional Requirement entstanden: ${outcome.summary || "Claude hat keine Datei geschrieben"}`;
    await d.moveMd(dir, planningRel, `${BR_FOLDERS.failed}/${entry.file}`);
    await d.commitLocal(dir, `worker: Planer — ${entry.id} gescheitert`);
    notHanded.add(entry.id);
    results.push({ planned, kind: "failed", reason });
  }
  await d.setCurrentMd(null).catch(() => {});

  const message = summary();
  const moved = results.some((r) => r.kind !== "left");
  if (!moved) return quiet(message);

  const pushed = await d.pushStages(dir, branch, token).catch((err: unknown) => ({
    pushed: 0,
    detail: `Push fehlgeschlagen: ${String(err)}`,
  }));
  if (pushed.pushed === 0) {
    // Was nicht auf dem Server liegt, ist nicht übergeben (bug-050). Die
    // Commits bleiben lokal und gehen mit dem nächsten Push mit.
    return { kind: "error", message: `Push fehlgeschlagen: ${pushed.detail || "nichts gepusht"} — ${message}`, md: RECURRING_MD };
  }
  return { kind: "success", message: pushed.detail ? `${message} — ${pushed.detail}` : message, md: RECURRING_MD };
}
