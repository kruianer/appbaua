import { describe, it, expect } from "vitest";
import {
  GIVE_UP_LIMIT_MESSAGE,
  GIVE_UP_NO_PROGRESS_MESSAGE,
  MAX_REPAIR_ATTEMPTS,
  giveUpNote,
  nextRepair,
} from "./repair-loop";

// req-053: the worker repairs a red package while fewer checks fail each time,
// stops after two attempts in a row without that, and never makes more than
// five attempts per package.
describe("nextRepair (req-053)", () => {
  it("a first red check gets a repair attempt", () => {
    expect(nextRepair([12])).toBe("repair");
  });

  it("AC1: 12 failures, then 5 after the repair -> one more attempt", () => {
    expect(nextRepair([12, 5])).toBe("repair");
  });

  it("one attempt without progress is not yet going in circles", () => {
    expect(nextRepair([12, 5, 5])).toBe("repair");
  });

  it("AC2: two attempts in a row leave the count unchanged -> stop", () => {
    expect(nextRepair([12, 5, 5, 5])).toBe("no-progress");
  });

  it("more failures than before is no progress either", () => {
    expect(nextRepair([5, 7, 9])).toBe("no-progress");
  });

  it("progress in between resets the count of stalled attempts", () => {
    expect(nextRepair([12, 12, 8, 8])).toBe("repair");
  });

  it("a count that could not be read is no evidence of progress", () => {
    expect(nextRepair([null, null])).toBe("repair");
    expect(nextRepair([null, null, null])).toBe("no-progress");
    expect(nextRepair([4, null, null])).toBe("no-progress");
  });

  it("AC3: five attempts with checks still open -> stop, even though the count just fell", () => {
    expect(MAX_REPAIR_ATTEMPTS).toBe(5);
    expect(nextRepair([12, 10, 8, 6, 4])).toBe("repair"); // four attempts so far
    expect(nextRepair([12, 10, 8, 6, 4, 2])).toBe("limit");
  });
});

describe("giveUpNote (req-053)", () => {
  it("names lack of progress with the counts as they moved", () => {
    const note = giveUpNote("no-progress", [12, 5, 5, 5]);
    expect(note).toContain(GIVE_UP_NO_PROGRESS_MESSAGE);
    expect(note).toContain("3 Reparaturversuchen");
    expect(note).toContain("12 → 5 → 5 → 5");
  });

  it("names the cap", () => {
    const note = giveUpNote("limit", [12, 10, 8, 6, 4, 2]);
    expect(note).toContain(GIVE_UP_LIMIT_MESSAGE);
    expect(note).toContain("5 Reparaturversuchen");
  });

  it("an unreadable count shows as ?", () => {
    expect(giveUpNote("no-progress", [null, null, null])).toContain("? → ? → ?");
  });
});
