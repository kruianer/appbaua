import type { Repo } from "./repos";
import type { TaskType } from "./task-types";
import { RECURRING_MD_LABEL } from "./run-log";
import {
  hasFileQueue,
  isTaskDue,
  nextWindowStart,
  planQueue,
  type QueueItem,
} from "./scheduling";
import { sourceFor, readyDir, sortedMds } from "./task-source";
import { prepareRepoOnConvention, listReady, repoDir } from "./workspace";

// The "Nächste Aktivitäten" look-ahead (req-022) — since req-079 the very
// queue the worker works off, position for position, not a grouping of its
// own. Both come out of planQueue (scheduling.ts); this file adds the two
// things around it: reading which files actually wait in the repos' ready/
// folders, and turning the queue into the rows the Aktivität tab shows.
//
// Reading the files means cloning each active repo once and reading its
// ready/ folders, the same thing execute-step does right before a step runs.
// The worker loop does it whenever it plans — at the start of a pass, every
// time a run finishes, and on its look-ahead while slots are free — and
// stores the rows; the browser only ever reads them.
//
// bug-052: Ein Repo, in dem gerade ein Lauf arbeitet, wird hier NICHT
// vorbereitet. Vorbereiten heißt fetch + reset --hard + clean auf dieselbe
// Arbeitskopie, in der der Lauf steht — seit bug-046 schaut der Worker alle
// paar Minuten nach, solange Läufe gehen, und riss dabei jedem laufenden
// Paket die Übernahme nach in-progress/ und die noch nicht committete Arbeit
// weg. Für so ein Repo liest die Vorschau die Arbeitskopie, wie sie ist.

/**
 * One row of the preview. Bugs and Requirements show one row per waiting
 * file; every other task type only its next run (req-079, lifting bug-025's
 * rule that kept them out altogether).
 */
export type PreviewRow = {
  repo: string;
  taskType: string;
  mdName: string;
  due:
    | { kind: "queue"; position: number }
    | { kind: "at"; at: string }; // ISO
};

/** Which .md files wait for a repo × task type (sorted, oldest first). */
export type WaitingLookup = (repo: Repo, taskType: TaskType) => string[];

export type PreviewDeps = {
  prepareRepo: (url: string, token: string) => Promise<{ dir: string }>;
  listReady: typeof listReady;
  /** Die Arbeitskopie eines Repos, OHNE sie anzufassen (bug-052). */
  workDir: (url: string) => string;
};

const defaultDeps: PreviewDeps = {
  prepareRepo: prepareRepoOnConvention,
  listReady,
  workDir: (url) => repoDir(url),
};

/**
 * Read the waiting files of every active repo for every active task type with
 * a file queue. Prepares each repo at most once and never throws: a repo that
 * cannot be prepared simply has nothing waiting (its trouble already shows up
 * in the Verlauf from the real run, req-020).
 */
export async function readWaiting(
  repos: Repo[],
  taskTypes: TaskType[],
  token: string,
  deps: Partial<PreviewDeps> = {},
  /** Repo-IDs mit einem Lauf in Arbeit — deren Arbeitskopie bleibt, wie sie ist (bug-052). */
  busy: ReadonlySet<string> = new Set(),
): Promise<WaitingLookup> {
  const d: PreviewDeps = { ...defaultDeps, ...deps };
  const queueTypes = taskTypes.filter((t) => t.active && hasFileQueue(t));
  const files = new Map<string, string[]>();
  const key = (repoId: string, typeId: string) => `${repoId}\u0000${typeId}`;
  if (queueTypes.length > 0) {
    for (const repo of repos.filter((r) => r.active)) {
      let dir: string | null;
      if (busy.has(repo.id)) {
        dir = d.workDir(repo.url);
      } else {
        try {
          dir = (await d.prepareRepo(repo.url, token)).dir;
        } catch {
          dir = null; // unreachable: nothing waiting
        }
      }
      if (!dir) continue;
      for (const t of queueTypes) {
        const base = sourceFor(t.id).base;
        if (!base) continue;
        const names = await d.listReady(dir, readyDir(base)).catch(() => []);
        files.set(key(repo.id, t.id), sortedMds(names));
      }
    }
  }
  return (repo, taskType) => files.get(key(repo.id, taskType.id)) ?? [];
}

/** Does every waiting file of this type get its own row (bugs, requirements)? */
function showsEveryFile(taskType: TaskType): boolean {
  return sourceFor(taskType.id).kind === "file";
}

function rowOf(item: QueueItem, due: PreviewRow["due"]): PreviewRow {
  return {
    repo: item.repo.name,
    taskType: item.taskType.label,
    mdName: item.mdName ?? RECURRING_MD_LABEL,
    due,
  };
}

/**
 * The rows of the Warteliste (req-079): the queue in its own order, numbered
 * from 0 (= "als nächstes"). Bugs and Requirements keep every waiting entry;
 * every other type only its first, i.e. next, run. After the queue come the
 * active types that are not due right now, with their next window start —
 * same rule, one row per waiting bug/requirement, one for everything else.
 */
export function previewRows(
  queue: QueueItem[],
  repos: Repo[],
  taskTypes: TaskType[],
  now: Date,
  waiting: WaitingLookup,
): PreviewRow[] {
  const rows: PreviewRow[] = [];
  const shown = new Set<string>();
  for (const item of queue) {
    if (!showsEveryFile(item.taskType)) {
      if (shown.has(item.taskType.id)) continue;
      shown.add(item.taskType.id);
    }
    rows.push(rowOf(item, { kind: "queue", position: rows.length }));
  }

  for (const t of taskTypes) {
    if (!t.active || isTaskDue(t, now)) continue;
    const at = nextWindowStart(t, now);
    if (!at) continue;
    const later = planQueue(repos, [{ ...t, always: true }], now, {
      waiting,
      ranToday: () => false,
    });
    const items = showsEveryFile(t) ? later : later.slice(0, 1);
    for (const item of items) {
      rows.push(rowOf({ ...item, taskType: t }, { kind: "at", at: at.toISOString() }));
    }
  }
  return rows;
}
