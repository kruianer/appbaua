import { describe, it, expect } from "vitest";
import {
  finalizeRequirement,
  guideFingerprint,
  guidePrompt,
  hasNegativeCriterion,
  highestReqNumber,
  isChapterName,
  missingSections,
  numberedName,
  pageChanges,
  pageState,
  parseGuidePage,
  sectionItems,
  setFrontmatterField,
  withInvariants,
} from "./guide";
import { frontmatterValue } from "./frontmatter";
import { criteriaOf } from "./acceptance-criteria";
import { createMemoryGuideStore } from "./guide-store";

const PAGE = `---
title: Bestellen
status: ready
---

# Bestellen

Gäste bestellen.

## So funktioniert es
1. Der Gast öffnet die Karte.
2. Er wählt einen Drink
   und legt ihn in die Liste.
3. Er schickt ab.

## Regeln
Ein Gast bestellt höchstens drei Drinks. Nach 23 Uhr ist Schluss.

## Technisch        (optional)
- Bestellungen als eigene Tabelle, nicht als JSON-Feld am Event.
`;

describe("parseGuidePage (req-077)", () => {
  it("liest Status, Titel und die Punkte je Abschnitt", () => {
    const p = parseGuidePage(PAGE);
    expect(p.status).toBe("ready");
    expect(p.title).toBe("Bestellen");
    expect(sectionItems(p, "So funktioniert es")).toEqual([
      "Der Gast öffnet die Karte.",
      "Er wählt einen Drink und legt ihn in die Liste.",
      "Er schickt ab.",
    ]);
  });
  it("Fließtext zählt Satz für Satz", () => {
    expect(sectionItems(parseGuidePage(PAGE), "Regeln")).toEqual([
      "Ein Gast bestellt höchstens drei Drinks.",
      "Nach 23 Uhr ist Schluss.",
    ]);
  });
  it("\"(optional)\" gehört nicht zur Überschrift", () => {
    expect(sectionItems(parseGuidePage(PAGE), "Technisch")).toEqual([
      "Bestellungen als eigene Tabelle, nicht als JSON-Feld am Event.",
    ]);
  });
});

describe("pageState (req-077)", () => {
  const rec = { built: { commit: "a", fingerprint: "f1", page: "", at: "" } };
  it("draft rührt er nicht an — auch nicht, wenn sie abweicht (AC10)", () => {
    expect(pageState("draft", "f2", rec)).toBe("draft");
    expect(pageState(null, "f2", undefined)).toBe("draft");
  });
  it("ready und nie gebaut, oder abweichend: wartet", () => {
    expect(pageState("ready", "f1", undefined)).toBe("waiting");
    expect(pageState("ready", "f2", rec)).toBe("waiting");
  });
  it("ready und gleich dem gebauten Stand: gebaut", () => {
    expect(pageState("ready", "f1", rec)).toBe("built");
  });
  it("ein verworfener Stand wartet nicht erneut", () => {
    expect(
      pageState("ready", "f3", { ...rec, settled: { fingerprint: "f3", outcome: "against-vision", at: "" } }),
    ).toBe("settled");
  });
});

describe("guideFingerprint", () => {
  it("ändert sich mit der Seite und mit einer Attrappe, nicht mit deren Reihenfolge", () => {
    const a = guideFingerprint("p", [
      { name: "a.html", content: "1" },
      { name: "b.html", content: "2" },
    ]);
    expect(guideFingerprint("p", [
      { name: "b.html", content: "2" },
      { name: "a.html", content: "1" },
    ])).toBe(a);
    expect(guideFingerprint("p2", [])).not.toBe(guideFingerprint("p", []));
    expect(guideFingerprint("p", [{ name: "a.html", content: "x" }, { name: "b.html", content: "2" }])).not.toBe(a);
  });
});

describe("pageChanges (AC8)", () => {
  it("ein ergänzter Satz unter Regeln ist genau ein Unterschied", () => {
    const next = PAGE.replace("Nach 23 Uhr ist Schluss.", "Nach 23 Uhr ist Schluss. Kinder bekommen nur Saft.");
    expect(pageChanges(PAGE, next)).toEqual([
      { section: "Regeln", text: "Kinder bekommen nur Saft.", removed: false },
    ]);
  });
  it("nennt auch, was weggefallen ist", () => {
    const next = PAGE.replace("3. Er schickt ab.\n", "");
    expect(pageChanges(PAGE, next)).toEqual([
      { section: "So funktioniert es", text: "Er schickt ab.", removed: true },
    ]);
  });
  it("gleiche Seite: kein Unterschied", () => {
    expect(pageChanges(PAGE, PAGE)).toEqual([]);
  });
});

