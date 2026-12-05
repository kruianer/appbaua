// How many repos the worker may work on at the same time (req-061). Pure, so
// the setting in the browser and the store on the server share the same bounds.

/** Default and bounds of the parallel-runs limit. 1 = one after the other. */
export const DEFAULT_MAX_PARALLEL = 1;
export const MIN_PARALLEL = 1;
export const MAX_PARALLEL = 8;

/**
 * A stored or submitted limit, made safe to use: whole number within
 * MIN_PARALLEL..MAX_PARALLEL; anything unreadable falls back to the default.
 */
export function normalizeMaxParallel(value: unknown): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_MAX_PARALLEL;
  return Math.min(MAX_PARALLEL, Math.max(MIN_PARALLEL, Math.floor(n)));
}
