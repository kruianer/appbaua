import { describe, it, expect } from "vitest";
import { hasCriteria, ideaVerdict, verdictText, withOrigin } from "./idea-release";

const CLAIMED = "delivery/idea/in-progress/dunkelmodus.md";
const ORIGIN = "delivery/idea/done/dunkelmodus.md";

describe("hasCriteria (req-058 AC2)", () => {
  it("is true when the Acceptance Criteria section holds a checkbox", () => {
    const md = "# Acceptance Criteria\n\n- [ ] Given x, when y, then z.\n";
    expect(hasCriteria(md)).toBe(true);
  });

  it("is false without the section, or with an empty one", () => {
    expect(hasCriteria("# Goal (Why)\n\nAbends blendet die App.\n")).toBe(false);
    expect(hasCriteria("# Acceptance Criteria\n\n# Out of Scope\n\n- [ ] nix\n")).toBe(false);
  });
});

describe("withOrigin (req-058 AC3)", () => {
  it("leaves a draft alone that already names the idea where it ends up", () => {
    const md = `# Herkunft\n\nIdee \`${ORIGIN}\`.\n`;
    expect(withOrigin(md, CLAIMED, ORIGIN)).toBe(md);
  });

  it("replaces the in-progress path, which is gone after the run", () => {
    const out = withOrigin(`# Herkunft\n\nIdee ${CLAIMED}\n`, CLAIMED, ORIGIN);
    expect(out).toContain(ORIGIN);
    expect(out).not.toContain(CLAIMED);
  });

  it("appends a Herkunft section when the draft does not name the idea at all", () => {
    const out = withOrigin("# Goal (Why)\n\nAbends blendet die App.\n\n", CLAIMED, ORIGIN);
    expect(out).toBe(
      `# Goal (Why)\n\nAbends blendet die App.\n\n# Herkunft\n\nIdee \`${ORIGIN}\`.\n`,
    );
  });
});

describe("ideaVerdict (req-058 AC6, AC7)", () => {
  it("reads a vision conflict with its reason", () => {
    expect(ideaVerdict("Geprüft.\nVERWORFEN: Nicht-Ziel 'kein Multi-User'")).toEqual({
      kind: "against-vision",
      reason: "Nicht-Ziel 'kein Multi-User'",
    });
  });

  it("reads 'already built' with its reason, also in bold", () => {
    expect(ideaVerdict("**SCHON GEBAUT:** req-044 Wochenbudget")).toEqual({
      kind: "already-built",
      reason: "req-044 Wochenbudget",
    });
  });

  it("is null without either marker", () => {
    expect(ideaVerdict("Hat nicht geklappt.")).toBeNull();
    expect(ideaVerdict("")).toBeNull();
  });

  it("names the idea and the reason for the Verlauf", () => {
    expect(
      verdictText("multi-user.md", { kind: "against-vision", reason: "Nicht-Ziel" }),
    ).toBe("Kein Requirement aus Idee multi-user.md: widerspricht der Vision — Nicht-Ziel");
    expect(
      verdictText("budget.md", { kind: "already-built", reason: "req-044" }),
    ).toBe("Kein Requirement aus Idee budget.md: ist bereits gebaut — req-044");
  });
});
