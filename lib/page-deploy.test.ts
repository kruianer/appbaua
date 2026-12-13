import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, vi } from "vitest";
import {
  completeText,
  deployTriggerFrom,
  dispatchWorkflow,
  guideOfRequirement,
  incompleteText,
  noDispatchText,
  ownerRepoOf,
  parsePending,
  serializePending,
  withFinished,
  withRedSuiteNote,
  withoutPage,
  RED_SUITE_HEADING,
} from "./page-deploy";

// req-074: die Logik hinter "ein Deploy je Handbuchseite".

describe("guideOfRequirement", () => {
  it("liest das Kapitel aus dem Frontmatter", () => {
    expect(guideOfRequirement("---\nid: req-201\nguide: bestellen\n---\nText")).toBe("bestellen");
  });
  it("ohne Feld, ohne Frontmatter oder mit unbrauchbarem Wert: keine Seite", () => {
    expect(guideOfRequirement("---\nid: req-201\n---\nText")).toBeNull();
    expect(guideOfRequirement("Text")).toBeNull();
    expect(guideOfRequirement(null)).toBeNull();
    expect(guideOfRequirement("---\nguide: ../etc\n---\n")).toBeNull();
  });
});

describe("Liste der fertigen, noch nicht ausgelieferten Requirements", () => {
  it("hin und zurück, ohne Doppelte", () => {
    let p = withFinished({}, "bestellen", "req-202-b.md");
    p = withFinished(p, "bestellen", "req-201-a.md");
    p = withFinished(p, "bestellen", "req-201-a.md");
    p = withFinished(p, "lager", "req-210-x.md");
    expect(parsePending(serializePending(p))).toEqual({
      bestellen: ["req-201-a.md", "req-202-b.md"],
      lager: ["req-210-x.md"],
    });
    expect(withoutPage(p, "bestellen")).toEqual({ lager: ["req-210-x.md"] });
  });
  it("kaputte oder fehlende Datei heißt: nichts offen", () => {
    expect(parsePending(null)).toEqual({});
    expect(parsePending("{kaputt")).toEqual({});
    expect(parsePending("[1,2]")).toEqual({});
  });
});

describe("Texte im Verlauf", () => {
  it("unvollständige Seite nennt die Seite und was noch wartet", () => {
    expect(incompleteText("bestellen", ["req-203-c.md"])).toBe(
      "Seite bestellen unvollständig — es wartet noch req-203; kein Deploy",
    );
  });
  it("bug-056: ging Code mit, nennt sie den Deploy über den Push", () => {
    expect(incompleteText("bestellen", ["req-203-c.md"], true)).toBe(
      "Seite bestellen unvollständig — es wartet noch req-203; Deploy über den Push, weil Code dabei ist",
    );
  });
  it("vollständige Seite nennt alle Requirements", () => {
    expect(completeText("bestellen", ["req-203-c.md", "req-201-a.md", "req-202-b.md"], "x")).toContain(
      "req-201, req-202 und req-203",
    );
  });
});

describe("withRedSuiteNote", () => {
  const md = "---\nid: req-201\n---\n\n# Abnahmekriterien\n\n- [x] erledigt\n- [ ] offen\n";
  it("lässt die Kriterien, wie sie sind, und sagt, was rot war", () => {
    const out = withRedSuiteNote(md, "bestellen", "npm test: FAIL a.test.ts");
    expect(out).toContain("- [x] erledigt");
    expect(out).toContain("- [ ] offen");
    expect(out).toContain(RED_SUITE_HEADING);
    expect(out).toContain("FAIL a.test.ts");
  });
  it("ersetzt einen älteren Hinweis, statt sie anzuhäufen", () => {
    const twice = withRedSuiteNote(withRedSuiteNote(md, "bestellen", "alt"), "bestellen", "neu");
    expect(twice.split(RED_SUITE_HEADING)).toHaveLength(2);
    expect(twice).toContain("neu");
    expect(twice).not.toContain("alt\n");
  });
});

