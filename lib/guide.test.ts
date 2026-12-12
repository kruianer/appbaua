import { describe, expect, it } from "vitest";
import {
  chapterVerdict,
  highestRequirementNumber,
  isChapterName,
  pageItems,
  pageStatus,
  parseBuiltNote,
  pickChapter,
  pointsOf,
  renumber,
  requirementProblems,
  serializeBuiltNote,
  setFrontmatterValue,
  type ChapterState,
} from "./guide";
import { frontmatterValue } from "./frontmatter";

const state = (over: Partial<ChapterState>): ChapterState => ({
  chapter: "bestellen",
  status: "ready",
  tree: "t1",
  builtTree: null,
  stoppedTree: null,
  ...over,
});

describe("pageStatus", () => {
  it("liest ready und draft, alles andere ist keine Freigabe", () => {
    expect(pageStatus("---\nstatus: ready\n---\n")).toBe("ready");
    expect(pageStatus("---\nstatus: draft\n---\n")).toBe("draft");
    expect(pageStatus("---\nstatus: fertig\n---\n")).toBeNull();
    expect(pageStatus("# ohne Frontmatter")).toBeNull();
  });
});

describe("isChapterName", () => {
  it("nimmt Kapitel, aber nicht _vorlage, _site, map.md oder README.md", () => {
    expect(isChapterName("bestellen")).toBe(true);
    expect(isChapterName("_vorlage")).toBe(false);
    expect(isChapterName("_site")).toBe(false);
    expect(isChapterName("map.md")).toBe(false);
    expect(isChapterName("README.md")).toBe(false);
    expect(isChapterName(".git")).toBe(false);
  });
});

describe("chapterVerdict / pickChapter", () => {
  it("draft wird nie angefasst — auch nicht, wenn sie abweicht", () => {
    expect(chapterVerdict(state({ status: "draft" }))).toBe("draft");
  });

  it("ready und nie gebaut wartet", () => {
    expect(chapterVerdict(state({}))).toBe("waiting");
  });

  it("ready und gleich dem gebauten Stand ist gebaut", () => {
    expect(chapterVerdict(state({ builtTree: "t1" }))).toBe("built");
  });

  it("ready und abweichend wartet", () => {
    expect(chapterVerdict(state({ builtTree: "t0" }))).toBe("waiting");
  });

  it("ein angehaltener Stand wartet erst wieder, wenn sich die Seite ändert", () => {
    expect(chapterVerdict(state({ stoppedTree: "t1" }))).toBe("stopped");
    expect(chapterVerdict(state({ stoppedTree: "t0" }))).toBe("waiting");
  });

  it("nimmt genau eine Seite: die erste wartende nach Kapitelnamen", () => {
    const picked = pickChapter([
      state({ chapter: "lager" }),
      state({ chapter: "bestellen", builtTree: "t1" }),
      state({ chapter: "karte" }),
    ]);
    expect(picked?.chapter).toBe("karte");
  });

  it("null, wenn keine wartet", () => {
    expect(pickChapter([state({ status: "draft" })])).toBeNull();
  });
});

describe("Notiz des gebauten Stands", () => {
  it("liest, was sie schreibt", () => {
    const note = { lager: { built: "b" }, bestellen: { built: "a", stopped: { commit: "c", reason: "r" } } };
    const text = serializeBuiltNote(note);
    expect(parseBuiltNote(text)).toEqual(note);
    expect(text.indexOf("bestellen")).toBeLessThan(text.indexOf("lager"));
  });

  it("ist leer, wenn es sie nicht gibt oder sie kaputt ist", () => {
    expect(parseBuiltNote(null)).toEqual({});
    expect(parseBuiltNote("{kaputt")).toEqual({});
    expect(parseBuiltNote("[1]")).toEqual({});
  });
});

