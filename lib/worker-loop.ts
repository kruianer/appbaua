import type { Repo } from "./repos";
import {
  BUSINESS_REQUIREMENTS_TASK_ID,
  DEPENDENCIES_TASK_ID,
  PLANNER_TASK_ID,
  SELF_ASSIGN_TASK_ID,
  type TaskType,
} from "./task-types";
import { brRunAllowed, startOfDay } from "./business-requirements-pace";
import {
  businessRequirementsMayWait,
  dependenciesMayWait,
  plannerMayWait,
} from "./business-requirements-presence";
import type { RunLogEntry } from "./run-log";
import { listRepos } from "./repo-service";
import { listTaskTypes } from "./task-service";
import { getWorkerState } from "./worker-state";
import { getRunLogStore, isIdleSummary } from "./run-log-store";
import { planRun, isTaskDue, type PlannedStep } from "./scheduling";
import {
  BUDGET_SKIP_PREFIX,
  BUDGET_TASK_LABELS,
  isBudgetExhausted,
  isBudgetGoverned,
  startOfWeek,
} from "./budget";
import { executeStep, type StepDecision } from "./execute-step";
import { errorKindOf } from "./error-kind";
import { redact } from "./redact";
import {
  clearRunningStep,
  getWorkerStatusStore,
  announcePause,
  inRunOf,
  setPauseUntil,
  setRunningStep,
} from "./worker-status";
import { buildPreview } from "./preview";
import { getPreviewStore } from "./preview-store";

// The worker loop. Runs server-side, independent of any browser. Each step
// executes real work via Claude Code (req-006, executeStep): skip / success /
// error. An empty run logs one "idle" row. A pass that got nothing done —
// nothing to do, or every step failed — waits EMPTY_PAUSE_MS before looking
// again (bug-002). It also writes its live status (running step / pause window,
// req-005) so the start page can show what it is doing right now. Deps
// (runStep, now, status mutators, sleep) are injectable for tests.
//
// req-020 closes the one hole in that account: a pass that PLANNED steps and
// then skipped every one of them wrote nothing at all and went to sleep, so a
// repo whose work the worker never got to looked exactly like a worker with
// nothing to do. The "idle" row is therefore no longer tied to an empty plan
// but to an empty RESULT — every pause is preceded by a line saying why.

/**
 * req-055 AC7: was der Schritt per `systemblick` nachgesehen hat, bereinigt
 * wie die Meldung — es wird genauso zu einer dauerhaften, sichtbaren Zeile.
 */
function seenFor(decision: { diagnostics?: string[] }): string[] | null {
  return decision.diagnostics?.length ? decision.diagnostics.map((line) => redact(line)) : null;
}

export const EMPTY_PAUSE_MS = 5 * 60_000;

/**
 * bug-046: how often a pass that still has runs going looks again whether a
 * repo got work in the meantime, as long as a slot is free. Same cadence as
 * the pause after an empty pass — a busy worker should not react more slowly
 * to new work than an idle one, but neither ask GitHub more often.
 */
export const REFILL_POLL_MS = EMPTY_PAUSE_MS;

/**
 * How long one slice of a pause sleeps before the loop looks up again whether
 * the pause still stands (bug-022). Short enough that ending a pause by hand
 * takes effect right away, long enough not to poll the store all day.
 */
export const PAUSE_POLL_MS = 20_000;

/** Prefix the pause status carries when the wait is a rate limit (req-029). */
export const RATE_LIMIT_PAUSE_PREFIX = "Pause wegen Rate-Limit bis";

/** Prefix the pause status carries when the wait is an expired login (bug-019). */
export const AUTH_EXPIRED_PAUSE_PREFIX = "Pause wegen abgelaufener Anmeldung bis";

/** Prefix the pause status carries when the wait is a network abort (req-038). */
export const NETWORK_ABORT_PAUSE_PREFIX = "Pause wegen Netzabbruch bis";

/**
 * Outcome of one pass. `succeeded` counts steps that got work done (bug-002).
 * `pauseUntil` (epoch ms) is set only when a step hit a rate limit, an expired
 * login, or a network abort, and the loop should wait until then instead of
 * the usual empty pause (req-029, bug-019, req-038); `pauseReason` is the
 * prefix that pause carries.
 */
