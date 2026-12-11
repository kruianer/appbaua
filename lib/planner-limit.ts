// Das Vorzugslimit des Planers (req-073): wie viele unbearbeitete Requirements
// höchstens in ready/ eines Repos liegen dürfen, bevor der Planer nichts mehr
// übergibt und auf den Worker wartet. Für alle Repos gemeinsam, in den
// Einstellungen setzbar — gleiches Muster wie das Tempo (req-065). Pure, damit
// Einstellungsseite und Store dieselben Grenzen und Meldungen benutzen.

/** Startwert (req-073). */
export const DEFAULT_PLANNER_LIMIT = 5;

/**
 * Grenzen: mindestens eines, sonst übergäbe der Planer nie etwas; höchstens 20
 * — so viele Kandidaten öffnet ein Lauf höchstens im Volltext (AC8).
 */
export const MIN_PLANNER_LIMIT = 1;
export const MAX_PLANNER_LIMIT = 20;

export type PlannerLimitCheck = { ok: true; limit: number } | { ok: false; error: string };

/** Prüft einen eingegebenen Wert. Ein unsinniger Wert wird abgelehnt. */
export function checkPlannerLimit(value: unknown): PlannerLimitCheck {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value.trim()) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || !Number.isInteger(n)) {
    return { ok: false, error: "Vorzugslimit: bitte eine ganze Zahl eintragen." };
  }
  if (n < MIN_PLANNER_LIMIT || n > MAX_PLANNER_LIMIT) {
    return { ok: false, error: `Vorzugslimit: erlaubt sind ${MIN_PLANNER_LIMIT} bis ${MAX_PLANNER_LIMIT}.` };
  }
  return { ok: true, limit: n };
}

/** Ein gespeicherter Wert, sicher gemacht: was fehlt oder nicht passt, gilt als Startwert. */
export function normalizePlannerLimit(value: unknown): number {
  const check = checkPlannerLimit(value);
  return check.ok ? check.limit : DEFAULT_PLANNER_LIMIT;
}
