import {
  SELF_ASSIGN_TASK_ID,
  type DaySchedule,
  type TaskType,
  type Weekday,
  WEEKDAYS,
  isOvernightWindow,
  isWithinWindow,
  toMinutes,
} from "./task-types";
import type { Repo } from "./repos";
import type { RunLogEntry } from "./run-log";
import {
  isQueueDriven,
  ranTodayForRepo,
  runsOncePerDay,
  sourceFor,
} from "./task-source";

// Pure scheduling helpers for the worker loop (req-004). "Now" is passed in so
// this is deterministic and unit-testable.

/** JS getDay() is 0=Sunday..6=Saturday; map to our Mon-first Weekday. */
export function weekdayOf(now: Date): Weekday {
  const map: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return map[now.getDay()];
}

/** Minutes since midnight for a Date (local time). */
export function minutesOfDay(now: Date): number {
  return now.getHours() * 60 + now.getMinutes();
}

/** The weekday before the given one (Mon-first list, so mon -> sun). */
export function previousWeekday(day: Weekday): Weekday {
  const i = WEEKDAYS.indexOf(day);
  return WEEKDAYS[(i + WEEKDAYS.length - 1) % WEEKDAYS.length];
}

/** Does today's own window cover `nowMin`? An enabled day with no window is all-day. */
function coversNow(ds: DaySchedule | undefined, nowMin: number): boolean {
  if (!ds || !ds.enabled) return false;
  const start = toMinutes(ds.start);
  const end = toMinutes(ds.end);
  if (start === null || end === null) return true; // enabled, no window = all day
  return isWithinWindow(nowMin, start, end);
}

/**
 * Does yesterday's window still run into today? Only a window over midnight
 * (22:00–06:00) does, and only up to its end. An all-day yesterday stops at
 * midnight.
 */
function spillsIntoToday(ds: DaySchedule | undefined, nowMin: number): boolean {
  if (!ds || !ds.enabled) return false;
  const start = toMinutes(ds.start);
  const end = toMinutes(ds.end);
  if (start === null || end === null) return false;
  return isOvernightWindow(start, end) && nowMin <= end;
}

/**
 * Is this task type due to run right now? Inactive => never. always => yes.
 * Otherwise the current weekday must be enabled and (if a window is set) the
 * current time must fall within [start, end]; an enabled day with no window is
 * all-day.
 *
 * A window whose end lies before its start runs over midnight (bug-004): it
 * covers both sides of midnight on its own weekday AND reaches into the
 * following day, so Monday 22:00–06:00 is due on Monday 23:30 and on Tuesday
 * 02:00.
 */
export function isTaskDue(t: TaskType, now: Date): boolean {
  if (!t.active) return false;
  if (t.always) return true;
  const day = weekdayOf(now);
  const nowMin = minutesOfDay(now);
  if (coversNow(t.schedule[day], nowMin)) return true;
  return spillsIntoToday(t.schedule[previousWeekday(day)], nowMin);
}

/**
 * When a scheduled task type next becomes due, as a Date (req-022 preview).
 * Null for "always" (there is no next window — see `queuePosition` for those)
 * and for a type that is due right now (the preview calls that "als nächstes").
 * Searches up to 8 days ahead — enough for any weekly schedule, including one
 * whose only enabled day is the same weekday next week.
 */
export function nextWindowStart(t: TaskType, now: Date): Date | null {
  if (!t.active || t.always) return null;
  if (isTaskDue(t, now)) return null; // due right now, not "next"

  for (let dayOffset = 0; dayOffset <= 8; dayOffset++) {
    const day = new Date(now);
    day.setDate(day.getDate() + dayOffset);
    const weekday = weekdayOf(day);
    const ds = t.schedule[weekday];
    if (!ds?.enabled) continue;
    const start = toMinutes(ds.start);
    // both-null = all day: due from local midnight of that day.
    const startMin = start ?? 0;
    const candidate = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      Math.floor(startMin / 60),
      startMin % 60,
      0,
      0,
    );
    if (candidate.getTime() > now.getTime()) return candidate;
  }
  return null;
}

/**
 * One position of the worker's work queue (req-079): a repo × task type, and
 * for a type with a file queue the waiting .md it stands for. `mdName` is null
 * for every type without a file queue — those stand in the queue with their
 * one next run per repo.
 */
export type QueueItem = { repo: Repo; taskType: TaskType; mdName: string | null };

/** What the queue needs to know about the repos beyond their settings. */
export type QueueFacts = {
  /** The .md files waiting in ready/ for this repo × queue-driven type. */
  waiting: (repo: Repo, taskType: TaskType) => readonly string[];
  /** Did this type (without a file queue) already run here today? */
  ranToday: (repo: Repo, taskType: TaskType) => boolean;
  /** Items this pass already tried and must not plan again (req-079). */
  excluded?: (item: QueueItem) => boolean;
};

/** Does this task type work off a queue of .md files (bug, requirement, …)? */
export function hasFileQueue(taskType: TaskType): boolean {
  return isQueueDriven(sourceFor(taskType.id).kind);
}

/**
 * The worker's work queue (req-079): urgency first, repo priority second.
 * Task types are the OUTER loop — every repo's bugs before any repo's
 * requirements, and so on in the Tasks menu's order — repos the INNER loop,
 * in the repo list's order. This replaces bug-008's repo-outer order
 * entirely; the preview shows this very list, so there is no second order.
 *
 * Only active repos and active+due task types take part. A type with a file
 * queue contributes one item per waiting .md (oldest first, as execute-step
 * picks them); every other type one item per repo — unless it already ran
 * there today, then it counts as done for that repo. Selbstauftrag also needs
 * the repo's own switch (req-047).
 */
export function planQueue(
  repos: Repo[],
  taskTypes: TaskType[],
  now: Date,
  facts: QueueFacts,
): QueueItem[] {
  const activeRepos = repos.filter((r) => r.active);
  const dueTypes = taskTypes.filter((t) => isTaskDue(t, now));
  const queue: QueueItem[] = [];
  const add = (item: QueueItem) => {
    if (!facts.excluded?.(item)) queue.push(item);
  };
  for (const taskType of dueTypes) {
    const fileQueue = hasFileQueue(taskType);
    for (const repo of activeRepos) {
      if (taskType.id === SELF_ASSIGN_TASK_ID && !repo.selfAssign) continue;
      if (fileQueue) {
        for (const mdName of [...facts.waiting(repo, taskType)].sort()) {
          add({ repo, taskType, mdName });
        }
      } else if (!facts.ranToday(repo, taskType)) {
        add({ repo, taskType, mdName: null });
      }
    }
  }
  return queue;
}

/**
 * The "already ran today" fact from the run log (req-079): true for a type
 * that runs at most once per repo and day and has a success today. A type
 * like the Handbuch, which may run again as long as pages wait, never counts
 * as done here — the pass's own exclusions keep it from repeating.
 */
export function ranTodayFrom(
  entries: RunLogEntry[],
  now: Date,
): QueueFacts["ranToday"] {
  return (repo, taskType) =>
    runsOncePerDay(sourceFor(taskType.id)) &&
    ranTodayForRepo(entries, repo.name, taskType.label, now);
}

/**
 * The next item for a free run (req-079): the first one whose repo no run is
 * working on — two runs never share a repo. When the current stage only has
 * busy repos left, this is simply the first item of the next stage.
 */
export function pickNext(
  queue: QueueItem[],
  busy: ReadonlySet<string>,
): QueueItem | null {
  return queue.find((item) => !busy.has(item.repo.id)) ?? null;
}

// re-export for callers that only need the weekday list
export { WEEKDAYS };
