import { describe, it, expect } from "vitest";
import {
  isRateLimit,
  resetAtFrom,
  pauseUntilFrom,
  DEFAULT_RATE_LIMIT_PAUSE_MS,
} from "./rate-limit";

const NOW = Date.UTC(2026, 6, 26, 20, 0, 0); // 2026-07-26 20:00:00Z

describe("isRateLimit (req-029)", () => {
  it("recognises the common phrasings", () => {
    expect(isRateLimit("Error: rate limit exceeded")).toBe(true);
    expect(isRateLimit("You have hit your usage limit")).toBe(true);
    expect(isRateLimit("429 Too Many Requests")).toBe(true);
    expect(isRateLimit("quota exceeded, retry later")).toBe(true);
    expect(isRateLimit("Overloaded")).toBe(true);
  });

  it("recognises the CLI's session-limit wording (bug-011)", () => {
    // The exact wording seen in prod (26.07., mehrfach): a session limit, not a
    // "rate"/"usage" limit — isRateLimit missed it entirely before the fix.
    expect(
      isRateLimit("You've hit your session limit · resets 10:50pm (UTC)"),
    ).toBe(true);
    expect(isRateLimit("limit reached, try again later")).toBe(true);
    expect(isRateLimit("your limit exceeded")).toBe(true);
  });

  it("recognises the CLI's window-limit wording (bug-049)", () => {
    // The exact wording seen in prod (05.12., Mitdenka und Landhus): the word
    // between "your" and "limit" is now the WINDOW, not "session". Seventeen
    // untouched packages of Mitdenka were parked in failed/ because of this.
    expect(
      isRateLimit(
        "Claude-Lauf fehlgeschlagen: You've hit your 5-hour limit · resets 10:50pm (UTC)",
      ),
    ).toBe(true);
    expect(isRateLimit("You've hit your weekly limit · resets Monday")).toBe(true);
    // Whatever that window is called next must keep working.
    expect(isRateLimit("You have hit your daily limit")).toBe(true);
    expect(isRateLimit("you've hit your 20-hour limit")).toBe(true);
  });

  it("does not fire on an unrelated failure", () => {
    expect(isRateLimit("FAIL lib/foo.test.ts > kaputt")).toBe(false);
    expect(isRateLimit("Repo vorbereiten fehlgeschlagen: no such host")).toBe(false);
    expect(isRateLimit("")).toBe(false);
    expect(isRateLimit(null)).toBe(false);
  });

  it("recognises a limit by the reset time it names, however it is worded (bug-049)", () => {
    // The first half of the sentence has changed twice already (bug-011,
    // bug-049). What every limit message keeps is the reset time at its end.
    expect(isRateLimit("Your plan's allowance is used up · resets 10:50pm (UTC)")).toBe(true);
    expect(isRateLimit("Allowance exhausted · resets Monday")).toBe(true);
    expect(isRateLimit("Out of credits, resets at 2026-12-06T22:50:00Z")).toBe(true);
    expect(isRateLimit("Paused. Resets in 1796597400")).toBe(true);
    expect(isRateLimit("Allowance exhausted; resets tomorrow")).toBe(true);
    expect(isRateLimit("Allowance exhausted · resets 22:50")).toBe(true);
  });

  it("does not take every 'reset' for a limit", () => {
    expect(isRateLimit("git reset --hard fehlgeschlagen")).toBe(false);
    expect(isRateLimit("FAIL lib/foo.test.ts > resets the form")).toBe(false);
    expect(isRateLimit("the counter resets to zero")).toBe(false);
  });

  it("does not mistake unrelated sentences that merely contain both words", () => {
    // "hit ... limit" must not swallow a real failure just because the two
    // words happen to appear. A sentence boundary or a long gap ends the match.
    expect(
      isRateLimit("Der Test hit nicht. Ein limit gibt es in diesem Repo nicht."),
    ).toBe(false);
    expect(
      isRateLimit(
        "hit the wrong button, then a very long unrelated clause about something else entirely, limit",
      ),
    ).toBe(false);
  });
});

describe("resetAtFrom (req-029)", () => {
  it("reads an ISO reset instant", () => {
    const at = resetAtFrom("usage limit, resets at 2026-07-26T21:00:00Z", NOW);
    expect(at).toBe(Date.UTC(2026, 6, 26, 21, 0, 0));
  });

  it("reads a unix-seconds reset timestamp", () => {
    const future = Math.floor(NOW / 1000) + 1800; // +30 min
    const at = resetAtFrom(`rate limit; try again at ${future}`, NOW);
    expect(at).toBe(future * 1000);
  });

  it("ignores a reset time in the past", () => {
    const past = Math.floor(NOW / 1000) - 100;
    expect(resetAtFrom(`resets ${past}`, NOW)).toBeNull();
  });

  it("returns null when no time is named", () => {
    expect(resetAtFrom("rate limit exceeded", NOW)).toBeNull();
  });

  it("reads the CLI's 12-hour UTC reset clock (bug-011)", () => {
    // NOW is 2026-07-26 20:00 UTC; 10:50pm UTC the same day is still ahead.
    const at = resetAtFrom(
      "You've hit your session limit · resets 10:50pm (UTC)",
      NOW,
    );
    expect(at).toBe(Date.UTC(2026, 6, 26, 22, 50, 0));
  });

  it("rolls the 12-hour UTC reset clock to the next day once it has passed", () => {
    const lateNow = Date.UTC(2026, 6, 26, 23, 0, 0); // 23:00Z, after 10:50pm
    const at = resetAtFrom("session limit, resets 10:50pm (UTC)", lateNow);
    expect(at).toBe(Date.UTC(2026, 6, 27, 22, 50, 0));
  });

  it("handles 12am/12pm correctly in the 12-hour UTC reset clock", () => {
    const midnight = resetAtFrom("session limit resets 12:00am (UTC)", NOW);
    expect(midnight).toBe(Date.UTC(2026, 6, 27, 0, 0, 0)); // 00:00Z next day (past 20:00Z)
    const noon = resetAtFrom("session limit resets 12:30pm (UTC)", NOW);
    expect(noon).toBe(Date.UTC(2026, 6, 27, 12, 30, 0)); // 12:30Z next day (past 20:00Z)
  });
});

describe("pauseUntilFrom (req-029)", () => {
  it("uses the named reset instant when there is one", () => {
    const until = pauseUntilFrom("resets at 2026-07-26T21:00:00Z", NOW);
    expect(until).toBe(Date.UTC(2026, 6, 26, 21, 0, 0));
  });

  it("falls back to now + one hour when none is named", () => {
    expect(pauseUntilFrom("rate limit exceeded", NOW)).toBe(
      NOW + DEFAULT_RATE_LIMIT_PAUSE_MS,
    );
  });

  it("uses the parsed reset clock for the exact prod message (bug-011)", () => {
    const until = pauseUntilFrom(
      "You've hit your session limit · resets 10:50pm (UTC)",
      NOW,
    );
    expect(until).toBe(Date.UTC(2026, 6, 26, 22, 50, 0));
  });

  it("pauses until the named reset for the 5-hour-limit message (bug-049)", () => {
    // Detection and reset time must BOTH work: before the fix the clock was
    // read correctly while isRateLimit said false, so the pause never happened
    // and the queue was worked off package by package into failed/.
    const text =
      "Claude-Lauf fehlgeschlagen: You've hit your 5-hour limit · resets 10:50pm (UTC)";
    expect(isRateLimit(text)).toBe(true);
    expect(pauseUntilFrom(text, NOW)).toBe(Date.UTC(2026, 6, 26, 22, 50, 0));
  });
});