export type PassResult = {
  succeeded: number;
  pauseUntil?: number;
  pauseReason?: string;
};

/**
 * The planned steps cut into one group per repo, in repo order, each group
 * keeping its task-type order (req-061). One group is what one run works off.
 */
export function groupByRepo(steps: PlannedStep[]): PlannedStep[][] {
  const groups = new Map<string, PlannedStep[]>();
  for (const step of steps) {
    const group = groups.get(step.repo.id);
    if (group) group.push(step);
    else groups.set(step.repo.id, [step]);
  }
  return [...groups.values()];
}

/** "DD.MM. HH:MM" for the idle-summary message (req-021). */
function stampDe(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}. ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * The single idle-summary line (req-021): shows since when there has been
 * nothing to do and when it was last checked. When start and last check are the
 * same first pass, it reads as a plain "nichts zu tun".
 */
export function idleSummaryMessage(sinceIso: string, lastIso: string): string {
  if (sinceIso === lastIso) return `Leerlauf — nichts zu tun (${stampDe(lastIso)})`;
  return `Leerlauf — nichts zu tun seit ${stampDe(sinceIso)} (zuletzt geprüft ${stampDe(lastIso)})`;
}

export type LoopDeps = {
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
  /** Execute one real step (req-006). Returns skip/success/error. */
  runStep: (
    repo: Repo,
    taskType: TaskType,
    recentLog: RunLogEntry[],
  ) => Promise<StepDecision>;
  setRunningStep: (repo: string, taskType: string, startedAt: string) => Promise<void>;
  /** Ends the shown step of `repo`; without a repo, of every run (req-061). */
  clearRunningStep: (repo?: string) => Promise<void>;
  setPauseUntil: (iso: string | null, reason?: string | null) => Promise<void>;
  /**
   * Rebuild and store "Nächste Aktivitäten" (req-022). Called both at the
   * START of a pass — so the preview is never stale while a step runs, which
   * can take up to an hour (bug-012) — and again at the end, since the pass's
   * own work changes what's next.
   */
  /**
   * `busy`: Repo-IDs mit einem Lauf in Arbeit — deren Arbeitskopie darf die
   * Vorschau nicht zurücksetzen (bug-052).
   */
  updatePreview: (busy?: ReadonlySet<string>) => Promise<void>;
  /**
   * The pause window as it currently stands in the store (bug-022). Re-read
   * between the slices of a pause: anything other than what the loop wrote
   * itself is a human ending or moving the pause.
   */
  getPauseUntil: () => Promise<string | null>;
  /** The main switch, re-read between the slices of a pause (bug-022). */
  isEnabled: () => Promise<boolean>;
  /**
   * Show the pause right away while other runs still finish their step
   * (req-061). Optional: without it the pause shows once the pass has ended.
   */
  announcePause?: (iso: string, reason: string) => Promise<void>;
  /**
   * bug-046: resolves when a pass with runs still going and a free slot
   * should look again for repos that got work in the meantime. Optional:
   * without it a pass only works off what it planned at its start.
   */
  refillTick?: () => Promise<void>;
  /**
   * bug-048: Kann in diesem Repo ein Business-Requirements-Dokument liegen?
   * Gefragt, BEVOR ein Lauf "Business Requirements" beginnt — ohne Dokument
   * entsteht keiner. Optional: ohne sie beginnt der Lauf wie vor bug-048.
   */
  businessRequirementsMayWait?: (repo: Repo) => Promise<boolean>;
  /**
   * req-072: Liegt in diesem Repo ein Business Requirement in ready/? Gefragt,
   * BEVOR ein Lauf "Abhängigkeiten" beginnt — wie bug-048. Optional.
   */
  dependenciesMayWait?: (repo: Repo) => Promise<boolean>;
  /**
   * req-073: Liegt in diesem Repo ein Business Requirement in planning/?
   * Gefragt, BEVOR ein Lauf "Planer" beginnt — wie bug-048. Optional.
   */
  plannerMayWait?: (repo: Repo) => Promise<boolean>;
};

