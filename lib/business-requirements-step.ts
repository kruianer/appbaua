import type { ClaudeOutcome } from "./claude-runner";
import { businessRequirementPrompt } from "./claude-runner";
import type { ExecuteDeps, StepDecision } from "./execute-step";
import { RECURRING_MD } from "./run-log";
import { DRAFT_REQUIREMENTS_DIR, newMdFiles } from "./task-source";
import { DONE_REQUIREMENTS_DIR } from "./doc-site";
import { isRateLimit, pauseUntilFrom } from "./rate-limit";
import { AUTH_EXPIRED_MESSAGE, AUTH_EXPIRED_PAUSE_MS, isAuthExpired } from "./auth-expired";
import { NETWORK_ABORT_MESSAGE, NETWORK_ABORT_PAUSE_MS, isNetworkAbort } from "./network-abort";
import {
  ALREADY_BUILT_DIR,
  BR_AGAINST_VISION_MARKER,
  BR_ALREADY_BUILT_MARKER,
  BUSINESS_REQUIREMENTS_DIR,
  BUSINESS_REQUIREMENTS_PER_RUN,
  REQUIREMENT_FOLDERS,
  type BusinessRequirement,
  alreadyBuiltContent,
  alreadyBuiltPath,
  businessRequirementDocs,
  draftHasCriteria,
  markedReason,
  openBusinessRequirements,
  originOf,
  parseBusinessRequirements,
  withBusinessOrigin,
} from "./business-requirements";

// req-060: ein Lauf des Task-Typs "Business Requirements".
//
// Der Worker — nicht Claude — entscheidet, welche BRs dran sind: Er zerlegt die
// Dokumente, liest aus den vorhandenen Entwürfen ab, welche schon bearbeitet
// sind, und nimmt die nächsten zehn offenen. Claude bekommt pro BR einen
// eigenen, kurzen Lauf. Jeder fertige Entwurf wird sofort lokal committet;
// gepusht wird einmal am Ende — oder beim Abbruch das, was bis dahin stand.
// So bleiben nach einem Rate-Limit beim fünften BR die ersten vier erhalten,
// und der nächste Lauf findet sie als bearbeitet vor (AC7).

/** Die Verlaufsbezeichnung eines Laufs, der Entwürfe geschrieben hat. */
export const BR_DRAFTS_LABEL = "Business Requirements";

export type BusinessRequirementsContext = {
  d: ExecuteDeps;
  dir: string;
  branch: string;
  token: string;
  /** Claude in diesem Repo laufen lassen — mit Modell und Live-Ausgabe des Schritts. */
  claude: (prompt: string) => Promise<ClaudeOutcome>;
};

/** Was mit einem BR in diesem Lauf passiert ist. */
type Result =
  | { br: BusinessRequirement; kind: "drafted"; files: string[]; againstVision: string | null }
  | { br: BusinessRequirement; kind: "already-built"; reason: string }
  | { br: BusinessRequirement; kind: "no-result"; reason: string };

/** Alle BRs aller Dokumente, Dokumente nach Dateiname, BRs in Dokument-Reihenfolge (AC15). */
async function allBusinessRequirements(
  d: ExecuteDeps,
  dir: string,
): Promise<BusinessRequirement[]> {
  const docs = businessRequirementDocs(await d.listReady(dir, BUSINESS_REQUIREMENTS_DIR));
  const out: BusinessRequirement[] = [];
  for (const doc of docs) {
    const md = await d.readRepoFile(dir, `${BUSINESS_REQUIREMENTS_DIR}/${doc}`).catch(() => null);
    if (md) out.push(...parseBusinessRequirements(doc, md));
  }
  return out;
}

/**
 * Welche BRs bearbeitet sind — abgelesen an den Entwürfen in allen Ordnern
 * unter delivery/requirements/ und an den Schon-gebaut-Notizen. Sonst nichts.
 */
async function processedBusinessRequirements(
  d: ExecuteDeps,
  dir: string,
): Promise<Set<string>> {
  const done = new Set<string>();
  for (const folder of [...REQUIREMENT_FOLDERS, ALREADY_BUILT_DIR]) {
    const files = (await d.listReady(dir, folder)).filter((f) => f.toLowerCase().endsWith(".md"));
    for (const file of files) {
      const md = await d.readRepoFile(dir, `${folder}/${file}`).catch(() => null);
      const origin = md ? originOf(md) : null;
      if (origin) done.add(origin);
    }
  }
  return done;
}

