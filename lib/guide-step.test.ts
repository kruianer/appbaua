import { describe, it, expect, vi } from "vitest";
import { executeStep, type ExecuteDeps } from "./execute-step";
import { defaultTaskTypes } from "./task-types";
import type { Repo } from "./repos";
import type { RunLogEntry } from "./run-log";
import type { GuideRecords } from "./guide";
import { frontmatterValue } from "./frontmatter";
import { criteriaOf } from "./acceptance-criteria";
import { REQUIRED_SECTIONS, missingSections } from "./guide";

// req-077: der Handbuch-Lauf, durchgespielt gegen ein Repo im Speicher. "Claude"
// ist hier eine Funktion, die Dateien schreibt — so, wie es der echte Lauf tut.

const repo: Repo = {
  id: "r1",
  name: "hausbar",
  url: "github.com/kruianer/hausbar",
  active: true,
  model: "sonnet",
  monitored: false,
};
const handbuch = { ...defaultTaskTypes().find((t) => t.id === "handbuch")!, active: true };
const now = new Date(2026, 11, 12, 10, 0, 0);
const READY = "delivery/requirements/ready";

type Files = Record<string, string>;

/** Ein Repo im Speicher: Arbeitskopie, letzter Commit, Gedächtnis des Workers. */
function fakeRepo(initial: Files, records: GuideRecords = {}) {
  let committed: Files = { ...initial };
  let files: Files = { ...initial };
  let memory: GuideRecords = JSON.parse(JSON.stringify(records));
  const commits: string[] = [];
  const children = (rel: string) => {
    const prefix = `${rel}/`;
    const out = new Set<string>();
    for (const f of Object.keys(files)) {
      if (f.startsWith(prefix)) out.add(f.slice(prefix.length).split("/")[0]);
    }
    return [...out];
  };
  return {
    get files() {
      return files;
    },
    get memory() {
      return memory;
    },
    commits,
    /** Der Betreiber ändert eine Datei und committet. */
    operator(rel: string, content: string) {
      files[rel] = content;
      committed = { ...files };
    },
    ready: () => children(READY).sort(),
    deps(claude: (files: Files, prompt: string) => string = () => "done"): Partial<ExecuteDeps> {
      return {
        token: "tok",
        now: () => now,
        prepareRepo: vi.fn(async () => {
          files = { ...committed };
          return { dir: "/w", branch: "dev" };
        }),
        listReady: vi.fn(async (_d: string, rel: string) => children(rel)),
        readRepoFile: vi.fn(async (_d: string, rel: string) => files[rel] ?? null),
        writeRepoFile: vi.fn(async (_d: string, rel: string, content: string) => {
          files[rel] = content;
        }),
        discardChanges: vi.fn(async () => {
          files = { ...committed };
        }),
        commitAndPush: vi.fn(async (_d: string, message: string) => {
          committed = { ...files };
          commits.push(message);
          return { pushed: true, detail: "auf dev gepusht" };
        }),
        headCommit: vi.fn(async () => "abc1234"),
        runClaude: vi.fn(async (_d: string, prompt: string) => {
          const report = claude(files, prompt);
          return { ok: true, summary: report, report };
        }),
        getRunTimeoutMs: vi.fn(async () => 60_000),
        setCurrentMd: vi.fn(async () => {}),
        setCurrentOutput: vi.fn(async () => {}),
        setCurrentModel: vi.fn(async () => {}),
        getGuideRecords: vi.fn(async () => JSON.parse(JSON.stringify(memory))),
        setGuideRecords: vi.fn(async (next: GuideRecords) => {
          memory = JSON.parse(JSON.stringify(next));
        }),
      };
    },
  };
}