const defaultDeps: LoopDeps = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => new Date(),
  runStep: (repo, taskType, recentLog) =>
    executeStep(repo, taskType, recentLog),
  setRunningStep,
  clearRunningStep,
  setPauseUntil,
  updatePreview: async (busy) => {
    const token = process.env.GITHUB_TOKEN;
    if (!token) return; // same precondition executeStep has for any real work
    const [repos, taskTypes] = await Promise.all([listRepos(), listTaskTypes()]);
    const rows = await buildPreview(repos, taskTypes, new Date(), token, {}, busy);
    await getPreviewStore().set(rows);
  },
  getPauseUntil: async () => (await getWorkerStatusStore().get()).pauseUntil,
  isEnabled: async () => (await getWorkerState()).enabled,
  announcePause,
  refillTick: () =>
    new Promise((r) => {
      // unref: a pending look-ahead must never keep the process alive alone
      setTimeout(r, REFILL_POLL_MS).unref?.();
    }),
  businessRequirementsMayWait: (repo) => businessRequirementsMayWait(repo.url),
  dependenciesMayWait: (repo) => dependenciesMayWait(repo.url),
  plannerMayWait: (repo) => plannerMayWait(repo.url),
};

/**
 * Run exactly one pass over the current config. Returns how many steps actually
 * got work done, i.e. succeeded — a failed step is logged but does not count
 * as progress, so a permanently failing task cannot keep the loop from pausing
 * (bug-002). Re-checks worker-state and per-step due-ness live, so config
 * changes take effect within the pass. `stepCounter` is a mutable ref shared
 * across passes so the 1-in-10 error cadence is stable over time.
 */
