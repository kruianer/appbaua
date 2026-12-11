import { describe, it, expect } from "vitest";
import {
  BR_LAYERS,
  byLayer,
  layerRank,
  parseBusinessRequirementFile as parseBrFile,
  BR_DOC_FIELD,
  BR_KEY_FIELD,
  alreadyBuiltContent,
  alreadyBuiltPath,
  brId,
  businessRequirementDocs,
  draftHasCriteria,
  frontmatterValue,
  markedReason,
  openBusinessRequirements,
  originOf,
  parseBusinessRequirements,
  setFrontmatterValue,
  withBusinessOrigin,
} from "./business-requirements";

describe("businessRequirementDocs (req-060 AC15)", () => {
  it("orders the documents by file name and skips the folder's README and subfolders", () => {
    expect(
      businessRequirementDocs(["zebra.md", "README.md", "schon-gebaut", "alpha.md", "notiz.txt"]),
    ).toEqual(["alpha.md", "zebra.md"]);
  });
});

describe("parseBusinessRequirements (req-060)", () => {
  it("takes the Kennung of a heading as the key and keeps the document order", () => {
    const md = [
      "# Ischenka — Business Requirements",
      "",
      "## Kapitel Einkauf",
      "",
      "### BR-002: Einkaufsliste teilen",
      "Die Liste lässt sich teilen.",
      "",
      "### BR-001 – Einkaufsliste anlegen",
      "Man kann eine Liste anlegen.",
      "#### Hinweis",
      "Gehört noch zu BR-001.",
      "",
      "## Kapitel Kochen",
      "Einleitung, kein BR.",
      "",
      "### **BR-010** Rezept speichern",
      "Rezepte bleiben erhalten.",
    ].join("\n");
    const brs = parseBusinessRequirements("ischenka.md", md);
    expect(brs.map((b) => b.key)).toEqual(["BR-002", "BR-001", "BR-010"]);
    expect(brs[1].text).toContain("Gehört noch zu BR-001.");
    // the next chapter heading ends a BR — its intro is not part of it
    expect(brs[1].text).not.toContain("Einleitung");
    expect(brs[2].heading).toBe("BR-010 Rezept speichern");
    expect(brs.every((b) => b.doc === "ischenka.md")).toBe(true);
  });

  it("accepts the usual shapes of a Kennung, but not a plain word with a number", () => {
    const md = ["## BR 7 Eins", "## FR-3.2 Zwei", "## REQ_12: Drei", "## Kapitel 3"].join("\n");
    expect(parseBusinessRequirements("d.md", md).map((b) => b.key)).toEqual([
      "BR 7",
      "FR-3.2",
      "REQ_12",
    ]);
  });

  it("without any Kennung the heading is the key — on the most frequent heading level", () => {
    const md = [
      "# Titel",
      "## Einkaufsliste anlegen",
      "Text A",
      "### Details",
      "mehr A",
      "## Einkaufsliste teilen",
      "Text B",
    ].join("\n");
    const brs = parseBusinessRequirements("d.md", md);
    expect(brs.map((b) => b.key)).toEqual(["Einkaufsliste anlegen", "Einkaufsliste teilen"]);
    expect(brs[0].text).toContain("mehr A");
  });

  it("reads a heading indented by up to three spaces, as Markdown does", () => {
    expect(parseBusinessRequirements("d.md", "   ## BR-1 A\n    ## BR-2 Code").map((b) => b.key)).toEqual([
      "BR-1",
    ]);
  });

  it("ignores headings inside code blocks and takes a duplicate key only once", () => {
    const md = ["## BR-1 A", "```", "## BR-2 im Code", "```", "## BR-1 nochmal"].join("\n");
    expect(parseBusinessRequirements("d.md", md).map((b) => b.key)).toEqual(["BR-1"]);
  });

  it("finds 208 Business Requirements in a document with 208", () => {
    const md = Array.from({ length: 208 }, (_, i) => `## BR-${i + 1} Punkt\n\nText`).join("\n\n");
    expect(parseBusinessRequirements("d.md", md)).toHaveLength(208);
  });
});