const page = (o: {
  status?: string;
  points?: string[];
  rules?: string[];
  technisch?: string[];
  immer?: string;
} = {}) =>
  [
    "---",
    "title: Bestellen",
    `status: ${o.status ?? "ready"}`,
    "screens: [karte]",
    "---",
    "",
    "# Bestellen",
    "",
    "Gäste wählen am Handy einen Drink und bestellen ihn an der Hausbar.",
    "",
    "## So funktioniert es",
    ...(o.points ?? [
      "1. Der Gast öffnet die Karte.",
      "2. Er wählt einen Drink.",
      "3. Er schickt die Bestellung ab.",
    ]),
    "",
    "## Regeln",
    ...(o.rules ?? ["- Ein Gast bestellt höchstens drei Drinks auf einmal."]),
    "",
    "## Angaben",
    "- Name des Gastes",
    "",
    "## Beispiele",
    "- Anna bestellt einen Gin Tonic.",
    "",
    "## Bewusst nicht",
    "- Bezahlen.",
    "",
    "## Bildschirme",
    "- karte",
    ...(o.technisch ? ["", "## Technisch", ...o.technisch.map((t) => `- ${t}`)] : []),
    ...(o.immer ? ["", "## Immer gilt", o.immer] : []),
    "",
  ].join("\n");

/** Ein Requirement, wie Claude es schreibt — in der Form eines handgeschriebenen. */
const req = (title: string, extraCriteria: string[] = []) =>
  [
    "---",
    "id: req-999",
    `title: ${title}`,
    "app: hausbar",
    "area: Bestellen",
    "priority: high",
    "created: 2026-12-12",
    "---",
    "",
    "# Ziel (Warum)",
    "",
    "Gäste bestellen ohne Wartezeit.",
    "",
    "# Funktion (Was)",
    "",
    title,
    "",
    "# Abnahmekriterien",
    "",
    "- [ ] Gegeben die Karte ist offen, wenn der Gast tippt, dann sieht er den Drink.",
    "- [ ] Gegeben kein Drink gewählt, wenn er abschickt, dann passiert NICHT, dass eine Bestellung entsteht.",
    ...extraCriteria,
    "",
    "# Constraints",
    "",
    "- Keine.",
    "",
    "# Out of Scope",
    "",
    "- Bezahlen.",
    "",
  ].join("\n");

/** Claude, das je Punkt ein Requirement schreibt. */
const writes =
  (...titles: string[]) =>
  (files: Files) => {
    titles.forEach((t, i) => {
      files[`${READY}/req-${100 + i}-${t.toLowerCase().replace(/\s+/g, "-")}.md`] = req(t);
    });
    return "fertig";
  };

const base = (extra: Files = {}): Files => ({
  "guide/README.md": "# guide",
  "guide/map.md": "# Karte",
  "guide/_vorlage/page.md": page(),
  "guide/bestellen/page.md": page(),
  "guide/bestellen/screens/karte.html": "<html>Karte</html>",
  "delivery/requirements/done/req-039-alt.md": req("Alt"),
  "delivery/requirements/done/req-040-noch-aelter.md": req("Noch älter"),
  "delivery/vision.md": "# Vision\n\n- Prinzip: Gäste zahlen nie in der App.\n",
  ...extra,
});

const run = (r: ReturnType<typeof fakeRepo>, claude?: (f: Files, prompt: string) => string, log: RunLogEntry[] = []) =>
  executeStep(repo, handbuch, log, r.deps(claude));