export async function runOnce(
  stepCounter: { n: number },
  deps: LoopDeps = defaultDeps,
): Promise<PassResult> {
  const state = await getWorkerState();
  if (!state.enabled) return { succeeded: 0 }; // switch off: do nothing, log nothing

  // bug-012: refresh "Nächste Aktivitäten" right away, before any step runs —
  // a single step can take up to an hour, and without this the preview stayed
  // on the PREVIOUS pass's stand for that whole time. The end-of-pass refresh
  // further down still runs too: the work just done changes what's next.
  await deps.updatePreview().catch(() => {
    /* best-effort: a stale preview must never break the pass itself */
  });

  const repos = await listRepos();
  const taskTypes = await listTaskTypes();
  const steps = planRun(repos, taskTypes, deps.now());
  const log = getRunLogStore();

  let succeeded = 0;
  /** How many rows this pass wrote — what decides whether it stayed silent. */
  let logged = 0;
  /**
   * Set when a step hit a rate limit or an expired login (req-029, bug-019):
   * epoch ms to resume at, and the pause prefix to show while waiting.
   */
  let pauseUntilMs: number | null = null;
  let pauseReason: string | null = null;
  /**
   * req-061: Set as soon as one run hit a rate limit, an expired login or a
   * network abort — or blew up entirely. No run starts another step after
   * that, and no further repo gets a run.
   */
  let halted = false;
  /** The first unexpected failure of a run, rethrown once all runs ended. */
  let failure: unknown = null;

  /**
   * One run: works off ONE repo's due steps in task-type order (req-061). Two
   * runs never share a repo — they would share its working copy and branch.
   */
  const runRepo = async (repoSteps: PlannedStep[]): Promise<void> => {
    try {
      for (const step of repoSteps) {
        // Stop if the switch was flipped off mid-run (after finishing current step
        // is handled by the loop; here we simply stop starting new steps).
        // req-061: once any run hit a rate limit or an expired login, the
        // whole worker pauses — no run starts another step.
        if (halted) break;
        const live = await getWorkerState();
        if (!live.enabled) break;

        // Re-check due-ness live, so a repo deactivated or a window that ended
        // mid-run causes the step to be skipped.
        const freshRepos = await listRepos();
        const freshTypes = await listTaskTypes();
        const repoActive = freshRepos.some(
          (r) => r.id === step.repo.id && r.active,
        );
        const typeNow = freshTypes.find((t) => t.id === step.taskType.id);
        if (!repoActive || !typeNow || !isTaskDue(typeNow, deps.now())) {
          continue;
        }

        // req-044: a repo's weekly budget covers Bugs+Requirements together. Once
        // it is used up, this repo's bug/requirement steps are skipped for the
        // rest of the week — other repos, and this repo's recurring task types,
        // are untouched (isBudgetGoverned only matches "bug"/"requirement").
        if (isBudgetGoverned(step.taskType.id) && step.repo.weeklyBudget != null) {
          const usedThisWeek = await log.countSuccessSince(
            step.repo.name,
            BUDGET_TASK_LABELS,
            startOfWeek(deps.now()).toISOString(),
          );
          if (isBudgetExhausted(step.repo.weeklyBudget, usedThisWeek)) {
            const at = deps.now().toISOString();
            await log.upsertBudgetSkip({
              startedAt: at,
              endedAt: at,
              repo: step.repo.name,
              taskType: null,
              status: "idle", // not "error": nothing failed, the budget just ran out
              message:
                `${BUDGET_SKIP_PREFIX} (${usedThisWeek}/${step.repo.weeklyBudget}) — ` +
                "Bugs und Requirements werden übersprungen, bis die Woche vorbei ist.",
              md: null,
            });
            logged += 1; // this pass had a reason, not nothing to do (req-020)
            continue;
          }
        }

        // req-047 AC: Selbstauftrag reads the SAME weekly budget (still only
        // Bugs+Requirements usage, via BUDGET_TASK_LABELS) to decide whether to
        // author a new Requirement at all — a repo that cannot work off what it
        // already has this week does not need another one piling up. This is
        // deliberately a SEPARATE check from the one above: Selbstauftrag's own
        // successes must never count AGAINST that budget (its label is not in
        // BUDGET_TASK_LABELS), only read it. Silent, like the due-ness check
        // above — unlike the Bugs/Requirements skip, there is no "used up" row to
        // show, since the day is simply not spent yet and the step tries again
        // on the next pass.
        if (
          step.taskType.id === SELF_ASSIGN_TASK_ID &&
          step.repo.weeklyBudget != null
        ) {
          const usedThisWeek = await log.countSuccessSince(
            step.repo.name,
            BUDGET_TASK_LABELS,
            startOfWeek(deps.now()).toISOString(),
          );
          if (isBudgetExhausted(step.repo.weeklyBudget, usedThisWeek)) {
            continue;
          }
        }

        // req-060/req-065: the Business Requirements task has a pace of its OWN
        // — runs per week and per day, set in the Einstellungen for all repos
        // together (read live, so a change applies from the next step on).
        // Counted on its own successes in THIS repo, never on the
        // Bugs+Requirements budget above, and never counted against it. Used
        // up, the step is skipped silently; this repo's bugs and requirements
        // carry on unchanged. This is the task's only per-day gate: unlike the
        // other recurring types it is not limited to once a day
        // (runsOncePerDay in task-source.ts).
        if (step.taskType.id === BUSINESS_REQUIREMENTS_TASK_ID) {
          const usedThisWeek = await log.countSuccessSince(
            step.repo.name,
            [step.taskType.label],
            startOfWeek(deps.now()).toISOString(),
          );
          const usedToday = await log.countSuccessSince(
            step.repo.name,
            [step.taskType.label],
            startOfDay(deps.now()).toISOString(),
          );
          const pace = { weeklyRuns: live.brWeeklyRuns, dailyRuns: live.brDailyRuns };
          if (!brRunAllowed(pace, usedThisWeek, usedToday)) {
            continue;
          }
          // bug-048: ohne Dokument im Repo beginnt gar kein Lauf — kein Platz
          // der gleichzeitigen Läufe, keine Anzeige als laufend, kein Holen
          // des Repos, keine Zeile im Verlauf. Abgelesen an der Arbeitskopie,
          // die die Schritte davor gerade aufgefrischt haben.
          if (
            deps.businessRequirementsMayWait &&
            !(await deps.businessRequirementsMayWait(step.repo).catch(() => true))
          ) {
            continue;
          }
        }

        // req-072: ohne Business Requirement in ready/ beginnt kein Lauf
        // "Abhängigkeiten" — gleiche Vorabprüfung wie bug-048.
        if (
          step.taskType.id === DEPENDENCIES_TASK_ID &&
          deps.dependenciesMayWait &&
          !(await deps.dependenciesMayWait(step.repo).catch(() => true))
        ) {
          continue;
        }

        // req-073: ohne Business Requirement in planning/ beginnt kein Lauf
        // "Planer" — er läuft sonst bei jedem Durchgang, gebremst nur vom
        // Vorzugslimit, und holte jedes Mal das Repo, um nichts zu finden.
        if (
          step.taskType.id === PLANNER_TASK_ID &&
          deps.plannerMayWait &&
          !(await deps.plannerMayWait(step.repo).catch(() => true))
        ) {
          continue;
        }

        const startedAt = deps.now().toISOString();
        await deps.setRunningStep(step.repo.name, step.taskType.label, startedAt);
        stepCounter.n += 1;

        // A step must never crash the whole loop or leave the status stuck on
        // "running": any thrown error becomes a logged "error" entry, and the
        // running step is always cleared afterwards.
        let decision: StepDecision;
        try {
          const recent = await log.list(0, 500);
          // req-061: whatever the step publishes live (.md, output, model)
          // lands on THIS repo's run, not on another one running alongside.
          decision = await inRunOf(step.repo.name, () =>
            deps.runStep(step.repo, step.taskType, recent),
          );
        } catch (err) {
          decision = { kind: "error", message: `Schritt abgebrochen: ${String(err)}` };
        } finally {
          await deps.clearRunningStep(step.repo.name);
        }
        const endedAt = deps.now().toISOString();

        if (decision.kind === "skip") {
          // Nothing to do for this repo x type (e.g. empty ready/, or already ran
          // today): no log entry, does not count as work done.
          continue;
        }

        if (
          decision.kind === "rate-limited" ||
          decision.kind === "auth-expired" ||
          decision.kind === "network-abort"
        ) {
          // A rate limit, an expired login, or a network abort hit (req-029,
          // bug-019, req-038): the .md is untouched in ready/, and every other step
          // this pass would likely hit the same wall. Record it as its own
          // (non-error) row, then stop the pass and hand the resume time up so the
          // loop pauses until it resolves — not the usual 5-minute empty pause.
          await log.append({
            startedAt,
            endedAt,
            repo: step.repo.name,
            taskType: step.taskType.label,
            status: "idle", // not "error": nothing failed, we are waiting
            message: redact(decision.message),
            md: decision.md ?? null,
            diagnostics: seenFor(decision),
          });
          // req-061: the limit belongs to the account, not to this repo — every
          // other run would hit the same wall, so the whole worker stops
          // starting work. The latest resume time among them wins.
          halted = true;
          if (pauseUntilMs !== null && pauseUntilMs > decision.pauseUntil) break;
          pauseUntilMs = decision.pauseUntil;
          pauseReason =
            decision.kind === "rate-limited"
              ? RATE_LIMIT_PAUSE_PREFIX
              : decision.kind === "auth-expired"
                ? AUTH_EXPIRED_PAUSE_PREFIX
                : NETWORK_ABORT_PAUSE_PREFIX;
          if (deps.announcePause) {
            const at = Math.max(pauseUntilMs, deps.now().getTime());
            await deps
              .announcePause(new Date(at).toISOString(), pauseReason)
              .catch(() => {
                /* best-effort: the pause is written for good after the pass */
              });
          }
          break;
        }

        await log.append({
          startedAt,
          endedAt,
          repo: step.repo.name,
          taskType: step.taskType.label,
          status: decision.kind === "success" ? "success" : "error",
          // Last stop before the message becomes a durable, UI-visible log row: no
          // credential gets past here, whichever tool put one into it (bug-003).
          message: redact(decision.message),
          // The .md the step worked off, so the Verlauf can name it (req-015).
          md: decision.md ?? null,
          // req-037: Die Art des Fehlers als eigenes Merkmal, damit sich Haeufungen
          // filtern lassen, statt im Text zu suchen. Nur bei Fehlern — ein
          // erfolgreicher Lauf hat keine Art.
          errorKind:
            decision.kind === "success" ? null : errorKindOf(decision.message),
          // req-055 AC7: was Claude dabei per `systemblick` nachgesehen hat.
          diagnostics: seenFor(decision),
        });
        logged += 1;
        // Only success is progress. Counting errors here would keep the loop from
        // ever pausing while a step fails on every single pass (bug-002).
        if (decision.kind === "success") succeeded += 1;
      }
    } catch (err) {
      halted = true;
      if (failure === null) failure = err;
    }
  };

  // req-061: up to `maxParallel` runs at the same time, one per repo. The repo
  // order decides who gets a free slot; when a run ends, the next repo in line
  // moves up. The limit and the main switch are re-read before every new run,
  // so changing either takes effect on the next free slot.
  //
  // bug-046: the plan made at the start of the pass is not the last word. A
  // repo that gets work while long runs are going (a req pushed to ready/
  // after its own check came up empty) used to wait for the WHOLE pass to end
  // — up to an hour. While a slot is free and runs are still going, the pass
  // now looks again every REFILL_POLL_MS: it plans afresh and hands the free
  // slots to the repos without a run, in repo order. Budgets, pace and
  // due-ness are checked inside runRepo as for any other run.
  const pending = groupByRepo(steps);
  const running = new Set<Promise<void>>();
  /** Repo ids with a run in progress — never a second one beside it. */
  const busy = new Set<string>();
  let refill: Promise<"refill"> | null = null;
  while (pending.length > 0 || running.size > 0) {
    let free = false;
    while (pending.length > 0 && !halted) {
      const live = await getWorkerState();
      if (!live.enabled) {
        pending.length = 0; // switched off: start no further run
        break;
      }
      if (running.size >= live.maxParallel) break;
      const group = pending.shift() as PlannedStep[];
      const repoId = group[0].repo.id;
      if (busy.has(repoId)) continue;
      busy.add(repoId);
      const run: Promise<void> = runRepo(group).finally(() => {
        running.delete(run);
        busy.delete(repoId);
      });
      running.add(run);
    }
    if (running.size === 0) break;
    if (pending.length === 0 && !halted && deps.refillTick) {
      const live = await getWorkerState();
      free = live.enabled && running.size < live.maxParallel;
    }
    if (free && refill === null) {
      refill = deps.refillTick!().then(() => "refill" as const);
    }
    const woke = await Promise.race<unknown>(refill ? [...running, refill] : [...running]);
    if (woke !== "refill") continue;
    refill = null;
    if (halted) continue;
    const live = await getWorkerState();
    if (!live.enabled || running.size >= live.maxParallel) continue;
    const fresh = planRun(await listRepos(), await listTaskTypes(), deps.now());
    pending.push(...groupByRepo(fresh).filter((g) => !busy.has(g[0].repo.id)));
    // bug-052: Runs are still going here — their working copies must not be
    // reset under them, so the preview leaves the busy repos as they are.
    await deps.updatePreview(new Set(busy)).catch(() => {
      /* best-effort, as at the start of the pass */
    });
  }
  await deps.clearRunningStep(); // no step running after the pass
  if (failure !== null) throw failure;

  // A pass that wrote nothing is about to pause, and a pause nobody can explain
  // is what req-020 is about: say so once. This covers both ways a pass can end
  // up empty — nothing was due at all, and every step that was due had nothing
  // to do. A rate-limited or auth-expired pass already wrote its own row, so it
  // is not silent.
  //
  // req-021: consecutive idle passes collapse into ONE growing row instead of a
  // new "nichts zu tun" line every 5 minutes. The row keeps the phase's start
  // ("seit …") and moves its "zuletzt geprüft" forward; upsertIdle does the
  // merge, so a real entry in between breaks the summary and the next idle pass
  // starts a fresh one.
  if (logged === 0 && pauseUntilMs === null) {
    const at = deps.now().toISOString();
    const [newest] = await log.list(0, 1);
    const since =
      newest && isIdleSummary(newest) ? newest.startedAt : at;
    await log.upsertIdle({
      startedAt: since,
      endedAt: at,
      repo: null,
      taskType: null,
      status: "idle",
      message: idleSummaryMessage(since, at),
      md: null, // no step ran, so there is no file to name (req-015)
    });
  }

  // req-022: refresh "Nächste Aktivitäten" after every pass — a real execution
  // changed what is waiting, and even an idle pass can mean a schedule's window
  // just opened or closed. Skipped during a rate-limit or auth-expired pause:
  // nothing changed that the preview cares about, and it would only add load
  // right when the account is already throttled or unauthenticated.
  if (pauseUntilMs === null) {
    await deps.updatePreview().catch(() => {
      /* best-effort: a stale preview must never break the pass itself */
    });
  }

  return {
    succeeded,
    pauseUntil: pauseUntilMs ?? undefined,
    pauseReason: pauseReason ?? undefined,
  };
}

