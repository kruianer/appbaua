import { describe, expect, it } from "vitest";
import {
  handedEntry,
  withBuilt,
  CONSTRAINTS_HEADING,
  OUT_OF_SCOPE_HEADING,
  appendToSection,
  applyPage,
  chapterVerdict,
  changeScope,
  GUIDE_WORKER_VERSION,
  countProblem,
  criteriaTexts,
  deriveNegative,
  fullScope,
  guidePrompt,
  isBoundary,
  negativeSources,
  stopHolds,
  mentions,
  pageChange,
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
  type PageScope,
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
    // bug-057: übergeben ist nicht gebaut, wird aber auch nicht noch einmal genommen.
    expect(chapterVerdict(state({ handedTree: "t1" }))).toBe("handed");
    expect(chapterVerdict(state({ handedTree: "t0" }))).toBe("waiting");
    expect(chapterVerdict(state({ builtTree: "t0", handedTree: "t1" }))).toBe("handed");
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

describe("mentions", () => {
  it("findet einen Satz auch mit anderen Anführungszeichen, Groß/klein und ohne Schlusspunkt", () => {
    expect(mentions(["- [ ] … „keine restmenge wird kleiner als 0“"], "Keine Restmenge wird kleiner als 0.")).toBe(true);
    expect(mentions(["- [ ] etwas anderes"], "Keine Restmenge wird kleiner als 0.")).toBe(false);
  });
});

describe("appendToSection", () => {
  const md = "# A\n\n- a\n\n# Out of Scope\n\n- o\n";

  it("hängt an das Ende des Abschnitts, vor den nächsten", () => {
    expect(appendToSection(md, /^#\s+a\b/i, "A", ["- b"])).toBe("# A\n\n- a\n- b\n\n# Out of Scope\n\n- o\n");
  });

  it("hängt an den letzten Abschnitt", () => {
    expect(appendToSection(md, OUT_OF_SCOPE_HEADING, "Out of Scope", ["- p"])).toBe(
      "# A\n\n- a\n\n# Out of Scope\n\n- o\n- p\n",
    );
  });

  it("legt einen fehlenden Abschnitt vor dem genannten an", () => {
    expect(appendToSection(md, CONSTRAINTS_HEADING, "Constraints", ["- c"], OUT_OF_SCOPE_HEADING)).toBe(
      "# A\n\n- a\n\n# Constraints\n\n- c\n\n# Out of Scope\n\n- o\n",
    );
  });
});

const scope = (over: Partial<PageScope>): PageScope => ({
  rules: [],
  examples: [],
  notIntended: [],
  technical: [],
  screens: [],
  always: [],
  ...over,
});

describe("applyPage (AC5–AC10)", () => {
  const req = (title: string) => ({
    name: `${title}.md`,
    content: `# Ziel (Warum)\n\n${title}\n\n# Abnahmekriterien\n\n- [ ] Gegeben x, dann passiert NICHT y.\n\n# Out of Scope\n\n- nichts\n`,
  });

  it("eine Regel, die nirgends steht, kommt in jedes Requirement", () => {
    const out = applyPage([req("Mixen"), req("Regler")], scope({ rules: ["Keine Restmenge wird kleiner als 0."], examples: [], notIntended: [] }));
    for (const r of out) expect(r.content).toContain("„Keine Restmenge wird kleiner als 0.“");
  });

  it("eine Regel, die schon in einem steht, wird nicht verteilt — das entscheidet Claude", () => {
    const withRule = { ...req("Mixen"), content: req("Mixen").content.replace("- nichts", "- nichts\n\nKeine Restmenge wird kleiner als 0.") };
    const out = applyPage([withRule, req("Regler")], scope({ rules: ["Keine Restmenge wird kleiner als 0."], examples: [], notIntended: [] }));
    expect(out[1].content).not.toContain("Restmenge");
  });

  it("ein Beispiel landet als Kriterium bei dem Requirement, mit dem es am meisten teilt", () => {
    const out = applyPage([req("Mixen"), req("Regler korrigieren")], scope({
      rules: [],
      examples: ["Der Regler steht auf 350 ml: die Flasche hat danach 350 ml."],
      notIntended: [],
    }));
    expect(out[1].content).toContain("- [ ] Beispiel aus dem Handbuch, mit genau diesen Werten: „Der Regler steht auf 350 ml");
    expect(out[0].content).not.toContain("350 ml");
  });

  it("Bewusst nicht landet im Out of Scope", () => {
    const out = applyPage([req("Mixen")], scope({ rules: [], examples: [], notIntended: ["Kein Scannen von Barcodes"] }));
    expect(out[0].content).toMatch(/# Out of Scope\n\n- nichts\n- Kein Scannen von Barcodes\n$/);
  });

  it("Technisch steht in den Constraints JEDES Requirements", () => {
    const out = applyPage([req("Karte"), req("Bestellen"), req("Liste")], scope({ technical: ["Bestellungen als eigene Tabelle"] }));
    for (const r of out) {
      expect(r.content).toMatch(/# Constraints\n\n- Bestellungen als eigene Tabelle\n\n# Out of Scope/);
    }
  });

  it("steht Technisch schon in den Constraints, kommt es nicht doppelt", () => {
    const has = { ...req("Karte"), content: req("Karte").content.replace("# Out of Scope", "# Constraints\n\n- Bestellungen als eigene Tabelle.\n\n# Out of Scope") };
    const out = applyPage([has], scope({ technical: ["Bestellungen als eigene Tabelle"] }));
    expect(out[0].content.split("eigene Tabelle").length - 1).toBe(1);
  });

  it("eine Attrappe, die niemand nennt, kommt mit \"eng zu folgen\" zum passendsten Requirement", () => {
    const out = applyPage([req("Liste"), req("Karte öffnen")], scope({ screens: ["guide/bestellen/screens/karte.html"] }));
    expect(out[1].content).toContain("- Bildschirm-Attrappe `guide/bestellen/screens/karte.html` — ihr ist eng zu folgen.");
    expect(out[0].content).not.toContain("karte.html");
  });

  it("nennt ein Requirement die Attrappe schon mit \"eng zu folgen\", bleibt es dabei", () => {
    const has = { ...req("Karte"), content: req("Karte").content.replace("- nichts", "- nichts\n\nMockup: guide/bestellen/screens/karte.html — follow closely") };
    const out = applyPage([has], scope({ screens: ["guide/bestellen/screens/karte.html"] }));
    expect(out[0].content).not.toContain("Bildschirm-Attrappe");
  });

  it("jeder Satz aus Immer gilt wird ein Kriterium \"dann passiert NICHT\"", () => {
    const out = applyPage([req("Spielzug")], scope({ always: ["Kein Konto wird negativ.", "Niemand zieht zweimal."] }));
    const criteria = out[0].content;
    expect(criteria).toContain("dann passiert NICHT, dass gegen „Kein Konto wird negativ.“ verstoßen wird.");
    expect(criteria).toContain("dann passiert NICHT, dass gegen „Niemand zieht zweimal.“ verstoßen wird.");
  });
});

describe("pageChange / countProblem (AC11)", () => {
  const before = "# B\n\n## So funktioniert es\n\n- Eins.\n- Zwei.\n\n## Regeln\n\n- Erste Regel.\n\n## Technisch\n\n- Eigene Tabelle\n";

  it("ein ergänzter Satz unter Regeln ist genau eine Änderung", () => {
    const after = before.replace("- Erste Regel.", "- Erste Regel.\n- Stornieren geht nur vor der Arbeit.");
    const change = pageChange(before, after);
    expect(change.count).toBe(1);
    expect(change.added.get("Regeln")).toEqual(["Stornieren geht nur vor der Arbeit."]);
    expect(change.removed.size).toBe(0);
  });

  it("ein umformulierter Satz zählt einmal", () => {
    const change = pageChange(before, before.replace("- Zwei.", "- Zwei, anders."));
    expect(change.count).toBe(1);
  });

  it("keine Änderung unter den Überschriften zählt null", () => {
    expect(pageChange(before, before.replace("# B", "# B — neu")).count).toBe(0);
  });

  it("bei einer Änderung gilt Technisch trotzdem für das neue Requirement", () => {
    const after = before.replace("- Erste Regel.", "- Erste Regel.\n- Neu.");
    const scope = changeScope(pageChange(before, after), after, []);
    expect(scope.rules).toEqual(["Neu."]);
    expect(scope.technical).toEqual(["Eigene Tabelle"]);
  });

  it("Erstbau: eines je Punkt; Änderung: höchstens eines je geänderter Aussage", () => {
    expect(countProblem(3, { points: 3 })).toBeNull();
    expect(countProblem(2, { points: 3 })).toContain("eines je Punkt");
    expect(countProblem(1, { limit: 1 })).toBeNull();
    expect(countProblem(2, { limit: 1 })).toContain("eines je Änderung");
    expect(countProblem(1, { limit: 0 })).toBeNull();
  });
});

describe("Negativ-Kriterium aus der Seite (bug-055)", () => {
  const KI = [
    "---",
    "title: KI",
    "status: ready",
    "---",
    "",
    "# KI",
    "",
    "## So funktioniert es",
    "",
    "- In den Einstellungen gibt es einen Bereich KI.",
    "- Der OpenAI-Schlüssel wird dort gespeichert.",
    "- Ein Knopf testet die Verbindung.",
    "- Die Auswahl Textmodell wählt das Modell für Texte.",
    "- Die Auswahl Bildmodell wählt das Modell für Bilder.",
    "",
    "## Regeln",
    "",
    "- Ohne gespeicherten Schlüssel sind beide Auswahlen und der Test gesperrt.",
    "- Die Auswahl Textmodell zeigt nur Modelle, die Text schreiben.",
    "- Der Schlüssel wird nach dem Speichern nie wieder ganz angezeigt.",
    "- Die Liste der Modelle kommt von OpenAI.",
    "",
    "## Bewusst nicht",
    "",
    "- Kein Probebild aus diesem Bereich.",
    "",
  ].join("\n");

  const req = (title: string, body: string) => ({
    name: `${title}.md`,
    content: [
      "# Ziel (Warum)", "", body, "", "# Funktion (Was)", "", body, "",
      "# Abnahmekriterien", "", `- [ ] Gegeben ein Betreiber, wenn er ${title} nutzt, dann klappt es.`, "",
      "# Constraints", "", "# Out of Scope", "", "- nichts", "",
    ].join("\n"),
  });

  it("erkennt Regeln, die eine Grenze beschreiben", () => {
    expect(isBoundary("Ohne gespeicherten Schlüssel sind beide Auswahlen und der Test gesperrt.")).toBe(true);
    expect(isBoundary("Die Auswahl Textmodell zeigt nur Modelle, die Text schreiben.")).toBe(true);
    expect(isBoundary("Der Schlüssel wird nach dem Speichern nie wieder ganz angezeigt.")).toBe(true);
    expect(isBoundary("Keine Preise.")).toBe(true);
    expect(isBoundary("Die Liste der Modelle kommt von OpenAI.")).toBe(false);
    expect(isBoundary("Nurse und Niemand")).toBe(false);
  });

  it("1. aus einer Regel, die das Requirement betrifft und eine Grenze beschreibt", () => {
    const c = deriveNegative(
      req("Textmodell", "Die Auswahl Textmodell zeigt Modelle, die Text schreiben.").content,
      negativeSources(KI),
    );
    expect(c).toContain("dann passiert NICHT");
    expect(c).toContain("Die Auswahl Textmodell zeigt nur Modelle, die Text schreiben.");
  });

  it("2. sonst aus \"Bewusst nicht\"", () => {
    const c = deriveNegative(req("Bereich", "Ein Menüpunkt öffnet den Abschnitt.").content, negativeSources(KI));
    expect(c).toContain("dann passiert NICHT");
    expect(c).toContain("Kein Probebild aus diesem Bereich.");
  });

  it("3. sonst aus \"Immer gilt\"", () => {
    const c = deriveNegative("# x", { rules: [], notIntended: [], always: ["Der Stapel wird nie negativ."] });
    expect(c).toContain("dann passiert NICHT");
    expect(c).toContain("Der Stapel wird nie negativ.");
  });

  it("null, wenn die Seite nichts hergibt — die Pflicht bleibt", () => {
    expect(deriveNegative("# x", { rules: ["Die Liste kommt von OpenAI."], notIntended: [], always: [] })).toBeNull();
  });

  it("die KI-Seite: alle fünf Requirements haben danach ein Negativ-Kriterium und keine Beanstandung", () => {
    const five = [
      req("KI-Bereich", "In den Einstellungen gibt es einen Bereich KI."),
      req("Schlüssel speichern", "Der OpenAI-Schlüssel wird gespeichert und danach nur gekürzt angezeigt."),
      req("Verbindung testen", "Ein Knopf testet die Verbindung mit dem gespeicherten Schlüssel."),
      req("Textmodell", "Die Auswahl Textmodell wählt das Modell für Texte."),
      req("Bildmodell", "Die Auswahl Bildmodell wählt das Modell für Bilder."),
    ];
    for (const r of five) expect(requirementProblems(r.content)).toEqual(['kein Abnahmekriterium der Form "dann passiert NICHT"']);
    const out = applyPage(five, fullScope(KI));
    for (const r of out) expect(requirementProblems(r.content)).toEqual([]);
    const negativeOf = (i: number) => criteriaTexts(out[i].content).find((c) => c.includes("passiert NICHT")) ?? "";
    expect(negativeOf(1)).toContain("Der Schlüssel wird nach dem Speichern nie wieder ganz angezeigt.");
    expect(negativeOf(3)).toContain("Die Auswahl Textmodell zeigt nur Modelle, die Text schreiben.");
    expect(negativeOf(0)).toContain("Kein Probebild aus diesem Bereich.");
  });

  it("ein vorhandenes Negativ-Kriterium bleibt allein", () => {
    const r = req("Textmodell", "Die Auswahl Textmodell.");
    r.content = r.content.replace("dann klappt es.", "dann passiert NICHT, dass etwas bricht.");
    expect(criteriaTexts(applyPage([r], fullScope(KI))[0].content)).toEqual(criteriaTexts(r.content));
  });

  it("bei einer Änderung zählt die ganze Seite als Quelle, nicht nur das Neue", () => {
    const change = pageChange(KI, KI.replace("- Ein Knopf testet die Verbindung.", "- Ein Knopf testet die Verbindung.\n- Ein Hinweis nennt das Datum."));
    const s = changeScope(change, KI, []);
    expect(s.rules).toEqual([]);
    const out = applyPage([req("Hinweis", "Ein Hinweis nennt das Datum.")], s);
    expect(requirementProblems(out[0].content)).toEqual([]);
  });

  it("der Auftrag an Claude sagt, woraus das Negativ-Kriterium kommt", () => {
    const p = guidePrompt({
      chapter: "ki", screens: [], readyDir: "r", firstNumber: 1, points: 5,
      visionFile: "v", doneRequirementsDir: "d",
    });
    expect(p).toContain('sonst aus "## Bewusst nicht", sonst aus "## Immer gilt"');
  });
});

describe("stopped-Vermerk und Fassung des Workers (bug-055)", () => {
  it("ein Vermerk ohne Fassung stammt von vorher und hält nicht mehr", () => {
    expect(stopHolds({ commit: "c", reason: "r" })).toBe(false);
    expect(stopHolds({ commit: "c", reason: "r" }, 1)).toBe(true);
  });

  it("ein Vermerk der jetzigen Fassung hält, einer älteren nicht", () => {
    expect(stopHolds({ commit: "c", reason: "r", worker: GUIDE_WORKER_VERSION })).toBe(true);
    expect(stopHolds({ commit: "c", reason: "r", worker: GUIDE_WORKER_VERSION - 1 })).toBe(false);
    expect(stopHolds(undefined)).toBe(false);
  });

  it("die Notiz behält die Fassung", () => {
    const note = { ki: { stopped: { commit: "c", reason: "r", worker: 2 } } };
    expect(parseBuiltNote(serializeBuiltNote(note))).toEqual(note);
  });
});

describe("bug-057: übergeben vs. gebaut", () => {
  it("handedEntry behält den gebauten Stand und lässt einen Vermerk fallen", () => {
    expect(handedEntry(undefined, "n")).toEqual({ handed: "n" });
    expect(handedEntry({ built: "a", stopped: { commit: "s", reason: "x" } }, "n")).toEqual({ built: "a", handed: "n" });
  });

  it("withBuilt macht den übergebenen Stand zum gebauten — im Format {built}", () => {
    expect(withBuilt({ k: { built: "a", handed: "n" } }, "k")).toEqual({ k: { built: "n" } });
    const note = { k: { built: "a" } };
    expect(withBuilt(note, "k")).toBe(note);
    expect(withBuilt({}, "k")).toEqual({});
  });

  it("parseBuiltNote liest handed", () => {
    expect(parseBuiltNote('{"k":{"built":"a","handed":"n"}}')).toEqual({ k: { built: "a", handed: "n" } });
  });
});
