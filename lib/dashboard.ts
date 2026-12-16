import { type RunningStep, type WorkerStatus, runsOf } from "./worker-status";

// Pure derivation of the start-page worker status (req-005; the four tiles
// went away with req-081). Kept free of
// I/O so it is fully unit-testable; the API route feeds it the loaded data.

export type WorkerPhase = "running" | "pause" | "idle" | "stopped";

export type DashboardData = {
  phase: WorkerPhase;
  // running:
  currentRepo: string | null;
  currentType: string | null;
  /** .md the running step works on; null for recurring types (req-008). */
  currentMd: string | null;
  /** Live Claude output tail of the running step; null unless running (req-008). */
  currentOutput: string | null;
  /** Model the running step's Claude call reports using; null unless running (req-027). */
  currentModel: string | null;
  stepStartedAt: string | null;
  /**
   * Every run in progress, one per repo (req-061) — shown one below the
   * other. Empty unless running. The single fields above are the first one.
   */
  runs?: RunningStep[];
  // pause:
  pauseUntil: string | null;
  /** Why the worker is paused, when special (req-029: rate limit); else null. */
  pauseReason: string | null;
};

/**
 * Derive the display phase. "stopped" wins when the switch is off. Otherwise a
 * running step wins; else a pause window that is still in the future; else idle.
 */
export function derivePhase(
  enabled: boolean,
  status: WorkerStatus,
  now: Date,
): WorkerPhase {
  if (!enabled) return "stopped";
  // req-061: a pause announced while runs are still finishing their step wins —
  // the worker as a whole is paused; it just lets those runs end.
  if (status.pauseUntil && new Date(status.pauseUntil).getTime() > now.getTime()) {
    return "pause";
  }
  if (runsOf(status).length > 0) return "running";
  return "idle";
}

export function buildDashboard(input: {
  enabled: boolean;
  status: WorkerStatus;
  now: Date;
}): DashboardData {
  const { enabled, status, now } = input;
  const phase = derivePhase(enabled, status, now);
  // The md name and the live output belong to the running step only: once it is
  // over, the Aktivität tab must not show them any more (req-008) — even if a
  // late write left something behind in the status row.
  const running = phase === "running";
  return {
    phase,
    currentRepo: status.currentRepo,
    currentType: status.currentType,
    currentMd: running ? status.currentMd : null,
    currentOutput: running ? status.currentOutput : null,
    currentModel: running ? status.currentModel : null,
    stepStartedAt: status.stepStartedAt,
    // Shown while running — and during a pause, for the runs still finishing.
    runs: running || phase === "pause" ? runsOf(status) : [],
    pauseUntil: status.pauseUntil,
    pauseReason: phase === "pause" ? status.pauseReason : null,
  };
}
