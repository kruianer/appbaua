// Wie lange ein einzelner Claude-Lauf höchstens dauern darf (req-063). Pure,
// damit die Einstellung im Browser und der Store auf dem Server dieselben
// Grenzen und dieselben Meldungen benutzen.

/**
 * Standard vier Stunden (req-063): Mehrere Läufe brauchten über drei Stunden
 * und scheiterten an den bisherigen zwei.
 */
export const DEFAULT_RUN_TIMEOUT_MINUTES = 240;

/**
 * Eine Grenze bleibt zwingend: ohne Obergrenze könnte ein festgefressener Lauf
 * ein Repo tagelang blockieren; unter zehn Minuten schafft ein Lauf kaum etwas.
 */
export const MIN_RUN_TIMEOUT_MINUTES = 10;
export const MAX_RUN_TIMEOUT_MINUTES = 12 * 60;

export type RunTimeoutCheck =
  | { ok: true; minutes: number }
  | { ok: false; error: string };

/** "4 Std", "10 min", "4 Std 30 min" — für Einstellung und Verlauf. */
export function formatRunTimeout(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} Std` : `${h} Std ${m} min`;
}

/**
 * Prüft einen eingegebenen Wert in Minuten. Ein unsinniger Wert wird NICHT
 * zurechtgebogen, sondern abgelehnt — der bisherige bleibt stehen, und die
 * Meldung sagt warum (req-063).
 */
export function checkRunTimeout(value: unknown): RunTimeoutCheck {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) {
    return { ok: false, error: "Bitte eine Zahl eintragen." };
  }
  const minutes = Math.round(n);
  if (minutes < MIN_RUN_TIMEOUT_MINUTES) {
    return {
      ok: false,
      error: `Mindestens ${formatRunTimeout(MIN_RUN_TIMEOUT_MINUTES)} — ein Lauf braucht eine Grenze, aber eine, in der er etwas schaffen kann.`,
    };
  }
  if (minutes > MAX_RUN_TIMEOUT_MINUTES) {
    return {
      ok: false,
      error: `Höchstens ${formatRunTimeout(MAX_RUN_TIMEOUT_MINUTES)} — ein festgefressener Lauf muss irgendwann enden.`,
    };
  }
  return { ok: true, minutes };
}

/**
 * Ein gespeicherter Wert, sicher gemacht: was fehlt oder nicht passt (etwa aus
 * einer Fassung vor req-063), gilt als Standard.
 */
export function normalizeRunTimeout(value: unknown): number {
  const check = checkRunTimeout(value);
  return check.ok ? check.minutes : DEFAULT_RUN_TIMEOUT_MINUTES;
}