/**
 * Is the stored pause window still the one the loop wrote? Compared as an
 * INSTANT, not as text: the value travels through the store (Postgres
 * timestamptz) and can come back formatted differently for the same moment.
 */
function isOwnPause(stored: string | null, ownMs: number): boolean {
  if (!stored) return false;
  const t = new Date(stored).getTime();
  return Number.isFinite(t) && Math.abs(t - ownMs) < 1000;
}

/**
 * Wait out a pause the loop has just written to the status store — in slices of
 * PAUSE_POLL_MS, looking up between them whether the pause still stands
 * (bug-022).
 *
 * Before the fix the loop slept the whole window in one go, so `pause_until`
 * was merely the DISPLAY of the pause: clearing it in the database left the
 * worker asleep for the remaining hours while the start page fell back to
 * "Leerlauf — nichts zu tun". It is now the SOURCE of the pause. Between slices
 * the stored value is compared with `ownMs`, the instant the loop wrote itself,
 * so only a human's change counts — the loop never reads back its own pause as
 * an intervention. Any deviation (cleared, shortened, moved) ends the wait. The
 * main switch is watched the same way: turned off and on again during a pause,
 * it ends the wait too.
 *
 * Returns whether the stored window is still the loop's own one, i.e. whether
 * the caller may clear it — a window a human put there belongs to that human.
 */
