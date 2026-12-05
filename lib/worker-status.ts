// Live worker status (req-005): the currently running step and/or the pause
// window. Written by the worker loop, read by the start page. Same store-seam
// pattern as the other lists.

import { AsyncLocalStorage } from "node:async_hooks";
import { promises as fs } from "node:fs";
import path from "node:path";
import { redact } from "./redact";

/**
 * One run in progress (req-061): the worker can work on several repos at the
 * same time, one run per repo. Same details the single running step had.
 */
export type RunningStep = {
  repo: string;
  taskType: string;
  md: string | null;
  output: string | null;
  model: string | null;
  startedAt: string; // ISO
};

export type WorkerStatus = {
  currentRepo: string | null;
  currentType: string | null;
  /**
   * Filename of the .md the running step is working on (req-008), e.g.
   * "req-042-beispiel.md". Null for recurring types, which have no file.
   */
  currentMd: string | null;
  /**
   * Live tail of the Claude-Code output of the running step (req-008): the
   * last ~50 lines, rewritten at most about once per second. Null when no step
   * is running — the finished result lives in the run log (req-004).
   */
  currentOutput: string | null;
  /**
   * The model the running step's Claude call actually reported using (req-027),
   * read from the event stream's own "init" event — the real model, not merely
   * the one requested. Null until that event arrives, and whenever no step runs.
   */
  currentModel: string | null;
  stepStartedAt: string | null; // ISO
  pauseUntil: string | null; // ISO
  /**
   * Why the worker is paused, when the reason is special enough to show (req-029:
   * a rate limit). Null for the ordinary 5-minute empty pause — the card then
   * shows its usual "Pause bis HH:MM".
   */
  pauseReason: string | null;
  /**
   * Every run in progress, in the order they started (req-061). The single
   * `current*` fields above mirror the first of them, for readers that only
   * know one. Optional so a status from before req-061 still reads.
   */
  runs?: RunningStep[];
};

export const EMPTY_STATUS: WorkerStatus = {
  currentRepo: null,
  currentType: null,
  currentMd: null,
  currentOutput: null,
  currentModel: null,
  stepStartedAt: null,
  pauseUntil: null,
  pauseReason: null,
  runs: [],
};

/**
 * The runs of a status — also of one written before req-061, which only knew
 * the single `current*` step.
 */
export function runsOf(status: WorkerStatus): RunningStep[] {
  if (status.runs && status.runs.length > 0) return status.runs;
  if (!status.currentRepo || !status.currentType) return [];
  return [
    {
      repo: status.currentRepo,
      taskType: status.currentType,
      md: status.currentMd,
      output: status.currentOutput,
      model: status.currentModel,
      startedAt: status.stepStartedAt ?? new Date(0).toISOString(),
    },
  ];
}

/** The status with `runs` replaced and the single `current*` fields mirroring the first run. */
function withRuns(status: WorkerStatus, runs: RunningStep[]): WorkerStatus {
  const first = runs[0];
  return {
    ...status,
    runs,
    currentRepo: first?.repo ?? null,
    currentType: first?.taskType ?? null,
    currentMd: first?.md ?? null,
    currentOutput: first?.output ?? null,
    currentModel: first?.model ?? null,
    stepStartedAt: first?.startedAt ?? null,
  };
}

/**
 * Several runs write the one status row at the same time (req-061). Each
 * change is a read-modify-write, so they are queued one after the other —
 * otherwise one run's write would wipe out what another just wrote.
 */
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(change: () => Promise<T>): Promise<T> {
  const next = queue.then(change);
  queue = next.catch(() => {});
  return next;
}

/**
 * Which repo's run the current async call chain belongs to (req-061). The
 * live details (.md, output, model) are written from deep inside a step,
 * which does not know about other runs; this tells them whose row to touch.
 */
const runContext = new AsyncLocalStorage<string>();

/** Run `fn` as part of `repo`'s run: live details it writes land on that run. */
export function inRunOf<T>(repo: string, fn: () => Promise<T>): Promise<T> {
  return runContext.run(repo, fn);
}

export interface WorkerStatusStore {
  get(): Promise<WorkerStatus>;
  set(status: WorkerStatus): Promise<WorkerStatus>;
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "worker-status.json");

export function createFileWorkerStatusStore(): WorkerStatusStore {
  return {
    async get() {
      try {
        const raw = await fs.readFile(DATA_FILE, "utf8");
        const parsed = { ...EMPTY_STATUS, ...JSON.parse(raw) } as WorkerStatus;
        return { ...parsed, runs: Array.isArray(parsed.runs) ? parsed.runs : [] };
      } catch {
        return { ...EMPTY_STATUS };
      }
    },
    async set(status) {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(DATA_FILE, JSON.stringify(status, null, 2), "utf8");
      return status;
    },
  };
}

