import { describe, it, expect } from "vitest";
import { runningCommit } from "./running-commit";

// bug-045: welcher Stand läuft — aus der beim Bauen gesetzten Kennung.
describe("runningCommit (bug-045)", () => {
  it("eine Commit-Kennung wird gemeldet, klein geschrieben", () => {
    expect(runningCommit("D54693C0123456789abcdef0123456789abcdef0")).toBe(
      "d54693c0123456789abcdef0123456789abcdef0",
    );
    expect(runningCommit(" d54693c ")).toBe("d54693c");
  });

  it("ohne oder mit unbrauchbarer Kennung: null statt raten", () => {
    expect(runningCommit(undefined)).toBeNull();
    expect(runningCommit("")).toBeNull();
    expect(runningCommit("abc")).toBeNull();
    expect(runningCommit("nicht-hex-123")).toBeNull();
  });
});