describe("Nummern", () => {
  it("findet die höchste req-Nummer", () => {
    expect(highestRequirementNumber(["req-040-a.md", "req-007-b.md", "bug-099.md", ".gitkeep"])).toBe(40);
    expect(highestRequirementNumber([])).toBe(0);
  });

  it("vergibt lückenlos ab der nächsten, setzt id und guide", () => {
    const out = renumber(
      [
        { name: "req-099-zwei.md", content: "---\nid: req-099\ntitle: Zwei\n---\n# x" },
        { name: "req-098-eins.md", content: "---\nid: req-098\ntitle: Eins\n---\n# x" },
      ],
      41,
      "bestellen",
    );
    expect(out.map((o) => o.name)).toEqual(["req-041-eins.md", "req-042-zwei.md"]);
    expect(frontmatterValue(out[0].content, "id")).toBe("req-041");
    expect(frontmatterValue(out[1].content, "guide")).toBe("bestellen");
  });

  it("nimmt den Titel, wenn der Dateiname keinen Namen trägt", () => {
    const out = renumber([{ name: "req-001.md", content: "---\ntitle: Karte öffnen\n---\n" }], 5, "bestellen");
    expect(out[0].name).toBe("req-005-karte-oeffnen.md");
  });
});

describe("setFrontmatterValue", () => {
  it("ersetzt ein Feld oder hängt es an, ohne Anführungszeichen bei einfachen Werten", () => {
    expect(setFrontmatterValue("---\nid: x\n---\nText", "id", "req-001")).toBe("---\nid: req-001\n---\nText");
    expect(setFrontmatterValue("---\nid: x\n---\nText", "guide", "lager")).toBe("---\nid: x\nguide: lager\n---\nText");
    expect(setFrontmatterValue("Text", "guide", "lager")).toBe("---\nguide: lager\n---\n\nText");
  });
});

describe("pageItems", () => {
  const page = [
    "# Lager",
    "",
    "## So funktioniert es",
    "",
    "- Eins.",
    "- Zwei, mit",
    "  Fortsetzung.",
    "- Drei.",
    "",
    "## Immer gilt",
    "",
    "Keine Restmenge wird kleiner als 0. Kein Getränk bucht doppelt ab.",
    "",
  ].join("\n");

  it("liest Aufzählungspunkte samt Fortsetzungszeilen", () => {
    expect(pointsOf(page)).toEqual(["Eins.", "Zwei, mit Fortsetzung.", "Drei."]);
  });

  it("zerlegt Fließtext in Sätze", () => {
    expect(pageItems(page, "Immer gilt")).toEqual([
      "Keine Restmenge wird kleiner als 0.",
      "Kein Getränk bucht doppelt ab.",
    ]);
  });

  it("leer, wenn es den Abschnitt nicht gibt", () => {
    expect(pageItems(page, "Technisch")).toEqual([]);
  });
});

describe("requirementProblems (AC4)", () => {
  const full = [
    "---",
    "id: req-041",
    "---",
    "# Ziel (Warum)",
    "x",
    "# Funktion (Was)",
    "x",
    "# Abnahmekriterien",
    "- [ ] Gegeben a, wenn b, dann c.",
    "- [ ] Gegeben a, wenn d, dann passiert NICHT e.",
    "# Constraints",
    "# Out of Scope",
    "- y",
  ].join("\n");

  it("nichts zu beanstanden bei der Form eines handgeschriebenen", () => {
    expect(requirementProblems(full)).toEqual([]);
  });

  it("nimmt auch die englischen Überschriften der Vorlage", () => {
    const en = full
      .replace("# Ziel (Warum)", "# Goal (Why)")
      .replace("# Funktion (Was)", "# Function (What)")
      .replace("# Abnahmekriterien", "# Acceptance Criteria");
    expect(requirementProblems(en)).toEqual([]);
  });

  it("nennt einen fehlenden Abschnitt", () => {
    expect(requirementProblems(full.replace("# Out of Scope", "# Sonstiges"))).toEqual([
      'Abschnitt "Out of Scope" fehlt',
    ]);
  });

  it("verlangt ein Kriterium der Form \"dann passiert NICHT\"", () => {
    expect(requirementProblems(full.replace("passiert NICHT e", "passiert e"))).toEqual([
      'kein Abnahmekriterium der Form "dann passiert NICHT"',
    ]);
  });
});