export function createMemoryWorkerStatusStore(
  initial: WorkerStatus = EMPTY_STATUS,
): WorkerStatusStore {
  let status = { ...initial };
  return {
    async get() {
      return { ...status };
    },
    async set(next) {
      status = { ...next };
      return { ...status };
    },
  };
}

function createDefaultWorkerStatusStore(): WorkerStatusStore {
  if (process.env.DATABASE_URL || process.env.PGHOST) {
    const { createPgWorkerStatusStore } =
      require("./pg-store") as typeof import("./pg-store");
    return createPgWorkerStatusStore();
  }
  return createFileWorkerStatusStore();
}

let active: WorkerStatusStore | null = null;

export function getWorkerStatusStore(): WorkerStatusStore {
  if (!active) active = createDefaultWorkerStatusStore();
  return active;
}

export function setWorkerStatusStore(store: WorkerStatusStore): void {
  active = store;
}

// Convenience mutators used by the worker loop.

/**
 * A run starts a step (req-061: one of possibly several). Replaces that repo's
 * earlier step, leaves the other runs alone, and ends any pause display.
 */
export async function setRunningStep(
  repo: string,
  taskType: string,
  startedAt: string,
): Promise<void> {
  await serialized(async () => {
    const store = getWorkerStatusStore();
    const s = await store.get();
    const others = runsOf(s).filter((r) => r.repo !== repo);
    const run: RunningStep = {
      repo,
      taskType,
      md: null, // filled in once the step picked its file (req-008)
      output: null,
      model: null, // filled in once the Claude call reports it (req-027)
      startedAt,
    };
    await store.set(
      withRuns({ ...s, pauseUntil: null, pauseReason: null }, [...others, run]),
    );
  });
}

/** Ends `repo`'s step — or, without a repo, every run's (req-061). */
export async function clearRunningStep(repo?: string): Promise<void> {
  await serialized(async () => {
    const store = getWorkerStatusStore();
    const s = await store.get();
    const left = repo === undefined ? [] : runsOf(s).filter((r) => r.repo !== repo);
    const next = withRuns(s, left);
    // The model shown last stays in the row as before; the dashboard hides it
    // once nothing runs.
    await store.set(left.length === 0 ? { ...next, currentModel: s.currentModel } : next);
  });
}

export async function setPauseUntil(
  iso: string | null,
  reason: string | null = null,
): Promise<void> {
  await serialized(async () => {
    await getWorkerStatusStore().set({
      ...EMPTY_STATUS,
      pauseUntil: iso,
      pauseReason: iso ? reason : null,
    });
  });
}

/**
 * A run hit a rate limit or an expired login while others are still finishing
 * their step (req-061): the worker as a whole pauses right away, so the page
 * says so now — not only once the last run has ended. The runs still finishing
 * stay listed; none of them starts another step.
 */
export async function announcePause(iso: string, reason: string | null): Promise<void> {
  await serialized(async () => {
    const store = getWorkerStatusStore();
    const s = await store.get();
    await store.set({ ...s, pauseUntil: iso, pauseReason: reason });
  });
}

/**
 * Both mutators below only write while a step is actually running. The live
 * output arrives fire-and-forget from the Claude process, so a late write must
 * never resurrect the display of an already-finished step (req-008). With
 * several runs (req-061) they touch only the run they are called from; called
 * outside any run, they touch the first one.
 */
async function patchRunning(patch: Partial<RunningStep>): Promise<void> {
  const owner = runContext.getStore();
  await serialized(async () => {
    const store = getWorkerStatusStore();
    const s = await store.get();
    const runs = runsOf(s);
    const i = owner === undefined ? 0 : runs.findIndex((r) => r.repo === owner);
    if (i < 0 || i >= runs.length) return;
    const next = [...runs];
    next[i] = { ...next[i], ...patch };
    await store.set(withRuns(s, next));
  });
}

/** Name of the .md the running step works on, or null for recurring types. */
export async function setCurrentMd(md: string | null): Promise<void> {
  await patchRunning({ md });
}

/**
 * Latest tail of the running step's Claude output. Scrubbed on the way in: the
 * tail goes straight onto the start page, so a credential a tool echoed must
 * not travel with it (bug-003).
 */
export async function setCurrentOutput(text: string | null): Promise<void> {
  await patchRunning({ output: text === null ? null : redact(text) });
}

/** The model the running step's Claude call reports using (req-027). */
export async function setCurrentModel(model: string | null): Promise<void> {
  await patchRunning({ model });
}