describe("frontmatter (req-060 AC3)", () => {
  it("reads quoted and plain values", () => {
    const md = `---\nid: req-070\n${BR_KEY_FIELD}: "BR-001"\n${BR_DOC_FIELD}: ischenka.md\n---\n# x`;
    expect(frontmatterValue(md, BR_KEY_FIELD)).toBe("BR-001");
    expect(frontmatterValue(md, BR_DOC_FIELD)).toBe("ischenka.md");
    expect(frontmatterValue(md, "fehlt")).toBeNull();
    expect(frontmatterValue("# ohne", "id")).toBeNull();
  });

  it("sets a field, replacing an existing one, or creates the frontmatter", () => {
    const md = "---\nid: req-070\nbusiness_requirement: falsch\n---\n\n# Goal";
    const out = setFrontmatterValue(md, BR_KEY_FIELD, 'BR: "1"');
    expect(frontmatterValue(out, BR_KEY_FIELD)).toBe('BR: "1"');
    expect(frontmatterValue(out, "id")).toBe("req-070");
    expect(out).toContain("# Goal");
    expect(frontmatterValue(setFrontmatterValue("# Goal", "x", "y"), "x")).toBe("y");
  });
});

describe("withBusinessOrigin / originOf (req-060 AC3)", () => {
  const br = { doc: "ischenka.md", key: "BR-001", heading: "BR-001 Liste", text: "" };

  it("stamps the origin into the frontmatter and names it in the text", () => {
    const out = withBusinessOrigin("---\nid: req-070\n---\n\n# Goal (Why)\n\nx\n", br);
    expect(originOf(out)).toBe(brId("ischenka.md", "BR-001"));
    expect(out).toContain('# Herkunft\n\nBusiness Requirement "BR-001" aus `delivery/business-requirements/ischenka.md`.');
  });

  it("does not add a second Herkunft when the draft already names it", () => {
    const md = "---\nid: req-070\n---\n\n# Herkunft\n\nBusiness Requirement BR-001 aus delivery/business-requirements/ischenka.md\n";
    expect(withBusinessOrigin(md, br).match(/# Herkunft/g)).toHaveLength(1);
  });

  it("a file without both fields has no origin", () => {
    expect(originOf("---\nid: req-1\n---\n")).toBeNull();
  });
});

describe("openBusinessRequirements (req-060 AC6)", () => {
  it("leaves out what is processed, keeps the order", () => {
    const all = ["BR-1", "BR-2", "BR-3"].map((key) => ({ doc: "d.md", key, heading: key, text: "" }));
    expect(openBusinessRequirements(all, new Set([brId("d.md", "BR-2")])).map((b) => b.key)).toEqual([
      "BR-1",
      "BR-3",
    ]);
  });
});

describe("draftHasCriteria (req-060 AC2)", () => {
  it("needs a checkbox under Acceptance Criteria", () => {
    expect(draftHasCriteria("# Acceptance Criteria\n\n- [ ] Given x, when y, then z.\n")).toBe(true);
    expect(draftHasCriteria("# Goal (Why)\n\nnur Text\n")).toBe(false);
  });
});

describe("markedReason (req-060 AC9, AC10)", () => {
  it("reads the reason behind a marker line", () => {
    expect(markedReason("Fertig.\n**SCHON GEBAUT:** req-012 deckt das ab", "SCHON GEBAUT:")).toBe(
      "req-012 deckt das ab",
    );
    expect(markedReason("nichts", "SCHON GEBAUT:")).toBeNull();
  });
});

describe("Schon-gebaut-Notiz (req-060 AC9)", () => {
  it("carries the origin, so the BR counts as processed, and the reason", () => {
    const br = { doc: "Ischenka BRs.md", key: "BR-001", heading: "BR-001 Liste", text: "" };
    expect(alreadyBuiltPath(br)).toBe("delivery/business-requirements/schon-gebaut/ischenka-brs--br-001.md");
    const md = alreadyBuiltContent(br, "req-012 deckt das ab", "2026-12-04");
    expect(originOf(md)).toBe(brId("Ischenka BRs.md", "BR-001"));
    expect(md).toContain("req-012 deckt das ab");
  });
});

describe("Schicht (req-071)", () => {
  it("liest die Schicht aus dem Frontmatter und ordnet fundament → funktion, Rest zuletzt, sonst stabil", () => {
    const br = parseBrFile("X-01-a.md", '---\nid: "X-01"\nschicht: stammdaten\n---\n\n## X-01 a\n\nText.\n');
    expect(br.schicht).toBe("stammdaten");
    expect(parseBrFile("Y.md", "---\nid: Y\n---\n\nText\n").schicht).toBeNull();
    expect(BR_LAYERS.map(layerRank)).toEqual([0, 1, 2, 3]);
    expect(layerRank("irgendwas")).toBe(4);
    const items = [
      { n: 1, schicht: "funktion" },
      { n: 2, schicht: null },
      { n: 3, schicht: "fundament" },
      { n: 4, schicht: "irgendwas" },
      { n: 5, schicht: "funktion" },
      { n: 6, schicht: "grundobjekt" },
    ];
    expect(byLayer(items).map((i) => i.n)).toEqual([3, 6, 1, 5, 2, 4]);
  });
});
