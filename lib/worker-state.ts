// Global worker on/off state (req-003). Same store-seam pattern as the other
// lists: file-backed for zero-infra dev, Postgres when configured, memory for
// tests. This only holds the desired state; the effect on a running worker is
// a separate concern (out of scope for req-003).

import { promises as fs } from "node:fs";
import path from "node:path";
import { DEFAULT_MAX_PARALLEL, normalizeMaxParallel } from "./parallel-limit";
import {
  checkRunTimeout,
  DEFAULT_RUN_TIMEOUT_MINUTES,
  formatRunTimeout,
  normalizeRunTimeout,
} from "./run-timeout";
import {
  checkBrDailyRuns,
  checkBrWeeklyRuns,
  DEFAULT_BR_DAILY_RUNS,
  DEFAULT_BR_WEEKLY_RUNS,
  normalizeBrDailyRuns,
  normalizeBrWeeklyRuns,
} from "./business-requirements-pace";
import {
  checkPlannerLimit,
  DEFAULT_PLANNER_LIMIT,
  MAX_PLANNER_LIMIT,
  normalizePlannerLimit,
} from "./planner-limit";

export {
  DEFAULT_MAX_PARALLEL,
  MAX_PARALLEL,
  MIN_PARALLEL,
  normalizeMaxParallel,
} from "./parallel-limit";

export type WorkerState = {
  enabled: boolean;
  /**
   * How many repos the worker may work on at the same time (req-061) — one
   * run per repo, never more runs than repos with work. Defaults to 1, the
   * strictly sequential behaviour from before.
   */
  maxParallel: number;
  /**
   * Wie lange ein Claude-Lauf höchstens dauern darf, in Minuten (req-063) —
   * für alle Repos gemeinsam und für den Chat. Standard vier Stunden.
   */
  runTimeoutMinutes: number;
  /**
   * Tempo des Task-Typs "Business Requirements" (req-065): Läufe pro Woche und
   * Repo, und wie viele davon am selben Tag stattfinden dürfen — für alle
   * Repos gemeinsam. Standard 20 pro Woche, 4 pro Tag.
   */
  brWeeklyRuns: number;
  brDailyRuns: number;
  /**
   * Vorzugslimit des Planers (req-073): ab so vielen unbearbeiteten
   * Requirements in ready/ eines Repos übergibt er nichts mehr — für alle
   * Repos gemeinsam. Startwert 5.
   */
  plannerLimit: number;
};

export const DEFAULT_WORKER_STATE: WorkerState = {
  enabled: true,
  maxParallel: DEFAULT_MAX_PARALLEL,
  runTimeoutMinutes: DEFAULT_RUN_TIMEOUT_MINUTES,
  brWeeklyRuns: DEFAULT_BR_WEEKLY_RUNS,
  brDailyRuns: DEFAULT_BR_DAILY_RUNS,
  plannerLimit: DEFAULT_PLANNER_LIMIT,
};

export interface WorkerStateStore {
  get(): Promise<WorkerState>;
  set(state: WorkerState): Promise<WorkerState>;
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "worker-state.json");

