// Das Tempo des Task-Typs "Business Requirements" (req-065): wie viele Läufe er
// je Repo und Woche bekommt und wie viele davon am selben Tag stattfinden
// dürfen. Pure, damit die Einstellung im Browser und der Store auf dem Server
// dieselben Grenzen und dieselben Meldungen benutzen — gleiches Muster wie das
// Zeitlimit eines Laufs (run-timeout.ts, req-063).

/**
 * Standard (req-065): 20 Läufe pro Woche, 4 am Tag. Mit zehn Business
 * Requirements je Lauf sind das 200 Entwürfe pro Woche und Repo — ein Dokument
 * mit 205 BRs ist in gut einer Woche durch statt in vier bis fünf.
 */
export const DEFAULT_BR_WEEKLY_RUNS = 20;
export const DEFAULT_BR_DAILY_RUNS = 4;

/**
 * Die Grenzen bleiben zwingend (req-065): fünfzig Wochenläufe sind
 * fünfhundert Entwürfe — mehr, als ein Dokument enthält; acht Läufe am Tag
 * sind das, was im Zeitlimit eines Laufs überhaupt zu schaffen ist.
 */
export const MIN_BR_WEEKLY_RUNS = 1;
export const MAX_BR_WEEKLY_RUNS = 50;
export const MIN_BR_DAILY_RUNS = 1;
export const MAX_BR_DAILY_RUNS = 8;

export type BrPace = { weeklyRuns: number; dailyRuns: number };

export const DEFAULT_BR_PACE: BrPace = {
  weeklyRuns: DEFAULT_BR_WEEKLY_RUNS,
  dailyRuns: DEFAULT_BR_DAILY_RUNS,
};

export type BrRunsCheck = { ok: true; runs: number } | { ok: false; error: string };

function checkRuns(
  value: unknown,
  min: number,
  max: number,
  what: string,
): BrRunsCheck {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value.trim()) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) {
    return { ok: false, error: `${what}: bitte eine ganze Zahl eintragen.` };
  }
  if (!Number.isInteger(n)) {
    return { ok: false, error: `${what}: bitte eine ganze Zahl eintragen.` };
  }
  if (n < min || n > max) {
    return { ok: false, error: `${what}: erlaubt sind ${min} bis ${max}.` };
  }
  return { ok: true, runs: n };
}

/** Prüft die Läufe pro Woche (1..50). Ein unsinniger Wert wird abgelehnt. */
export function checkBrWeeklyRuns(value: unknown): BrRunsCheck {
  return checkRuns(value, MIN_BR_WEEKLY_RUNS, MAX_BR_WEEKLY_RUNS, "Läufe pro Woche");
}

/** Prüft die Läufe pro Tag (1..8). Ein unsinniger Wert wird abgelehnt. */
export function checkBrDailyRuns(value: unknown): BrRunsCheck {
  return checkRuns(value, MIN_BR_DAILY_RUNS, MAX_BR_DAILY_RUNS, "Läufe pro Tag");
}

/** "20 pro Woche, 4 pro Tag" — für Einstellung und Meldungen. */
export function formatBrPace(pace: BrPace): string {
  return `${pace.weeklyRuns} pro Woche, ${pace.dailyRuns} pro Tag`;
}

/**
 * Ein gespeicherter Wert, sicher gemacht: was fehlt oder nicht passt, gilt als
 * Standard. Eine frühere Fassung (req-060) hat nie einen Wert gespeichert —
 * dort stand das Kontingent fest im Code —, also gilt nach der Umstellung der
 * neue Standard.
 */
export function normalizeBrWeeklyRuns(value: unknown): number {
  const check = checkBrWeeklyRuns(value);
  return check.ok ? check.runs : DEFAULT_BR_WEEKLY_RUNS;
}

export function normalizeBrDailyRuns(value: unknown): number {
  const check = checkBrDailyRuns(value);
  return check.ok ? check.runs : DEFAULT_BR_DAILY_RUNS;
}

/** 00:00:00.000 Ortszeit des Tages von `now` — dort beginnt die Tageszählung. */
export function startOfDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Darf der Task "Business Requirements" in diesem Repo jetzt noch einmal
 * laufen (req-065)? `usedThisWeek` / `usedToday` sind seine eigenen
 * erfolgreichen Läufe in diesem Repo seit Wochen- bzw. Tagesbeginn — nie die
 * von Bugs und Requirements. Beide Grenzen müssen noch Luft haben.
 */
export function brRunAllowed(pace: BrPace, usedThisWeek: number, usedToday: number): boolean {
  return usedThisWeek < pace.weeklyRuns && usedToday < pace.dailyRuns;
}