describe("deployTriggerFrom", () => {
  const wf = (file: string, content: string) => ({ file, content });

  it("Ischenka: push auf dev mit workflow_dispatch und paths-ignore", () => {
    const content = [
      "name: Deploy dev",
      "on:",
      "  push:",
      "    branches: [dev]",
      "    paths-ignore:",
      "      - 'delivery/**'",
      "  workflow_dispatch:",
      "jobs: {}",
    ].join("\n");
    expect(deployTriggerFrom([wf("deploy-dev.yml", content)], "dev")).toEqual({
      file: "deploy-dev.yml",
      dispatch: true,
      pathFilters: true,
    });
  });

  it("Mitdenka: nur push — kein Auslöser ohne Push", () => {
    const content = "on:\n  push:\n    branches:\n      - dev\n      - main\njobs: {}\n";
    expect(deployTriggerFrom([wf("deploy.yml", content)], "dev")).toEqual({
      file: "deploy.yml",
      dispatch: false,
      pathFilters: false,
    });
  });

  it("ein Workflow für einen anderen Branch zählt nicht", () => {
    const content = "on:\n  push:\n    branches: [main]\n  workflow_dispatch:\n";
    expect(deployTriggerFrom([wf("prod.yml", content)], "dev")).toBeNull();
  });

  it("Inline-Form und Platzhalter", () => {
    expect(deployTriggerFrom([wf("ci.yml", "on: [push, workflow_dispatch]\n")], "dev")?.dispatch).toBe(true);
    expect(deployTriggerFrom([wf("d.yml", "on:\n  push:\n    branches: ['de*']\n")], "dev")?.file).toBe("d.yml");
  });

  it("mehrere: der mit deploy im Namen gewinnt", () => {
    const push = "on:\n  push:\n";
    expect(deployTriggerFrom([wf("ci.yml", push), wf("deploy.yml", push)], "dev")?.file).toBe("deploy.yml");
  });

  it("appbauas eigener Deploy-Workflow lässt sich ohne Push starten", () => {
    const content = readFileSync(path.join(process.cwd(), ".github/workflows/deploy.yml"), "utf8");
    expect(deployTriggerFrom([wf("deploy.yml", content)], "dev")).toEqual({
      file: "deploy.yml",
      dispatch: true,
      pathFilters: false,
    });
  });
});

describe("noDispatchText", () => {
  it("nennt das Repo und was fehlt", () => {
    const t = noDispatchText("mitdenka", { file: "deploy.yml", dispatch: false, pathFilters: false });
    expect(t).toContain("mitdenka");
    expect(t).toContain(".github/workflows/deploy.yml");
    expect(t).toContain("workflow_dispatch");
  });
  it("auch, wenn es gar keinen Deploy-Workflow gibt", () => {
    expect(noDispatchText("x", null)).toContain("kein Deploy-Workflow");
  });
});

describe("dispatchWorkflow", () => {
  it("startet den Workflow auf dem Branch", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const res = await dispatchWorkflow("github.com/kruianer/ischenka", "deploy-dev.yml", "dev", "tok", fetchImpl as unknown as typeof fetch);
    expect(res.ok).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/kruianer/ischenka/actions/workflows/deploy-dev.yml/dispatches");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ ref: "dev" });
  });
  it("ein Fehler ist eine Antwort mit Grund, kein Wurf", async () => {
    const res = await dispatchWorkflow("github.com/a/b", "d.yml", "dev", "tok", (async () => new Response(null, { status: 403 })) as unknown as typeof fetch);
    expect(res).toEqual({ ok: false, detail: "d.yml nicht gestartet: HTTP 403" });
    const thrown = await dispatchWorkflow("github.com/a/b", "d.yml", "dev", "tok", (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch);
    expect(thrown.ok).toBe(false);
  });
  it("ownerRepoOf", () => {
    expect(ownerRepoOf("github.com/kruianer/appbaua")).toBe("kruianer/appbaua");
    expect(ownerRepoOf("https://github.com/kruianer/appbaua.git")).toBe("kruianer/appbaua");
    expect(ownerRepoOf("gitlab.com/x/y")).toBeNull();
  });
});