/** Die Verlaufszeile eines Laufs (AC8, AC9, AC10). */
export function businessRequirementsSummary(
  results: Result[],
  openAfter: number,
  total: number,
  /**
   * Did the drafts reach the server? Only then do they wait for approval —
   * what is not on the server does not exist for the operator (bug-050).
   */
  onServer = true,
): string {
  const drafted = results.filter((r) => r.kind === "drafted");
  const files = drafted.flatMap((r) => (r.kind === "drafted" ? r.files : []));
  const parts = [
    `${files.length} ${files.length === 1 ? "Entwurf" : "Entwürfe"} aus ${drafted.length} Business Requirements` +
      (files.length
        ? onServer
          ? ` (${files.join(", ")}) — warten in ${DRAFT_REQUIREMENTS_DIR}/ auf Freigabe`
          : ` (${files.join(", ")}) — NICHT auf dem Server, nur lokal committet; sie gehen mit dem nächsten Push mit`
        : ""),
  ];
  for (const r of drafted) {
    if (r.kind === "drafted" && r.againstVision) {
      parts.push(`Widerspruch zur Vision bei ${r.br.key}: ${r.againstVision}`);
    }
  }
  for (const r of results) {
    if (r.kind === "already-built") {
      parts.push(`kein Entwurf für ${r.br.key}, schon gebaut: ${r.reason}`);
    }
    if (r.kind === "no-result") {
      parts.push(`kein Entwurf für ${r.br.key}: ${r.reason} — bleibt offen`);
    }
  }
  parts.push(`noch offen: ${openAfter} von ${total} Business Requirements`);
  return parts.join("; ");
}

/**
 * Einen Lauf abarbeiten. "skip" ohne Dokument oder ohne offenes BR (AC12,
 * AC13): kein Entwurf, kein Fehler, keine Zeile im Verlauf.
 */
