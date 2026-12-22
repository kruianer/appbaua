import type { Repo } from "./repos";
import {
  SELF_ASSIGN_TASK_ID,
  type TaskType,
} from "./task-types";
import type { RunLogEntry } from "./run-log";
import { listRepos } from "./repo-service";
import { listTaskTypes } from "./task-service";
import { getWorkerState } from "./worker-state";
import { getRunLogStore, isIdleSummary } from "./run-log-store";
import {
  isTaskDue,
  pickNext,
  planQueue,
  ranTodayFrom,
  type QueueItem,
} from "./scheduling";
import {
  BUDGET_SKIP_PREFIX,
  BUDGET_TASK_LABELS,
  isBudgetExhausted,
  isBudgetGoverned,
  startOfWeek,
} from "./budget";
import { executeStep, parkedOnly, type StepDecision } from "./execute-step";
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
import { previewRows, readWaiting, type PreviewRow, type WaitingLookup } from "./preview";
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
   * Which .md files wait in the repos' ready/ folders (req-079) — read every
   * time the worker plans. `busy`: Repo-IDs mit einem Lauf in Arbeit — deren
   * Arbeitskopie darf dabei nicht zurückgesetzt werden (bug-052).
   */
  readWaiting: (
    repos: Repo[],
    taskTypes: TaskType[],
    busy: ReadonlySet<string>,
  ) => Promise<WaitingLookup>;
  /**
   * Store the Warteliste "Nächste Aktivitäten" (req-022). Written every time
   * the worker plans, from the very queue it then works off (req-079).
   */
  storePreview: (rows: PreviewRow[]) => Promise<void>;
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
};

const defaultDeps: LoopDeps = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => new Date(),
  runStep: (repo, taskType, recentLog) =>
    executeStep(repo, taskType, recentLog),
  setRunningStep,
  clearRunningStep,
  setPauseUntil,
  readWaiting: async (repos, taskTypes, busy) => {
    const token = process.env.GITHUB_TOKEN;
    if (!token) return () => []; // same precondition executeStep has for any real work
    return readWaiting(repos, taskTypes, token, {}, busy);
  },
  storePreview: (rows) => getPreviewStore().set(rows),
  getPauseUntil: async () => (await getWorkerStatusStore().get()).pauseUntil,
  isEnabled: async () => (await getWorkerState()).enabled,
  announcePause,
  refillTick: () =>
    new Promise((r) => {
      // unref: a pending look-ahead must never keep the process alive alone
      setTimeout(r, REFILL_POLL_MS).unref?.();
    }),
};

/**
 * Run exactly one pass over the current config. Returns how many steps actually
 * got work done, i.e. succeeded — a failed step is logged but does not count
 * as progress, so a permanently failing task cannot keep the loop from pausing
 * (bug-002). `stepCounter` is a mutable ref shared across passes so the
 * 1-in-10 error cadence is stable over time.
 *
 * req-079: the pass works off ONE queue — urgency first, repo priority second
 * (planQueue) — and every run does exactly one position of it. Whenever a run
 * ends, the queue is built afresh from the repos as they are now, so a bug
 * reported in the meantime goes straight in front of everything less urgent.
 * Two runs never share a repo; when the current stage only has busy repos
 * left, a free run starts on the next stage. The Warteliste is stored from
 * the same queue every time, so it shows the order the worker works in.
 */