describe("req-077: eine neue Seite auf ready", () => {
  it("AC1: drei Punkte → drei neue .md in ready/", async () => {
    const r = fakeRepo(base());
    const d = await run(r, writes("Karte öffnen", "Drink wählen", "Bestellung abschicken"));
    expect(d.kind === "error" ? d.message : "").toBe("");
    expect(d).toMatchObject({ kind: "success" });
    expect(r.ready()).toHaveLength(3);
    expect(r.commits).toHaveLength(1);
  });

  it("AC2: jede Datei trägt guide: bestellen im Frontmatter", async () => {
    const r = fakeRepo(base());
    await run(r, writes("Karte öffnen", "Drink wählen", "Bestellung abschicken"));
    for (const f of r.ready()) {
      expect(frontmatterValue(r.files[`${READY}/${f}`], "guide")).toBe("bestellen");
    }
  });

  it("AC3: höchste Nummer req-040 → req-041, req-042, req-043 (Datei und id)", async () => {
    const r = fakeRepo(base());
    await run(r, writes("Karte öffnen", "Drink wählen", "Bestellung abschicken"));
    expect(r.ready()).toEqual([
      "req-041-karte-öffnen.md",
      "req-042-drink-wählen.md",
      "req-043-bestellung-abschicken.md",
    ]);
    expect(r.ready().map((f) => frontmatterValue(r.files[`${READY}/${f}`], "id"))).toEqual([
      "req-041",
      "req-042",
      "req-043",
    ]);
  });

  it("AC3: zählt über alle Requirement-Ordner und vermischt keine Repos", async () => {
    const r = fakeRepo(
      base({ "delivery/requirements/draft/req-052-entwurf.md": req("Entwurf") }),
      // ein anderes Repo hat dieselbe Seite schon gebaut — zählt hier nicht
      { "anderes::bestellen": { built: { commit: "x", fingerprint: "y", page: "", at: "" } } },
    );
    await run(r, writes("A", "B", "C"));
    expect(r.ready().map((f) => f.slice(0, 7))).toEqual(["req-053", "req-054", "req-055"]);
  });

  it("AC4: dieselben Abschnitte wie ein handgeschriebenes, mit einem \"dann passiert NICHT\"", async () => {
    const r = fakeRepo(base());
    await run(r, writes("A", "B", "C"));
    for (const f of r.ready()) {
      const md = r.files[`${READY}/${f}`];
      expect(missingSections(md)).toEqual([]);
      expect(criteriaOf(md).some((c) => /dann passiert NICHT/.test(c.text))).toBe(true);
    }
    expect(REQUIRED_SECTIONS.map((s) => s.label)).toContain("Out of Scope");
  });

  it("AC4: ohne \"dann passiert NICHT\" entsteht keines — der Lauf scheitert", async () => {
    const r = fakeRepo(base());
    const d = await run(r, (files) => {
      for (const t of ["a", "b", "c"]) {
        files[`${READY}/req-1-${t}.md`] = req(t).replace(/dann passiert NICHT/, "dann kommt");
      }
      return "fertig";
    });
    expect(d.kind).toBe("error");
    expect(d.kind === "error" && d.message).toMatch(/dann passiert NICHT/);
    expect(r.ready()).toEqual([]);
  });

  it("AC5: der Satz aus ## Technisch steht in den Constraints JEDES Requirements", async () => {
    const r = fakeRepo(base({ "guide/bestellen/page.md": page({ technisch: ["Bestellungen als eigene Tabelle"] }) }));
    await run(r, writes("A", "B", "C"));
    expect(r.ready()).toHaveLength(3);
    for (const f of r.ready()) {
      const md = r.files[`${READY}/${f}`];
      const constraints = md.split("# Constraints")[1].split("# Out of Scope")[0];
      expect(constraints).toContain("Bestellungen als eigene Tabelle");
    }
  });

  it("AC6: die Attrappe karte.html wird genannt, mit dem Hinweis, ihr eng zu folgen", async () => {
    const r = fakeRepo(base());
    await run(r, writes("A", "B", "C"));
    const all = r.ready().map((f) => r.files[`${READY}/${f}`]);
    expect(
      all.some((md) =>
        md.split("\n").some((l) => l.includes("guide/bestellen/screens/karte.html") && /eng zu folgen/.test(l)),
      ),
    ).toBe(true);
  });

  it("AC7: jeder Satz unter ## Immer gilt wird ein \"dann passiert NICHT\"-Kriterium", async () => {
    const regeln = page({
      points: ["1. Die Runde beginnt."],
      immer: "Kein Konto ist je im Minus. Jeder Spieler hat genau eine Figur.",
    }).replace("title: Bestellen", "title: Regeln");
    const r = fakeRepo({
      "guide/regeln/page.md": regeln,
      "delivery/requirements/done/req-010-x.md": req("x"),
    });
    await run(r, writes("Runde"));
    expect(r.ready()).toEqual(["req-011-runde.md"]);
    const crit = criteriaOf(r.files[`${READY}/req-011-runde.md`]).map((c) => c.text);
    for (const s of ["Kein Konto ist je im Minus", "Jeder Spieler hat genau eine Figur"]) {
      expect(crit.some((c) => c.includes(s) && /dann passiert NICHT/.test(c))).toBe(true);
    }
  });

  it("AC16: die Seite bleibt unverändert, status steht weiter auf ready — auch wenn Claude hineinschreibt", async () => {
    const r = fakeRepo(base());
    const before = r.files["guide/bestellen/page.md"];
    await run(r, (files) => {
      files["guide/bestellen/page.md"] = before.replace("status: ready", "status: done");
      return writes("A", "B", "C")(files);
    });
    expect(r.ready()).toHaveLength(3);
    expect(r.files["guide/bestellen/page.md"]).toBe(before);
    expect(frontmatterValue(r.files["guide/bestellen/page.md"], "status")).toBe("ready");
    // gemerkt außerhalb des Repos, aus welchem Stand gebaut wurde
    expect(r.memory["hausbar::bestellen"].built?.commit).toBe("abc1234");
  });

  it("zu wenige Requirements für drei Punkte: Fehler, keine Datei, kein neuer Versuch ohne Änderung", async () => {
    const r = fakeRepo(base());
    const d = await run(r, writes("A", "B"));
    expect(d.kind).toBe("error");
    expect(r.ready()).toEqual([]);
    expect(await run(r, writes("A", "B", "C"))).toEqual({ kind: "skip" });
  });
});

