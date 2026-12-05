import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  BUSINESS_REQUIREMENTS_DIR,
  businessRequirementDocs,
  parseBusinessRequirements,
} from "./business-requirements";

// req-060 AC14: der Ordner für Business-Requirements-Dokumente gehört zur
// Delivery-Struktur — und es steht beschrieben, wie ein Dokument hineinkommt.
// Weil der appbaua-Standard die Ordner von delivery/ ausrollt (req-012),
// bekommt ihn auch jedes umgestellte Repo — und seit req-064 auch diese
// README als Anleitung darin (BR_GUIDE in appbaua-standard.ts).

const root = path.resolve(__dirname, "..");
const readme = path.join(root, BUSINESS_REQUIREMENTS_DIR, "README.md");

describe("Ordner für Business-Requirements-Dokumente (req-060 AC14)", () => {
  it("existiert und beschreibt, wie ein Dokument abgelegt wird", () => {
    expect(existsSync(readme)).toBe(true);
    const text = readFileSync(readme, "utf8");
    expect(text).toContain("## So legst du ein Dokument ab");
    expect(text).toContain("delivery/requirements/draft/");
  });

  it("die README ist selbst kein Dokument — ein leerer Ordner hat nichts zu tun", () => {
    expect(businessRequirementDocs(["README.md"])).toEqual([]);
  });

  it("das Beispiel der README wird so gelesen, wie sie es verspricht", () => {
    const text = readFileSync(readme, "utf8");
    const example = text.match(/```markdown\n([\s\S]*?)```/)![1];
    expect(parseBusinessRequirements("beispiel.md", example).map((b) => b.key)).toEqual([
      "BR-001",
      "BR-002",
    ]);
  });

  it("CLAUDE.md und die Vorlage für umgestellte Repos nennen den Ordner", () => {
    for (const file of ["CLAUDE.md", ".claude/templates/CLAUDE.md"]) {
      const text = readFileSync(path.join(root, file), "utf8");
      expect(text).toContain("## Business Requirements");
      expect(text).toContain("delivery/business-requirements/");
    }
  });
});