export async function runOnce(
  stepCounter: { n: number },
  deps: LoopDeps = defaultDeps,
): Promise<PassResult> {
  const state = await getWorkerState();
  if (!state.enabled) return { succeeded: 0 }; // switch off: do nothing, log nothing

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
   * that.
   */
  let halted = false;
  /** The first unexpected failure of a run, rethrown once all runs ended. */
  let failure: unknown = null;

  /** Repo ids with a run in progress — never a second one beside it. */
  const busy = new Set<string>();
  /**
   * What this pass already took on (req-079): single positions, and whole
   * repo × task types whose step did not get done. Neither is planned again
   * before the next pass — that keeps a package that stays in ready/ from
   * coming straight back, and makes every pass end.
   */
  const tried = new Set<string>();
  const itemKey = (i: QueueItem) => `${i.repo.id}\u0000${i.taskType.id}\u0000${i.mdName ?? ""}`;
  const typeKey = (i: QueueItem) => `${i.repo.id}\u0000${i.taskType.id}\u0000*`;
  const triedType = (i: QueueItem) => {
    tried.add(typeKey(i));
  };
  const isTried = (i: QueueItem) => tried.has(itemKey(i)) || tried.has(typeKey(i));

  /**
   * Build the queue afresh (req-079) and store it as the Warteliste. The
   * working copies of busy repos are read as they are (bug-052).
   */
  const plan = async (): Promise<QueueItem[]> => {
    const [repos, taskTypes] = [await listRepos(), await listTaskTypes()];
    const now = deps.now();
    const waiting = await deps
      .readWaiting(repos, taskTypes, new Set(busy))
      .catch((): WaitingLookup => () => []);
    const recent = await log.list(0, 500);
    const queue = planQueue(repos, taskTypes, now, {
      waiting,
      ranToday: ranTodayFrom(recent, now),
      excluded: isTried,
    });
    await deps.storePreview(previewRows(queue, repos, taskTypes, now, waiting)).catch(() => {
      /* best-effort: a stale preview must never break the pass itself */
    });
    return queue;
  };

  /** One run: works off exactly ONE position of the queue (req-079). */
  const runItem = async (item: QueueItem): Promise<void> => {
    try {
      // req-061: once any run hit a rate limit or an expired login, the
      // whole worker pauses — no run starts another step.
      if (halted) return;
      const live = await getWorkerState();
      if (!live.enabled) return;

      // Re-check due-ness live, so a repo deactivated or a window that ended
      // since planning causes the step to be skipped.
      const freshRepos = await listRepos();
      const freshTypes = await listTaskTypes();
      const repoActive = freshRepos.some((r) => r.id === item.repo.id && r.active);
      const typeNow = freshTypes.find((t) => t.id === item.taskType.id);
      if (!repoActive || !typeNow || !isTaskDue(typeNow, deps.now())) {
        triedType(item);
        return;
      }

      // req-044: a repo's weekly budget covers Bugs+Requirements together. Once
      // it is used up, this repo's bug/requirement steps are skipped for the
      // rest of the week — other repos, and this repo's recurring task types,
      // are untouched (isBudgetGoverned only matches "bug"/"requirement").
      if (isBudgetGoverned(item.taskType.id) && item.repo.weeklyBudget != null) {
        const usedThisWeek = await log.countSuccessSince(
          item.repo.name,
          BUDGET_TASK_LABELS,
          startOfWeek(deps.now()).toISOString(),
        );
        if (isBudgetExhausted(item.repo.weeklyBudget, usedThisWeek)) {
          const at = deps.now().toISOString();
          await log.upsertBudgetSkip({
            startedAt: at,
            endedAt: at,
            repo: item.repo.name,
            taskType: null,
            status: "idle", // not "error": nothing failed, the budget just ran out
            message:
              `${BUDGET_SKIP_PREFIX} (${usedThisWeek}/${item.repo.weeklyBudget}) — ` +
              "Bugs und Requirements werden übersprungen, bis die Woche vorbei ist.",
            md: null,
          });
          logged += 1; // this pass had a reason, not nothing to do (req-020)
          triedType(item);
          return;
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
        item.taskType.id === SELF_ASSIGN_TASK_ID &&
        item.repo.weeklyBudget != null
      ) {
        const usedThisWeek = await log.countSuccessSince(
          item.repo.name,
          BUDGET_TASK_LABELS,
          startOfWeek(deps.now()).toISOString(),
        );
        if (isBudgetExhausted(item.repo.weeklyBudget, usedThisWeek)) {
          triedType(item);
          return;
        }
      }

      const startedAt = deps.now().toISOString();
      await deps.setRunningStep(item.repo.name, item.taskType.label, startedAt);
      stepCounter.n += 1;

      // A step must never crash the whole loop or leave the status stuck on
      // "running": any thrown error becomes a logged "error" entry, and the
      // running step is always cleared afterwards.
      let decision: StepDecision;
      try {
        const recent = await log.list(0, 500);
        // req-061: whatever the step publishes live (.md, output, model)
        // lands on THIS repo's run, not on another one running alongside.
        decision = await inRunOf(item.repo.name, () =>
          deps.runStep(item.repo, item.taskType, recent),
        );
      } catch (err) {
        decision = { kind: "error", message: `Schritt abgebrochen: ${String(err)}` };
      } finally {
        await deps.clearRunningStep(item.repo.name);
      }
      const endedAt = deps.now().toISOString();

      // A step that did not get its item done must not be planned again
      // in this pass (req-079): the queue is rebuilt after every run, and a
      // package that stays in ready/ — or a recurring type that failed —
      // would otherwise come right back to the front. A package that failed
      // and now lies in failed/ blocks only itself — already marked when it
      // was picked —, not the other packages of its repo (bug-061).
      if (decision.kind !== "success" && !parkedOnly(decision)) triedType(item);

      if (decision.kind === "skip") {
        // Nothing to do for this repo x type (e.g. empty ready/, or already ran
        // today): no log entry, does not count as work done.
        return;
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
          repo: item.repo.name,
          taskType: item.taskType.label,
          status: "idle", // not "error": nothing failed, we are waiting
          message: redact(decision.message),
          md: decision.md ?? null,
          diagnostics: seenFor(decision),
        });
        // req-061: the limit belongs to the account, not to this repo — every
        // other run would hit the same wall, so the whole worker stops
        // starting work. The latest resume time among them wins.
        halted = true;
        if (pauseUntilMs !== null && pauseUntilMs > decision.pauseUntil) return;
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
        return;
      }

      await log.append({
        startedAt,
        endedAt,
        repo: item.repo.name,
        taskType: item.taskType.label,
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
    } catch (err) {
      halted = true;
      if (failure === null) failure = err;
    }
  };

  // req-061: up to `maxParallel` runs at the same time, one per repo. The limit
  // and the main switch are re-read before every new run, so changing either
  // takes effect on the next free slot.
  //
  // req-079: whenever a run ends, the queue is built afresh — while the
  // others keep running — and the free slots go to its first positions whose
  // repo is not busy.
  //
  // bug-046: while a slot is free but the queue has nothing for it, the pass
  // looks again every REFILL_POLL_MS, so a repo that gets work while long
  // runs are going does not wait for the whole pass to end.
  let queue = await plan();
  const running = new Set<Promise<void>>();
  let refill: Promise<"refill"> | null = null;
  let switchedOff = false;
  for (;;) {
    while (!halted && !switchedOff) {
      const live = await getWorkerState();
      if (!live.enabled) {
        switchedOff = true; // switched off: start no further run
        break;
      }
      if (running.size >= live.maxParallel) break;
      const next = pickNext(queue, busy);
      if (!next) break;
      tried.add(itemKey(next));
      queue = queue.filter((i) => !isTried(i));
      const repoId = next.repo.id;
      busy.add(repoId);
      const run: Promise<void> = runItem(next).finally(() => {
        running.delete(run);
        busy.delete(repoId);
      });
      running.add(run);
    }
    if (running.size === 0) break;

    let free = false;
    if (!halted && !switchedOff && deps.refillTick && pickNext(queue, busy) === null) {
      const live = await getWorkerState();
      free = live.enabled && running.size < live.maxParallel;
    }
    if (free && refill === null) {
      refill = deps.refillTick!().then(() => "refill" as const);
    }
    const woke = await Promise.race<unknown>(refill ? [...running, refill] : [...running]);
    if (woke === "refill") refill = null;
    if (halted || switchedOff) continue;
    if (!(await getWorkerState()).enabled) {
      switchedOff = true;
      continue;
    }
    // A run ended (or the look-ahead is due): plan anew from the repos as
    // they are now, while the other runs keep going.
    queue = await plan();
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