describe("req-077: eine schon gebaute Seite", () => {
  async function built(extra: Files = {}) {
    const r = fakeRepo(base(extra));
    await run(r, writes("A", "B", "C"));
    expect(r.ready()).toHaveLength(3);
    return r;
  }

  it("AC8: ein ergänzter Satz unter ## Regeln → genau EIN Requirement über diesen Satz", async () => {
    const r = await built();
    const satz = "Nach 23 Uhr gibt es keine Bestellungen mehr.";
    r.operator(
      "guide/bestellen/page.md",
      page({ rules: ["- Ein Gast bestellt höchstens drei Drinks auf einmal.", `- ${satz}`] }),
    );
    const claude = vi.fn((files: Files) => {
      files[`${READY}/req-200-sperrstunde.md`] = req("Sperrstunde").replace("Gäste bestellen ohne Wartezeit.", satz);
      return "fertig";
    });
    const d = await run(r, claude);
    expect(d.kind).toBe("success");
    expect(r.ready()).toHaveLength(4);
    expect(r.ready()[3]).toBe("req-044-sperrstunde.md");
    expect(r.files[`${READY}/req-044-sperrstunde.md`]).toContain(satz);
  });

  it("AC8: der Auftrag nennt nur den Unterschied, und mehr als ein Requirement je Satz scheitert", async () => {
    const r = await built();
    const satz = "Nach 23 Uhr gibt es keine Bestellungen mehr.";
    r.operator(
      "guide/bestellen/page.md",
      page({ rules: ["- Ein Gast bestellt höchstens drei Drinks auf einmal.", `- ${satz}`] }),
    );
    const deps = r.deps(writes("X", "Y"));
    const d = await executeStep(repo, handbuch, [], deps);
    const prompt = (deps.runClaude as ReturnType<typeof vi.fn>).mock.calls[0][1] as string;
    expect(prompt).toContain(satz);
    expect(prompt).not.toContain("Er wählt einen Drink");
    expect(d.kind).toBe("error");
    expect(r.ready()).toHaveLength(3);
  });

  it("AC9: nichts geändert → kein Requirement, der Verlauf sagt, sie entspricht dem gebauten Stand", async () => {
    const r = await built();
    const claude = vi.fn(writes("Z"));
    const d = await run(r, claude);
    expect(claude).not.toHaveBeenCalled();
    expect(r.ready()).toHaveLength(3);
    expect(d.kind).toBe("success");
    expect(d.kind === "success" && d.message).toMatch(/guide\/bestellen\/page\.md.*entspricht dem gebauten Stand|entspricht dem gebauten Stand.*guide\/bestellen\/page\.md/);
    // einmal am Tag, nicht bei jedem Durchgang
    const log: RunLogEntry[] = [
      {
        id: 1,
        repo: "hausbar",
        taskType: "Handbuch",
        status: "success",
        message: d.kind === "success" ? d.message : "",
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
      } as RunLogEntry,
    ];
    expect(await run(r, claude, log)).toEqual({ kind: "skip" });
  });

  it("eine geänderte Attrappe gilt als Abweichung", async () => {
    const r = await built();
    r.operator("guide/bestellen/screens/karte.html", "<html>Karte neu</html>");
    const claude = vi.fn(() => "SCHON GEBAUT: nur die Gestaltung, in components/Karte.tsx");
    const d = await run(r, claude);
    expect(claude).toHaveBeenCalled();
    expect(d.kind).toBe("success");
    expect(r.ready()).toHaveLength(3);
  });
});

