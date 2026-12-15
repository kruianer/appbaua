import { describe, it, expect } from "vitest";
import { pageExamples, pageProofPrompt, parsePageProof, pageDevDownText } from "./page-proof";
import { NO_VERDICT_REASON } from "./dev-proof";

// req-075: Prompt und Auswertung des EINEN Nachweis-Laufs je Handbuchseite.

const PAGE = "# X\n\n## So funktioniert es\n\n- a\n\n## Beispiele\n\n- Erstes.\n- Zweites.\n- Drittes.\n\n## Regeln\n\n- r\n";
const MDS = ["req-201-a.md", "req-202-b.md", "req-203-c.md"];

describe("pageExamples", () => {
  it("liest die Einträge unter ## Beispiele", () => {
    expect(pageExamples(PAGE)).toEqual(["Erstes.", "Zweites.", "Drittes."]);
  });
  it("ohne Seite oder Abschnitt: keine", () => {
    expect(pageExamples(null)).toEqual([]);
    expect(pageExamples("# X\n")).toEqual([]);
  });
});

describe("pageProofPrompt", () => {
  const base = {
    chapter: "bestellen",
    pagePath: "guide/bestellen/page.md",
    items: MDS.map((md) => ({ md, rel: `delivery/requirements/in-progress/${md}` })),
    examples: ["Erstes.", "Zweites.", "Drittes."],
    devUrl: "https://dev.x.de",
    commit: "abc1234",
  };
  it("nennt alle Requirements, alle Beispiele, nur dev und eine Urteilszeile je Requirement", () => {
    const p = pageProofPrompt(base);
    for (const md of MDS) expect(p).toContain(`delivery/requirements/in-progress/${md}`);
    expect(p).toContain("1. Erstes.");
    expect(p).toContain("3. Drittes.");
    expect(p).toContain("NIE gegen prod");
    expect(p).toContain("DEV-NACHWEIS: req-201:");
    expect(p).toContain("DEV-NACHWEIS: req-203:");
    expect(p).toContain("abc1234");
  });
  it("ohne Beispiele: die Kriterien direkt", () => {
    expect(pageProofPrompt({ ...base, examples: [] })).toContain("nennt keine Beispiele");
  });
  it("bug-058: ohne Schlüssel sagt der Hinweis selbst, dass das 'ohne Zugang' ergibt", () => {
    const p = pageProofPrompt(base);
    const hint = p.slice(p.indexOf("kein Nachweis-Schlüssel eingerichtet"));
    const block = hint.slice(0, hint.indexOf("\n- "));
    expect(block).toContain('lautet das Urteil "ohne Zugang", nicht');
    expect(block).toContain('"misslungen"');
    expect(block).toContain("401");
    expect(block).toContain("ungeprüft blieb");
  });
  it("bug-058: mit Schlüssel fehlt der Hinweis auf den leeren Schlüssel", () => {
    const p = pageProofPrompt({ ...base, hasAccessKey: true });
    expect(p).not.toContain("kein Nachweis-Schlüssel eingerichtet");
    expect(p).not.toContain("KEIN\n  Fehlschlag");
  });
});

describe("parsePageProof", () => {
  it("liest das Urteil je Requirement", () => {
    const r = parsePageProof(
      [
        "Bericht …",
        "DEV-NACHWEIS: req-201: gelungen — Liste da",
        "**DEV-NACHWEIS:** req-202: **misslungen** — Storno fehlt",
        "DEV-NACHWEIS: req-203: ohne Zugang — hinter Anmeldung",
      ].join("\n"),
      MDS,
    );
    expect(r.get("req-201-a.md")).toEqual({ verdict: "gelungen", findings: "Liste da" });
    expect(r.get("req-202-b.md")).toEqual({ verdict: "misslungen", findings: "Storno fehlt" });
    expect(r.get("req-203-c.md")).toEqual({ verdict: "ohne Zugang", findings: "hinter Anmeldung" });
  });
  it("fehlt die Zeile oder das Urteil, ist es misslungen", () => {
    const r = parsePageProof("DEV-NACHWEIS: req-201: weiß nicht", MDS);
    expect(r.get("req-201-a.md")).toEqual({ verdict: "misslungen", findings: NO_VERDICT_REASON });
    expect(r.get("req-202-b.md")).toEqual({ verdict: "misslungen", findings: NO_VERDICT_REASON });
  });
});

describe("pageDevDownText", () => {
  it("nennt Seite, Grund und alle betroffenen", () => {
    expect(pageDevDownText("bestellen", ["req-201-a.md", "req-203-c.md"], "dev-Umgebung nicht erreichbar: x")).toBe(
      "Nachweis der Seite bestellen nicht möglich — dev-Umgebung nicht erreichbar: x; req-201, req-203 nach failed/",
    );
  });
});
