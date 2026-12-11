import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  BR_FOLDERS,
  BUSINESS_REQUIREMENTS_DIR,
  parseBusinessRequirementFile,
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
    const example = [...text.matchAll(/```markdown\n([\s\S]*?)```/g)]
      .map((m) => m[1])
      .find((block) => block.includes("## BR-001"))!;
    expect(parseBusinessRequirements("beispiel.md", example).map((b) => b.key)).toEqual([
      "BR-001",
      "BR-002",
    ]);
  });

  it("req-070: die README beschreibt beide Formen — Dateien in Postfächern und das Sammeldokument", () => {
    const text = readFileSync(readme, "utf8");
    expect(text).toContain("## Eine Datei je Business Requirement");
    for (const folder of ["draft/", "ready/", "in-progress/", "done/", "failed/"]) {
      expect(text).toContain(`\`${folder}\``);
    }
    const example = [...text.matchAll(/```markdown\n([\s\S]*?)```/g)]
      .map((m) => m[1])
      .find((block) => block.startsWith("---"))!;
    const br = parseBusinessRequirementFile("GAS-01-gaesteliste-mit-nickname.md", example);
    expect(br.key).toBe("GAS-01");
    expect(br.text).toMatch(/^## GAS-01 /);
  });

  it("req-072 AC13: die README beschreibt alle sechs Ordner einschließlich planning/ und wer sie füllt", () => {
    const text = readFileSync(readme, "utf8");
    const table = text.split("\n").filter((l) => /^\| `[a-z-]+\/` \|/.test(l));
    const folders = Object.values(BR_FOLDERS).map((f) => f.split("/").pop());
    expect(folders).toHaveLength(6);
    expect(table.map((l) => l.match(/^\| `([a-z-]+)\/`/)![1]).sort()).toEqual([...folders].sort());
    // jede Zeile hat drei Spalten: Ordner, Bedeutung, wer sie füllt
    for (const row of table) expect(row.split("|").filter((c) => c.trim()).length).toBe(3);
    expect(table.find((l) => l.startsWith("| `planning/`"))).toContain('Task "Abhängigkeiten"');
    expect(text).toContain("Er **entfernt nie** etwas");
  });

  it("req-070: die Postfächer gibt es als Ordner — der appbaua-Standard rollt sie aus", () => {
    for (const folder of Object.values(BR_FOLDERS)) {
      expect(existsSync(path.join(root, folder, ".gitkeep"))).toBe(true);
    }
  });

  it("CLAUDE.md und die Vorlage für umgestellte Repos nennen den Ordner", () => {
    for (const file of ["CLAUDE.md", ".claude/templates/CLAUDE.md"]) {
      const text = readFileSync(path.join(root, file), "utf8");
      expect(text).toContain("## Business Requirements");
      expect(text).toContain("delivery/business-requirements/");
    }
  });
});

describe("README: der Planer (req-073)", () => {
  it("beschreibt, wie der Planer aus planning/ übergibt, das Vorzugslimit und dass er ausgeschaltet ankommt", () => {
    const text = readFileSync(readme, "utf8");
    expect(text).toContain("### Übergeben: `planning/` → `done/` (Planer)");
    expect(text).toContain("delivery/requirements/ready/");
    expect(text).toContain("Vorzugslimit");
    expect(text).toContain("Startwert 5");
    expect(text).toMatch(/Er kommt\s+\*\*ausgeschaltet\*\* an/);
  });
});
