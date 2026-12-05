// req-053: how long the worker keeps repairing a package whose test gate is
// red. Until then it had exactly one repair attempt, and a package that would
// have made it with a second one was parked until somebody noticed.
//
// It keeps going as long as it gets somewhere — measured by the NUMBER of
// failing checks, never by their text (the same text can have another cause).
// Two attempts in a row without fewer failures mean it is going in circles.
// And no matter how well it goes, five attempts per package are the end: a
// hundred failures fixed one per attempt would eat most of the subscription.
//
// The cap is per package on purpose: the history lives inside one step, so the
// next package starts with all five again and one stubborn package cannot use
// up the attempts of every other one.

/** At most this many repair attempts per package (req-053). */
export const MAX_REPAIR_ATTEMPTS = 5;

/** Attempts in a row without fewer failures after which the worker stops. */
export const MAX_ATTEMPTS_WITHOUT_PROGRESS = 2;

/** What the Verlauf says when the worker gave up for lack of progress. */
export const GIVE_UP_NO_PROGRESS_MESSAGE = "zu wenig Fortschritt";

/** What the Verlauf says when the worker gave up at the cap. */
export const GIVE_UP_LIMIT_MESSAGE = `Obergrenze von ${MAX_REPAIR_ATTEMPTS} Reparaturversuchen erreicht`;

export type RepairDecision = "repair" | "no-progress" | "limit";

/**
 * Repair once more, or give up — and why. `history` holds the failure counts
 * of a red gate: the first check, then one entry per repair attempt. A count
 * that could not be read (null) is no evidence of progress.
 */
export function nextRepair(history: (number | null)[]): RepairDecision {
  let stalled = 0;
  for (let i = history.length - 1; i > 0; i--) {
    const prev = history[i - 1];
    const cur = history[i];
    if (cur != null && prev != null && cur < prev) break;
    stalled += 1;
  }
  // Going in circles is the more telling cause, so it is named first even when
  // the cap is reached at the same moment.
  if (stalled >= MAX_ATTEMPTS_WITHOUT_PROGRESS) return "no-progress";
  if (history.length - 1 >= MAX_REPAIR_ATTEMPTS) return "limit";
  return "repair";
}

/**
 * The Verlauf note for a worker that gave up (req-053): the cause, the number
 * of attempts and how the failure count moved, e.g.
 * "aufgegeben nach 3 Reparaturversuchen, zu wenig Fortschritt (fehlschlagende
 * Prüfungen: 12 → 5 → 5 → 5)".
 */
export function giveUpNote(
  decision: Exclude<RepairDecision, "repair">,
  history: (number | null)[],
): string {
  const attempts = history.length - 1;
  const cause =
    decision === "limit" ? GIVE_UP_LIMIT_MESSAGE : GIVE_UP_NO_PROGRESS_MESSAGE;
  const counts = history.map((n) => (n == null ? "?" : String(n))).join(" → ");
  return `aufgegeben nach ${attempts} Reparaturversuch${
    attempts === 1 ? "" : "en"
  }, ${cause} (fehlschlagende Prüfungen: ${counts})`;
}