describe("req-077: was keine Requirements macht", () => {
  it("AC10: eine Seite auf draft → kein Requirement, Claude läuft nicht", async () => {
    const r = fakeRepo({ "guide/lager/page.md": page({ status: "draft" }) });
    const claude = vi.fn(writes("A"));
    expect(await run(r, claude)).toEqual({ kind: "skip" });
    expect(claude).not.toHaveBeenCalled();
    expect(r.ready()).toEqual([]);
  });

  it("AC11: widerspricht der Vision → kein Requirement, der Verlauf nennt das Prinzip", async () => {
    const r = fakeRepo(base());
    const d = await run(r, (files) => {
      files[`${READY}/req-1-x.md`] = "halb"; // was Claude angefangen hat, fällt weg
      delete files[`${READY}/req-1-x.md`];
      return "VERWORFEN: Prinzip \"Gäste zahlen nie in der App\" — die Seite verlangt Bezahlen am Handy.";
    });
    expect(d.kind).toBe("success");
    expect(d.kind === "success" && d.message).toContain("Gäste zahlen nie in der App");
    expect(d.kind === "success" && d.message).toMatch(/widerspricht der Vision/);
    expect(r.ready()).toEqual([]);
    expect(r.commits).toEqual([]);
    // dieser Stand läuft nicht bei jedem Durchgang erneut
    expect(await run(r, writes("A", "B", "C"))).toEqual({ kind: "skip" });
  });

  it("AC12/AC13: zwei Seiten warten → ein Lauf bearbeitet genau eine, der nächste am selben Tag die zweite", async () => {
    const r = fakeRepo(
      base({
        "guide/abrechnen/page.md": page({ points: ["1. Die Wirtin rechnet ab."] }).replace("Bestellen", "Abrechnen"),
      }),
    );
    const claude = (files: Files, prompt: string) =>
      prompt.includes("guide/abrechnen/page.md")
        ? writes("Abrechnen")(files)
        : writes("A", "B", "C")(files);
    const first = await run(r, claude);
    expect(first.kind === "success" && first.md).toBe("guide/abrechnen/page.md");
    expect(r.ready()).toEqual(["req-041-abrechnen.md"]);

    const log: RunLogEntry[] = [
      {
        id: 1,
        repo: "hausbar",
        taskType: "Handbuch",
        status: "success",
        message: first.kind === "success" ? first.message : "",
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
      } as RunLogEntry,
    ];
    const second = await run(r, claude, log);
    expect(second.kind === "success" && second.md).toBe("guide/bestellen/page.md");
    expect(r.ready()).toHaveLength(4);
  });

  it("AC15: kein guide/ → kein Requirement und kein Fehlschlag", async () => {
    const r = fakeRepo({ "delivery/vision.md": "# Vision" });
    const claude = vi.fn(writes("A"));
    const d = await run(r, claude);
    expect(d).toEqual({ kind: "skip" });
    expect(claude).not.toHaveBeenCalled();
  });

  it("ohne Begründung und ohne Datei: Fehler", async () => {
    const r = fakeRepo(base());
    const d = await run(r, () => "habe nichts gemacht");
    expect(d.kind).toBe("error");
  });
});