async function sleepThroughPause(
  untilMs: number,
  deps: LoopDeps,
): Promise<boolean> {
  let sawDisabled = false;
  for (;;) {
    const remaining = untilMs - deps.now().getTime();
    if (remaining <= 0) return true; // waited it out: ours to clear
    await deps.sleep(Math.min(PAUSE_POLL_MS, remaining));

    // A store that hiccups must never cut a pause short: an unreadable value
    // counts as unchanged, and the next slice looks again.
    let stored: string | null;
    try {
      stored = await deps.getPauseUntil();
    } catch {
      continue;
    }
    if (!isOwnPause(stored, untilMs)) return false;

    try {
      if (await deps.isEnabled()) {
        if (sawDisabled) return true; // off and on again: pick the work up now
      } else {
        sawDisabled = true;
      }
    } catch {
      /* ignore: the switch is checked again at the start of the next pass */
    }
  }
}

/**
 * Endless loop. After a pass that got nothing done — nothing was due, or every
 * step failed — wait EMPTY_PAUSE_MS before looking again (bug-002).
 */
export async function runForever(deps: LoopDeps = defaultDeps): Promise<void> {
  const stepCounter = { n: 0 };
  // eslint-disable-next-line no-constant-condition
  while (true) {
    let result: PassResult = { succeeded: 0 };
    try {
      result = await runOnce(stepCounter, deps);
    } catch (err) {
      // A whole pass failed unexpectedly: never let the loop die. Clear any
      // stuck running status and pause before trying again.
      // eslint-disable-next-line no-console
      console.error("[worker] pass failed:", err);
      try {
        await deps.clearRunningStep();
      } catch {
        /* ignore */
      }
    }

    if (result.pauseUntil !== undefined) {
      // A rate limit, an expired login, or a network abort was hit (req-029,
      // bug-019, req-038): wait until it resolves (not the 5-minute empty
      // pause) and show WHY, so the card reads "Pause wegen Rate-Limit bis
      // HH:MM", "Pause wegen abgelaufener Anmeldung bis HH:MM", or "Pause wegen
      // Netzabbruch bis HH:MM". The .md is untouched in ready/, so the queue
      // retries after.
      const untilMs = Math.max(result.pauseUntil, deps.now().getTime());
      const until = new Date(untilMs).toISOString();
      await deps.setPauseUntil(until, result.pauseReason ?? RATE_LIMIT_PAUSE_PREFIX);
      // Sliced, so clearing pause_until (after a `claude login`, say) gets the
      // worker going again instead of leaving it asleep for hours (bug-022).
      if (await sleepThroughPause(untilMs, deps)) await deps.setPauseUntil(null);
      continue;
    }

    if (result.succeeded === 0) {
      // Record the pause window so the start page can show "Pause bis HH:MM".
      const untilMs = deps.now().getTime() + EMPTY_PAUSE_MS;
      await deps.setPauseUntil(new Date(untilMs).toISOString());
      if (await sleepThroughPause(untilMs, deps)) await deps.setPauseUntil(null);
    }
  }
}