export function createFileWorkerStore(): WorkerStateStore {
  return {
    async get() {
      try {
        const raw = await fs.readFile(DATA_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return {
          enabled: parsed.enabled !== false,
          maxParallel: normalizeMaxParallel(parsed.maxParallel),
          runTimeoutMinutes: normalizeRunTimeout(parsed.runTimeoutMinutes),
          brWeeklyRuns: normalizeBrWeeklyRuns(parsed.brWeeklyRuns),
          brDailyRuns: normalizeBrDailyRuns(parsed.brDailyRuns),
          plannerLimit: normalizePlannerLimit(parsed.plannerLimit),
        };
      } catch {
        return { ...DEFAULT_WORKER_STATE }; // default: worker on
      }
    },
    async set(state) {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(DATA_FILE, JSON.stringify(state, null, 2), "utf8");
      return state;
    },
  };
}

export function createMemoryWorkerStore(
  initial: Partial<WorkerState> = {},
): WorkerStateStore {
  let state: WorkerState = { ...DEFAULT_WORKER_STATE, ...initial };
  return {
    async get() {
      return { ...state };
    },
    async set(next) {
      state = { ...next };
      return { ...state };
    },
  };
}

function createDefaultWorkerStore(): WorkerStateStore {
  if (process.env.DATABASE_URL || process.env.PGHOST) {
    const { createPgWorkerStore } =
      require("./pg-store") as typeof import("./pg-store");
    return createPgWorkerStore();
  }
  return createFileWorkerStore();
}

let active: WorkerStateStore | null = null;

export function getWorkerStore(): WorkerStateStore {
  if (!active) active = createDefaultWorkerStore();
  return active;
}

export function setWorkerStore(store: WorkerStateStore): void {
  active = store;
}

export async function getWorkerState(): Promise<WorkerState> {
  return getWorkerStore().get();
}

export async function setWorkerEnabled(enabled: boolean): Promise<WorkerState> {
  const current = await getWorkerStore().get();
  return getWorkerStore().set({ ...current, enabled });
}

/** Set how many repos may run at the same time (req-061). */
export async function setMaxParallel(value: unknown): Promise<WorkerState> {
  const current = await getWorkerStore().get();
  return getWorkerStore().set({ ...current, maxParallel: normalizeMaxParallel(value) });
}

/**
 * Setzt das Zeitlimit eines Laufs (req-063). Ein unsinniger Wert wird
 * abgelehnt: der Store bleibt unberührt, und `error` sagt warum — samt dem
 * Wert, der weiter gilt.
 */
export async function setRunTimeout(
  value: unknown,
): Promise<{ state: WorkerState; error?: string }> {
  const current = await getWorkerStore().get();
  const check = checkRunTimeout(value);
  if (!check.ok) {
    return {
      state: current,
      error: `${check.error} Es bleibt bei ${formatRunTimeout(current.runTimeoutMinutes)}.`,
    };
  }
  return {
    state: await getWorkerStore().set({ ...current, runTimeoutMinutes: check.minutes }),
  };
}

/** Das Zeitlimit, das ein jetzt beginnender Lauf mitbekommt (req-063), in ms. */
export async function getRunTimeoutMs(): Promise<number> {
  try {
    return (await getWorkerStore().get()).runTimeoutMinutes * 60_000;
  } catch {
    // Ein nicht lesbarer Store darf keinen Lauf verhindern.
    return DEFAULT_RUN_TIMEOUT_MINUTES * 60_000;
  }
}

/**
 * Setzt das Tempo der Business Requirements (req-065). Nur die genannten
 * Felder werden angefasst. Ist auch nur einer der Werte unsinnig (leer, keine
 * ganze Zahl, außerhalb der Grenzen), wird NICHTS gespeichert — der bisherige
 * Stand bleibt, und `error` sagt warum samt dem, was weiter gilt.
 */
export async function setBusinessRequirementsPace(input: {
  weeklyRuns?: unknown;
  dailyRuns?: unknown;
}): Promise<{ state: WorkerState; error?: string }> {
  const current = await getWorkerStore().get();
  const next = { ...current };
  const errors: string[] = [];
  if ("weeklyRuns" in input) {
    const check = checkBrWeeklyRuns(input.weeklyRuns);
    if (check.ok) next.brWeeklyRuns = check.runs;
    else errors.push(check.error);
  }
  if ("dailyRuns" in input) {
    const check = checkBrDailyRuns(input.dailyRuns);
    if (check.ok) next.brDailyRuns = check.runs;
    else errors.push(check.error);
  }
  if (errors.length) {
    return {
      state: current,
      error:
        `${errors.join(" ")} Es bleibt bei ${current.brWeeklyRuns} pro Woche ` +
        `und ${current.brDailyRuns} pro Tag.`,
    };
  }
  return { state: await getWorkerStore().set(next) };
}

/**
 * Setzt das Vorzugslimit des Planers (req-073). Ein unsinniger Wert wird
 * abgelehnt: nichts wird gespeichert, `error` sagt warum samt dem Wert, der
 * weiter gilt.
 */
export async function setPlannerLimit(
  value: unknown,
): Promise<{ state: WorkerState; error?: string }> {
  const current = await getWorkerStore().get();
  const check = checkPlannerLimit(value);
  if (!check.ok) {
    return { state: current, error: `${check.error} Es bleibt bei ${current.plannerLimit}.` };
  }
  return { state: await getWorkerStore().set({ ...current, plannerLimit: check.limit }) };
}

/** Das Vorzugslimit, das ein jetzt beginnender Planer-Lauf mitbekommt (req-073). */
export async function getPlannerLimit(): Promise<number> {
  try {
    return Math.min(MAX_PLANNER_LIMIT, (await getWorkerStore().get()).plannerLimit);
  } catch {
    // Ein nicht lesbarer Store darf keinen Lauf verhindern.
    return DEFAULT_PLANNER_LIMIT;
  }
}