export async function runBusinessRequirements(
  ctx: BusinessRequirementsContext,
): Promise<StepDecision> {
  const { d, dir, branch, token } = ctx;

  const all = await allBusinessRequirements(d, dir);
  if (all.length === 0) return { kind: "skip" };
  const processed = await processedBusinessRequirements(d, dir);
  const open = openBusinessRequirements(all, processed);
  if (open.length === 0) return { kind: "skip" };

  const batch = open.slice(0, BUSINESS_REQUIREMENTS_PER_RUN);
  const results: Result[] = [];
  const openAfter = () =>
    open.length - results.filter((r) => r.kind !== "no-result").length;

  /** Was bis zum Abbruch fertig wurde, sichern und im Verlauf nennen. */
  const keep = async (): Promise<string> => {
    await d.discardChanges(dir).catch(() => {});
    const res = await d.pushStages(dir, branch, token).catch(() => ({ pushed: 0, detail: "" }));
    const committed = results.some((r) => r.kind !== "no-result");
    const summary = businessRequirementsSummary(
      results,
      openAfter(),
      all.length,
      !committed || res.pushed > 0,
    );
    return ` — ${summary}${res.detail ? ` — ${res.detail}` : ""}`;
  };

  for (const br of batch) {
    await d.setCurrentMd(`${br.doc}: ${br.key}`).catch(() => {});
    const before = await d.listReady(dir, DRAFT_REQUIREMENTS_DIR);
    const outcome = await ctx.claude(
      businessRequirementPrompt({
        docPath: `${BUSINESS_REQUIREMENTS_DIR}/${br.doc}`,
        key: br.key,
        text: br.text,
        draftDir: DRAFT_REQUIREMENTS_DIR,
        doneRequirementsDir: DONE_REQUIREMENTS_DIR,
        visionFile: "delivery/vision.md",
      }),
    );

    if (!outcome.ok) {
      // Wie bei jedem anderen Task: ein Rate-Limit, eine abgelaufene Anmeldung
      // oder ein Netzabbruch ist kein Fehlschlag, sondern eine Pause. In jedem
      // Fall bleibt, was bis hierher fertig ist (AC7).
      const kept = await keep();
      if (isAuthExpired(outcome.summary)) {
        return {
          kind: "auth-expired",
          message: `${AUTH_EXPIRED_MESSAGE}${kept}`,
          pauseUntil: d.now().getTime() + AUTH_EXPIRED_PAUSE_MS,
          md: RECURRING_MD,
        };
      }
      if (isRateLimit(outcome.summary)) {
        return {
          kind: "rate-limited",
          message: `Rate-Limit: ${outcome.summary}${kept}`,
          pauseUntil: pauseUntilFrom(outcome.summary, d.now().getTime()),
          md: RECURRING_MD,
        };
      }
      if (isNetworkAbort(outcome.summary)) {
        return {
          kind: "network-abort",
          message: `${NETWORK_ABORT_MESSAGE}: ${outcome.summary}${kept}`,
          pauseUntil: d.now().getTime() + NETWORK_ABORT_PAUSE_MS,
          md: RECURRING_MD,
        };
      }
      return {
        kind: "error",
        message: `Claude-Lauf bei ${br.key}: ${outcome.summary}${kept}`,
        md: RECURRING_MD,
      };
    }

    const answer = `${outcome.report}\n${outcome.summary}`;
    const created = newMdFiles(before, await d.listReady(dir, DRAFT_REQUIREMENTS_DIR));
    const drafts: { rel: string; content: string }[] = [];
    for (const file of created) {
      const rel = `${DRAFT_REQUIREMENTS_DIR}/${file}`;
      const content = await d.readRepoFile(dir, rel).catch(() => null);
      if (content && draftHasCriteria(content)) {
        drafts.push({ rel, content: withBusinessOrigin(content, br) });
      }
    }
    // Nur die Entwürfe (oder die Notiz) überleben — was Claude sonst angefasst
    // hat, geht nicht mit. Frühere BRs dieses Laufs sind schon committet.
    await d.discardChanges(dir).catch(() => {});

    const built = drafts.length === 0 ? markedReason(answer, BR_ALREADY_BUILT_MARKER) : null;
    if (drafts.length > 0) {
      for (const draft of drafts) await d.writeRepoFile(dir, draft.rel, draft.content);
      const files = drafts.map((draft) => draft.rel.split("/").pop()!);
      await d.commitLocal(dir, `worker: Entwurf aus Business Requirement ${br.key} (${files.join(", ")})`);
      results.push({
        br,
        kind: "drafted",
        files,
        againstVision: markedReason(answer, BR_AGAINST_VISION_MARKER),
      });
    } else if (built) {
      await d.writeRepoFile(
        dir,
        alreadyBuiltPath(br),
        alreadyBuiltContent(br, built, d.now().toISOString().slice(0, 10)),
      );
      await d.commitLocal(dir, `worker: Business Requirement ${br.key} ist schon gebaut`);
      results.push({ br, kind: "already-built", reason: built });
    } else {
      results.push({
        br,
        kind: "no-result",
        reason: created.length > 0 ? "Entwurf ohne Abnahmekriterien verworfen" : outcome.summary,
      });
    }
  }
  await d.setCurrentMd(null).catch(() => {});

  const pushed = await d.pushStages(dir, branch, token).catch((err: unknown) => ({
    pushed: 0,
    detail: `Push fehlgeschlagen: ${String(err)}`,
  }));
  const committed = results.some((r) => r.kind !== "no-result");
  if (committed && pushed.pushed === 0) {
    // Kein Erfolg mit Entwurfsliste (bug-050): Was nicht auf dem Server liegt,
    // ist nicht entstanden. Die Commits bleiben lokal stehen; der nächste Lauf
    // schiebt sie nach, statt sie wegzusetzen.
    return {
      kind: "error",
      message: `Push fehlgeschlagen: ${pushed.detail || "nichts gepusht"} — ${businessRequirementsSummary(results, openAfter(), all.length, false)}`,
      md: RECURRING_MD,
    };
  }
  const message = businessRequirementsSummary(results, openAfter(), all.length);
  return {
    kind: "success",
    message: pushed.detail ? `${message} — ${pushed.detail}` : message,
    md: RECURRING_MD,
  };
}