describe("Nummern (AC3)", () => {
  it("die höchste req-Nummer, gleich in welchem Ordner", () => {
    expect(highestReqNumber(["req-039-a.md", "req-040-b.md", "bug-077.md", ".gitkeep"])).toBe(40);
    expect(highestReqNumber([])).toBe(0);
  });
  it("Claudes Nummer wird ersetzt, der Slug bleibt", () => {
    expect(numberedName("req-100-karte-oeffnen.md", 41, "bestellen")).toBe("req-041-karte-oeffnen.md");
    expect(numberedName("req-100.md", 42, "bestellen")).toBe("req-042-bestellen.md");
  });
});

describe("isChapterName", () => {
  it("Kapitel ja, Vorlage und Dateien nein", () => {
    expect(isChapterName("bestellen")).toBe(true);
    expect(isChapterName("_vorlage")).toBe(false);
    expect(isChapterName(".git")).toBe(false);
    expect(isChapterName("map.md")).toBe(false);
  });
});

const REQ = `---
id: req-999
title: Karte
---

# Ziel (Warum)

x

# Funktion (Was)

y

# Abnahmekriterien

- [ ] Gegeben a, wenn b, dann c.

# Out of Scope

- nichts
`;

describe("finalizeRequirement", () => {
  const ctx = {
    chapter: "bestellen",
    technical: ["Bestellungen als eigene Tabelle"],
    screens: ["guide/bestellen/screens/karte.html"],
  };
  it("setzt id und guide, legt Constraints an und füllt sie (AC2, AC5, AC6)", () => {
    const md = finalizeRequirement(REQ, "req-041", ctx);
    expect(frontmatterValue(md, "id")).toBe("req-041");
    expect(frontmatterValue(md, "guide")).toBe("bestellen");
    expect(missingSections(md)).toEqual([]);
    const constraints = md.split("# Constraints")[1].split("# Out of Scope")[0];
    expect(constraints).toContain("Bestellungen als eigene Tabelle");
    expect(constraints).toMatch(/guide\/bestellen\/screens\/karte\.html.*eng zu folgen/);
    expect(constraints).toContain("guide/bestellen/page.md");
  });
  it("doppelt nichts, was schon drinsteht", () => {
    const once = finalizeRequirement(REQ, "req-041", ctx);
    expect(finalizeRequirement(once, "req-041", ctx)).toBe(once);
  });
  it("ohne Frontmatter entsteht eines", () => {
    expect(frontmatterValue(setFrontmatterField("# x\n", "guide", "lager"), "guide")).toBe("lager");
  });
});

describe("withInvariants (AC7)", () => {
  it("hängt einen fehlenden Satz als \"dann passiert NICHT\" an, einen vorhandenen nicht", () => {
    const covered = REQ.replace(
      "- [ ] Gegeben a, wenn b, dann c.",
      "- [ ] Gegeben a, wenn b, dann passiert NICHT, dass ein Konto im Minus ist.",
    );
    const [out] = withInvariants([covered], ["Ein Konto im Minus ist.", "Jeder hat eine Figur."]);
    const crits = criteriaOf(out).map((c) => c.text);
    expect(crits).toHaveLength(2);
    expect(crits[1]).toMatch(/dann passiert NICHT.*Jeder hat eine Figur/);
    expect(hasNegativeCriterion(out)).toBe(true);
  });
  it("ohne Requirement nichts", () => {
    expect(withInvariants([], ["x"])).toEqual([]);
  });
});

describe("guidePrompt", () => {
  const base = {
    chapter: "bestellen",
    pagePath: "guide/bestellen/page.md",
    screens: ["guide/bestellen/screens/karte.html"],
    readyDir: "delivery/requirements/ready",
    doneRequirementsDir: "delivery/requirements/done",
    visionFile: "delivery/vision.md",
    points: ["A.", "B.", "C."],
    againstVisionMarker: "VERWORFEN:",
    alreadyBuiltMarker: "SCHON GEBAUT:",
  };
  it("neue Seite: je Punkt eines, direkt nach ready/, guide/ bleibt unberührt", () => {
    const p = guidePrompt({ ...base, changes: null });
    expect(p).toContain("GENAU 3");
    expect(p).toContain("delivery/requirements/ready/");
    expect(p).toContain("guide: bestellen");
    expect(p).toContain("dann passiert NICHT");
    expect(p).toMatch(/Ändere NICHTS unter guide\//);
    expect(p).toContain("VERWORFEN:");
  });
  it("geänderte Seite: nur der Unterschied", () => {
    const p = guidePrompt({
      ...base,
      changes: [{ section: "Regeln", text: "Nach 23 Uhr ist Schluss.", removed: false }],
    });
    expect(p).toContain("Nach 23 Uhr ist Schluss.");
    expect(p).toContain("höchstens 1");
    expect(p).not.toContain("GENAU");
  });
});

describe("guide-store", () => {
  it("merkt sich je Repo und Kapitel", async () => {
    const store = createMemoryGuideStore();
    await store.set({ "hausbar::bestellen": { settled: { fingerprint: "f", outcome: "built", at: "" } } });
    expect(Object.keys(await store.get())).toEqual(["hausbar::bestellen"]);
  });
});
