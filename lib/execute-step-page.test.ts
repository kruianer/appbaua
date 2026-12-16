import { describe, it, expect, vi } from "vitest";
import { executeStep, type ExecuteDeps } from "./execute-step";
import { defaultTaskTypes } from "./task-types";
import type { Repo } from "./repos";
import { GATE_RED_MESSAGE, type TestGateResult } from "./test-gate";
import { NO_CHANGES_DETAIL } from "./workspace";
import { PAGE_PENDING_FILE, RED_SUITE_HEADING, parsePending } from "./page-deploy";
import { RELEASE_INFO_MARKER } from "./release-info";
import { GUIDE_BUILT_FILE, parseBuiltNote } from "./guide";
import {
  DEV_PROOF_SKIPPED_LABEL,
  DEV_STATE_UNCONFIRMED_MESSAGE,
  MISSING_PREREQUISITE_LABEL,
  NO_ACCESS_SECTION_REASON,
  NO_DEV_URL_REASON,
  NO_PROOF_KEY_REASON,
} from "./dev-proof";

// req-074: Ein Deploy je Handbuchseite statt je Requirement — der Ablauf im
// Worker, gegen ein Repo im Speicher. Jeder Push wird mitgeschrieben, samt
// der Frage, ob er einen Deploy auslöst (ohne `skipCi`), und jeder Start des
// Deploy-Workflows ohne Push.

const requirement = defaultTaskTypes().find((t) => t.id === "requirement")!;
const bug = defaultTaskTypes().find((t) => t.id === "bug")!;
const now = new Date(2026, 11, 12, 10, 0, 0);

const R = "delivery/requirements";

const req = (id: string, guide: string | null, ticked = false) =>
  [
    "---",
    `id: ${id}`,
    `title: ${id}`,
    ...(guide ? [`guide: ${guide}`] : []),
    "---",
    "",
    "# Abnahmekriterien",
    "",
    `- [${ticked ? "x" : " "}] Gegeben etwas, wenn etwas, dann etwas.`,
    "",
  ].join("\n");

const DEPLOY_WITH_DISPATCH = "name: deploy\non:\n  push:\n    branches: [dev]\n  workflow_dispatch:\njobs: {}\n";
const DEPLOY_PUSH_ONLY = "name: deploy\non:\n  push:\n    branches: [dev, main]\njobs: {}\n";

type Push = { message: string; skipCi: boolean; allowEmpty: boolean; pending: string | null; built: string | null };

/** Ein Repo im Speicher: Dateien, Pushes, Deploys. */
function fakeRepo(name: string, files: Record<string, string>) {
  const fs = new Map(Object.entries(files));
  const pushes: Push[] = [];
  const dispatches: { url: string; file: string; ref: string }[] = [];
  const gates: (string[] | null)[] = [];
  const dir = `/work/${name}`;
  const list = (rel: string) =>
    [...fs.keys()]
      .filter((k) => k.startsWith(`${rel}/`) && !k.slice(rel.length + 1).includes("/"))
      .map((k) => k.slice(rel.length + 1));
  const deps = (over: Partial<ExecuteDeps> & { gate?: () => TestGateResult } = {}): Partial<ExecuteDeps> => ({
    token: "tok",
    now: () => now,
    prepareRepo: vi.fn(async () => ({ dir, branch: "dev" })),
    listReady: vi.fn(async (_d: string, rel: string) => list(rel)),
    readRepoFile: vi.fn(async (_d: string, rel: string) => fs.get(rel) ?? null),
    writeRepoFile: vi.fn(async (_d: string, rel: string, content: string) => {
      fs.set(rel, content);
    }),
    moveMd: vi.fn(async (_d: string, from: string, to: string) => {
      const c = fs.get(from);
      if (c === undefined) throw new Error(`ENOENT ${from}`);
      fs.delete(from);
      fs.set(to, c);
    }),
    repoPathExists: vi.fn(async (_d: string, rel: string) => fs.has(rel)),
    runClaude: vi.fn(async () => ({ ok: true, summary: "fertig", report: "LAUFZEITVERHALTEN: nein" })),
    getRunTimeoutMs: vi.fn(async () => 60 * 60_000),
    commitAndPush: vi.fn(async (_d: string, message: string, _t: string, opts?: { skipCi?: boolean; allowEmpty?: boolean }) => {
      pushes.push({
        message,
        skipCi: Boolean(opts?.skipCi),
        allowEmpty: Boolean(opts?.allowEmpty),
        pending: fs.get(PAGE_PENDING_FILE) ?? null,
        built: fs.get(GUIDE_BUILT_FILE) ?? null,
      });
      return { pushed: true, detail: "auf dev gepusht" };
    }),
    pushStages: vi.fn(async () => ({ pushed: 0, detail: "" })),
    discardChanges: vi.fn(async () => {}),
    headCommit: vi.fn(async () => "abc1234"),
    gitRevParse: vi.fn(async () => "abc1234abc1234"),
    branchTips: vi.fn(async () => null),
    bringWorkHome: vi.fn(async () => ({ notes: [], stranded: [] })),
    workDelivered: vi.fn(async () => ({ ok: true }) as const),
    changedFiles: vi.fn(async () => ["lib/bestellen.ts"]),
    runTestGate: vi.fn(async (_d: string, _s: string | null, related?: string[] | null) => {
      gates.push(related ?? null);
      const result = over.gate ? over.gate() : null;
      return (
        result ?? {
          status: "green" as const,
          command: related ? "npx vitest related --run" : "npm test",
          reason: "",
          scope: related ? ("related" as const) : ("full" as const),
        }
      );
    }),
    findMissingTools: vi.fn(async () => [] as string[]),
    findStranded: vi.fn(async () => null),
    dispatchDeploy: vi.fn(async (url: string, file: string, ref: string) => {
      dispatches.push({ url, file, ref });
      return { ok: true, detail: `${file} auf ${ref} gestartet` };
    }),
    setCurrentMd: vi.fn(async () => {}),
    setCurrentOutput: vi.fn(async () => {}),
    setCurrentModel: vi.fn(async () => {}),
    getNetworkAbortCounts: vi.fn(async () => ({})),
    setNetworkAbortCounts: vi.fn(async () => {}),
    getIdeaMentions: vi.fn(async () => ({})),
    setIdeaMentions: vi.fn(async () => {}),
    ...over,
  });
  /** Ein Push, der einen Deploy auslöst: alles ohne `[skip ci]`. */
  const deploys = () => pushes.filter((p) => !p.skipCi).length + dispatches.length;
  return { fs, pushes, dispatches, gates, deps, deploys, repo: { id: name, name, url: `github.com/kruianer/${name}`, active: true, monitored: false } as Repo };
}

/** Drei Requirements der Seite "bestellen", req-201 bis req-203 in ready/. */
function bestellen(workflow = DEPLOY_WITH_DISPATCH, name = "ischenka") {
  return fakeRepo(name, {
    [`${R}/ready/req-201-a.md`]: req("req-201", "bestellen"),
    [`${R}/ready/req-202-b.md`]: req("req-202", "bestellen"),
    [`${R}/ready/req-203-c.md`]: req("req-203", "bestellen"),
    ".github/workflows/deploy.yml": workflow,
  });
}

describe("req-074: ein Deploy je Handbuchseite", () => {
  it("AC1: req-201 fertig, zwei der Seite warten noch — der Commit ist auf dev, es läuft KEIN Deploy", async () => {
    const r = bestellen();
    const d = await executeStep(r.repo, requirement, [], r.deps());
    expect(d.kind).toBe("success");
    expect(r.pushes).toHaveLength(1);
    expect(r.pushes[0].message).toContain("req-201-a.md");
    expect(r.pushes[0].skipCi).toBe(true);
    expect(r.dispatches).toHaveLength(0);
    expect(r.deploys()).toBe(0);
    // Gepusht mitsamt der Liste der Seite — der nächste Lauf weiß, was fertig ist.
    expect(parsePending(r.pushes[0].pending)).toEqual({ bestellen: ["req-201-a.md"] });
    expect(r.fs.has(`${R}/done/req-201-a.md`)).toBe(true);
  });

  it("AC2: beim Bau von req-201 laufen nur die betroffenen Tests, nicht die volle Suite", async () => {
    const r = bestellen();
    const d = await executeStep(r.repo, requirement, [], r.deps());
    expect(r.gates).toEqual([["lib/bestellen.ts"]]);
    expect(d.kind === "success" && d.message).toContain("nur betroffene Tests");
  });

  it("AC2: lassen sich keine geänderten Dateien bestimmen, läuft die volle Suite", async () => {
    const r = bestellen();
    await executeStep(r.repo, requirement, [], r.deps({ changedFiles: vi.fn(async () => []) }));
    expect(r.gates).toEqual([null]);
  });

  it("AC3+AC4: req-203 vollendet die Seite — volle Suite genau EINMAL, dann genau EIN Deploy; der Verlauf nennt alle drei und die Seite", async () => {
    const r = bestellen();
    await executeStep(r.repo, requirement, [], r.deps());
    await executeStep(r.repo, requirement, [], r.deps());
    r.gates.length = 0;
    const before = r.deploys();
    const d = await executeStep(r.repo, requirement, [], r.deps());
    expect(d.kind).toBe("success");
    // Genau einmal die volle Suite (null = keine Einschränkung auf betroffene Tests).
    expect(r.gates).toEqual([null]);
    expect(before).toBe(0);
    expect(r.deploys()).toBe(1);
    expect(r.dispatches).toEqual([{ url: "github.com/kruianer/ischenka", file: "deploy.yml", ref: "dev" }]);
    const msg = d.kind === "success" ? d.message : "";
    expect(msg).toContain("Seite bestellen");
    expect(msg).toContain("req-201");
    expect(msg).toContain("req-202");
    expect(msg).toContain("req-203");
    // Ausgeliefert: die Seite steht nicht mehr in der Liste.
    expect(parsePending(r.fs.get(PAGE_PENDING_FILE) ?? null)).toEqual({});
  });

  it("AC3: auch die volle Suite am Ende läuft nur einmal — nicht je Requirement der Seite", async () => {
    const r = bestellen();
    for (let i = 0; i < 3; i++) await executeStep(r.repo, requirement, [], r.deps());
    expect(r.gates.filter((g) => g === null)).toHaveLength(1);
  });

  it("AC5: req-203 wartet noch in ready/ — kein Deploy, der Verlauf nennt die Seite als unvollständig", async () => {
    const r = bestellen();
    await executeStep(r.repo, requirement, [], r.deps());
    const d = await executeStep(r.repo, requirement, [], r.deps());
    expect(r.deploys()).toBe(0);
    expect(d.kind === "success" && d.message).toContain("Seite bestellen unvollständig");
    expect(d.kind === "success" && d.message).toContain("req-203");
    expect(d.kind === "success" && d.message).toContain("kein Deploy");
  });

  it("AC6: alle drei fertig und die volle Suite rot — alle drei .md in ready/, keine in failed/", async () => {
    const r = bestellen();
    await executeStep(r.repo, requirement, [], r.deps());
    await executeStep(r.repo, requirement, [], r.deps());
    const d = await executeStep(
      r.repo,
      requirement,
      [],
      r.deps({
        gate: () => ({ status: "red", command: "npm test", reason: "npm test: FAIL lib/x.test.ts", failures: 1 }),
        // Die Reparatur bringt nichts, damit es rot bleibt.
        runClaude: vi
          .fn()
          .mockResolvedValueOnce({ ok: true, summary: "fertig", report: "LAUFZEITVERHALTEN: nein" })
          .mockResolvedValue({ ok: false, summary: "Reparatur ging nicht", report: "" }),
      }),
    );
    expect(d.kind).toBe("error");
    expect(d.kind === "error" && d.message).toContain(GATE_RED_MESSAGE);
    for (const md of ["req-201-a.md", "req-202-b.md", "req-203-c.md"]) {
      expect(r.fs.has(`${R}/ready/${md}`)).toBe(true);
      expect(r.fs.has(`${R}/failed/${md}`)).toBe(false);
      expect(r.fs.has(`${R}/done/${md}`)).toBe(false);
    }
    expect(r.deploys()).toBe(0);
    expect(parsePending(r.fs.get(PAGE_PENDING_FILE) ?? null)).toEqual({});
  });

  it("AC7: der nächste Lauf findet die erfüllten Kriterien von req-201 noch abgehakt vor", async () => {
    const r = bestellen();
    // Claude hakt die Kriterien ab, wie es der Auftrag verlangt.
    const ticking = (mdPath: string) => {
      r.fs.set(mdPath, (r.fs.get(mdPath) ?? "").replace("- [ ]", "- [x]"));
    };
    const claude = vi.fn(async () => {
      for (const k of [...r.fs.keys()]) if (k.includes("/in-progress/")) ticking(k);
      return { ok: true, summary: "fertig", report: "LAUFZEITVERHALTEN: nein" };
    });
    await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude }));
    await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude }));
    let calls = 0;
    await executeStep(
      r.repo,
      requirement,
      [],
      r.deps({
        gate: () => ({ status: "red", command: "npm test", reason: "npm test: FAIL lib/x.test.ts", failures: 1 }),
        runClaude: vi.fn(async () => {
          calls += 1;
          if (calls === 1) return claude();
          return { ok: false, summary: "Reparatur ging nicht", report: "" };
        }),
      }),
    );
    // Der nächste Lauf nimmt req-201 auf — und findet es so vor.
    let seen = "";
    await executeStep(
      r.repo,
      requirement,
      [],
      r.deps({
        runClaude: vi.fn(async () => {
          seen = r.fs.get(`${R}/in-progress/req-201-a.md`) ?? "";
          return { ok: true, summary: "fertig", report: "LAUFZEITVERHALTEN: nein" };
        }),
      }),
    );
    expect(seen).toContain("- [x] Gegeben etwas");
    expect(seen).not.toContain("- [ ]");
    // ... und erfährt, was rot war.
    expect(seen).toContain(RED_SUITE_HEADING);
    expect(seen).toContain("FAIL lib/x.test.ts");
  });

  it("AC8: ein von Hand geschriebenes Requirement OHNE guide: deployt sofort, volle Suite", async () => {
    const r = fakeRepo("ischenka", {
      [`${R}/ready/req-300-hand.md`]: req("req-300", null),
      [`${R}/ready/req-301-x.md`]: req("req-301", "bestellen"),
      ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
    });
    const d = await executeStep(r.repo, requirement, [], r.deps());
    expect(d.kind).toBe("success");
    expect(r.pushes).toHaveLength(1);
    expect(r.pushes[0].skipCi).toBe(false);
    expect(r.deploys()).toBe(1);
    expect(r.gates).toEqual([null]);
    expect(r.fs.get(PAGE_PENDING_FILE)).toBeUndefined();
  });

  it("AC9: ein Bug deployt sofort und wartet NICHT auf eine Seite — auch mit guide: im Frontmatter", async () => {
    const r = fakeRepo("ischenka", {
      "delivery/bugs/ready/bug-100-x.md": req("bug-100", "bestellen"),
      [`${R}/ready/req-201-a.md`]: req("req-201", "bestellen"),
      ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
    });
    const d = await executeStep(r.repo, bug, [], r.deps());
    expect(d.kind).toBe("success");
    expect(r.pushes).toHaveLength(1);
    expect(r.pushes[0].skipCi).toBe(false);
    expect(r.deploys()).toBe(1);
    expect(r.gates).toEqual([null]);
  });

  it("AC10: zwei Repos gleichzeitig — nur das Repo, das seine Seite vollendet, deployt", async () => {
    const a = fakeRepo("ischenka", {
      [`${R}/ready/req-201-a.md`]: req("req-201", "bestellen"),
      ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
    });
    const b = fakeRepo("mitdenka", {
      [`${R}/ready/req-201-a.md`]: req("req-201", "bestellen"),
      [`${R}/ready/req-202-b.md`]: req("req-202", "bestellen"),
      ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
    });
    await Promise.all([
      executeStep(a.repo, requirement, [], a.deps()),
      executeStep(b.repo, requirement, [], b.deps()),
    ]);
    expect(a.deploys()).toBe(1);
    expect(a.dispatches[0].url).toBe("github.com/kruianer/ischenka");
    expect(b.deploys()).toBe(0);
    expect(parsePending(b.fs.get(PAGE_PENDING_FILE) ?? null)).toEqual({ bestellen: ["req-201-a.md"] });
    expect(parsePending(a.fs.get(PAGE_PENDING_FILE) ?? null)).toEqual({});
  });

  it("AC11: Deploy-Workflow ohne Auslöser für den Worker — die Seite wird über den Push deployt, und der Verlauf nennt Repo und was fehlt", async () => {
    const r = fakeRepo("mitdenka", {
      [`${R}/ready/req-201-a.md`]: req("req-201", "bestellen"),
      ".github/workflows/deploy.yml": DEPLOY_PUSH_ONLY,
    });
    const d = await executeStep(r.repo, requirement, [], r.deps());
    expect(d.kind).toBe("success");
    expect(r.dispatches).toHaveLength(0);
    expect(r.deploys()).toBe(1);
    const deployPush = r.pushes.find((p) => !p.skipCi)!;
    expect(deployPush.allowEmpty).toBe(true);
    // Die Liste ist im Deploy-Push schon bereinigt.
    expect(parsePending(deployPush.pending)).toEqual({});
    const msg = d.kind === "success" ? d.message : "";
    expect(msg).toContain("mitdenka");
    expect(msg).toContain("workflow_dispatch");
    expect(msg).toContain("deploy.yml");
  });

  it("AC11: scheitert der Start ohne Push, geht der Deploy über einen Push hinaus und der Verlauf sagt warum", async () => {
    const r = fakeRepo("ischenka", {
      [`${R}/ready/req-201-a.md`]: req("req-201", "bestellen"),
      ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
    });
    const d = await executeStep(
      r.repo,
      requirement,
      [],
      r.deps({ dispatchDeploy: vi.fn(async () => ({ ok: false, detail: "deploy.yml nicht gestartet: HTTP 403" })) }),
    );
    expect(d.kind).toBe("success");
    expect(r.pushes.filter((p) => !p.skipCi)).toHaveLength(1);
    expect(d.kind === "success" && d.message).toContain("HTTP 403");
  });

  it("Constraint: bricht ein Lauf zwischen Push und Deploy ab, liefert der nächste Lauf dieses Repos die Seite aus", async () => {
    const r = fakeRepo("ischenka", {
      // req-201 und req-202 sind fertig und gepusht, der Deploy kam nie.
      [`${R}/done/req-201-a.md`]: req("req-201", "bestellen", true),
      [`${R}/done/req-202-b.md`]: req("req-202", "bestellen", true),
      [PAGE_PENDING_FILE]: JSON.stringify({ bestellen: ["req-201-a.md", "req-202-b.md"] }),
      ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
    });
    const d = await executeStep(r.repo, requirement, [], r.deps());
    expect(d.kind).toBe("success");
    expect(r.gates).toEqual([null]);
    expect(r.deploys()).toBe(1);
    expect(d.kind === "success" && d.message).toContain("req-201");
    expect(parsePending(r.fs.get(PAGE_PENDING_FILE) ?? null)).toEqual({});
  });

  it("die Release-Info eines Requirements der Seite entsteht wie bisher", async () => {
    const r = bestellen();
    await executeStep(
      r.repo,
      requirement,
      [],
      r.deps({
        runClaude: vi.fn(async () => ({
          ok: true,
          summary: "fertig",
          report: `LAUFZEITVERHALTEN: nein\n${RELEASE_INFO_MARKER}\nBestellen geht jetzt.`,
        })),
      }),
    );
    expect([...r.fs.keys()].some((k) => k.includes("release-info") || k.includes("release"))).toBe(true);
  });

  it("ein Push ohne Änderung gilt nicht als gescheitert", async () => {
    const r = bestellen();
    const d = await executeStep(
      r.repo,
      requirement,
      [],
      r.deps({ commitAndPush: vi.fn(async () => ({ pushed: false, detail: NO_CHANGES_DETAIL })) }),
    );
    expect(d.kind).toBe("success");
  });
});

// req-075: Ein Nachweis in dev je Handbuchseite statt je Requirement.

const DEVOPS = "## Environments\n\n| Environment | Branch | URL |\n|---|---|---|\n| dev | dev | https://dev.x.de |\n";
const PAGE = [
  "---",
  "status: ready",
  "---",
  "",
  "# Bestellen",
  "",
  "## Beispiele",
  "",
  "- Anna bestellt zwei Kaffee und sieht die Bestellung in der Liste.",
  "- Ben storniert seine Bestellung und sie verschwindet.",
  "- Clara bestellt ohne Anmeldung und wird zur Anmeldung geschickt.",
  "",
  "## Bewusst nicht",
  "",
  "- Bezahlen.",
  "",
].join("\n");

const JA = { ok: true, summary: "fertig", report: "LAUFZEITVERHALTEN: ja" };
const NEIN = { ok: true, summary: "fertig", report: "LAUFZEITVERHALTEN: nein" };
const proofReport = (verdicts: Record<string, string>) => ({
  ok: true,
  summary: "nachgewiesen",
  report: [
    "Ich habe die Beispiele durchgespielt.",
    ...Object.entries(verdicts).map(([id, v]) => `DEV-NACHWEIS: ${id}: ${v}`),
  ].join("\n"),
});

/** Die Seite "bestellen" mit dev-URL und Handbuchseite. */
function bestellenMitDev(over: Record<string, string> = {}) {
  return fakeRepo("ischenka", {
    [`${R}/ready/req-201-a.md`]: req("req-201", "bestellen"),
    [`${R}/ready/req-202-b.md`]: req("req-202", "bestellen"),
    [`${R}/ready/req-203-c.md`]: req("req-203", "bestellen"),
    ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
    "delivery/devops.md": DEVOPS,
    "guide/bestellen/page.md": PAGE,
    ...over,
  });
}

/** Die Abhängigkeiten zu dev, die mitschreiben, wie oft dev gefragt und nachgewiesen wurde. */
function devDeps(opts: { probe?: () => { ok: true } | { ok: false; reason: string }; deployed?: string } = {}) {
  const probes: (string | null)[] = [];
  const awaited: (string | null)[] = [];
  return {
    probes,
    awaited,
    deps: {
      probeDev: vi.fn(async (url: string | null) => {
        probes.push(url);
        return opts.probe ? opts.probe() : ({ ok: true } as const);
      }),
      awaitDevCommit: vi.fn(async (_u: string, commit: string | null) => {
        awaited.push(commit);
        return { state: "läuft" as const, running: opts.deployed ?? commit ?? "" };
      }),
      devProofKey: () => null,
      devNeedsLogin: vi.fn(async (_u: string) => false),
    } satisfies Partial<ExecuteDeps>,
  };
}

/** Drei Läufe — einer je Requirement — mit den gegebenen Claude-Antworten. */
async function buildPage(r: ReturnType<typeof fakeRepo>, claude: ReturnType<typeof vi.fn>, extra: Partial<ExecuteDeps>) {
  const out = [];
  for (let i = 0; i < 3; i++) out.push(await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude, ...extra })));
  return out;
}

const prompts = (claude: ReturnType<typeof vi.fn>) => claude.mock.calls.map((c) => String(c[1]));
const proofPrompts = (claude: ReturnType<typeof vi.fn>) => prompts(claude).filter((p) => p.includes("DEV-NACHWEIS"));

describe("req-075: ein Nachweis in dev je Handbuchseite", () => {
  it("AC1: req-201 mit guide: und LAUFZEITVERHALTEN: ja löst KEINEN eigenen Deploy aus und wartet in in-progress/", async () => {
    const r = bestellenMitDev();
    const dev = devDeps();
    const d = await executeStep(r.repo, requirement, [], r.deps({ runClaude: vi.fn(async () => JA), ...dev.deps }));
    expect(d.kind).toBe("success");
    expect(r.deploys()).toBe(0);
    expect(r.pushes.every((p) => p.skipCi)).toBe(true);
    expect(dev.probes).toHaveLength(0);
    expect(r.fs.has(`${R}/in-progress/req-201-a.md`)).toBe(true);
    expect(r.fs.has(`${R}/done/req-201-a.md`)).toBe(false);
    expect(parsePending(r.fs.get(PAGE_PENDING_FILE) ?? null)).toEqual({ bestellen: ["req-201-a.md"] });
    expect(d.kind === "success" && d.message).toContain("Nachweis in dev folgt mit der Seite bestellen");
  });

  it("AC1: der nächste Lauf legt das wartende Requirement nicht zurück nach ready/ und zählt es nicht als offen", async () => {
    const r = bestellenMitDev();
    const claude = vi.fn(async () => JA);
    await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude, ...devDeps().deps }));
    const d = await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude, ...devDeps().deps }));
    expect(r.fs.has(`${R}/in-progress/req-201-a.md`)).toBe(true);
    expect(r.fs.has(`${R}/ready/req-201-a.md`)).toBe(false);
    const msg = d.kind === "success" ? d.message : "";
    expect(msg).toContain("es wartet noch req-203");
    expect(r.deploys()).toBe(0);
  });

  it("AC1: auch wenn der Arbeitslauf die .md selbst nach done/ legt, wartet sie in in-progress/", async () => {
    const r = bestellenMitDev();
    const claude = vi.fn(async () => {
      const c = r.fs.get(`${R}/in-progress/req-201-a.md`)!;
      r.fs.delete(`${R}/in-progress/req-201-a.md`);
      r.fs.set(`${R}/done/req-201-a.md`, c);
      return JA;
    });
    await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude, ...devDeps().deps }));
    expect(r.fs.has(`${R}/in-progress/req-201-a.md`)).toBe(true);
    expect(r.fs.has(`${R}/done/req-201-a.md`)).toBe(false);
  });

  it("AC2: Deploy durch, dev liefert den Stand aus — EIN Nachweis-Lauf weist alle drei nach, gegen den Stand des Sammel-Deploys", async () => {
    const r = bestellenMitDev();
    const dev = devDeps();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(proofReport({ "req-201": "gelungen — a", "req-202": "gelungen — b", "req-203": "gelungen — c" }));
    const [, , last] = await buildPage(r, claude, dev.deps);
    expect(last.kind).toBe("success");
    expect(r.deploys()).toBe(1);
    expect(proofPrompts(claude)).toHaveLength(1);
    const p = proofPrompts(claude)[0];
    for (const id of ["req-201", "req-202", "req-203"]) expect(p).toContain(id);
    expect(p).toContain("https://dev.x.de");
    expect(dev.probes).toHaveLength(1);
    expect(dev.awaited).toEqual(["abc1234"]);
    for (const f of ["req-201-a.md", "req-202-b.md", "req-203-c.md"]) {
      expect(r.fs.has(`${R}/done/${f}`)).toBe(true);
      expect(r.fs.has(`${R}/in-progress/${f}`)).toBe(false);
    }
    // Die Ablage nach done/ geht ohne zweiten Deploy hinaus.
    expect(r.pushes.at(-1)?.message).toContain("Nachweis in dev");
    expect(r.pushes.at(-1)?.skipCi).toBe(true);
  });

  it("AC3: der Verlauf nennt je Requirement einzeln, was festgestellt wurde — ohne Zugangsdaten", async () => {
    const r = bestellenMitDev();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(
        proofReport({
          "req-201": "gelungen — Liste zeigt Annas Bestellung",
          "req-202": "gelungen — Storno entfernt sie, password=geheim123",
          "req-203": "gelungen — Anmeldung erscheint",
        }),
      );
    const [, , last] = await buildPage(r, claude, devDeps().deps);
    const msg = last.kind === "success" ? last.message : "";
    expect(msg).toContain("req-201: Nachweis in dev: Liste zeigt Annas Bestellung");
    expect(msg).toContain("req-202: Nachweis in dev: Storno entfernt sie");
    expect(msg).toContain("req-203: Nachweis in dev: Anmeldung erscheint");
    expect(msg).not.toContain("geheim123");
  });

  it("AC4: der Nachweis-Lauf spielt die drei Beispiele der Handbuchseite durch", async () => {
    const r = bestellenMitDev();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(proofReport({ "req-201": "gelungen", "req-202": "gelungen", "req-203": "gelungen" }));
    await buildPage(r, claude, devDeps().deps);
    const p = proofPrompts(claude)[0];
    expect(p).toContain("guide/bestellen/page.md");
    expect(p).toContain("1. Anna bestellt zwei Kaffee und sieht die Bestellung in der Liste.");
    expect(p).toContain("2. Ben storniert seine Bestellung und sie verschwindet.");
    expect(p).toContain("3. Clara bestellt ohne Anmeldung und wird zur Anmeldung geschickt.");
    expect(p).not.toContain("Bezahlen");
  });

  it("AC5: misslingt der Nachweis für req-202, liegt NUR req-202 in failed/ — req-201 und req-203 in done/", async () => {
    const r = bestellenMitDev();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(
        proofReport({ "req-201": "gelungen — ok", "req-202": "misslungen — Storno bleibt stehen", "req-203": "gelungen — ok" }),
      );
    const [, , last] = await buildPage(r, claude, devDeps().deps);
    expect(r.fs.has(`${R}/failed/req-202-b.md`)).toBe(true);
    expect(r.fs.has(`${R}/done/req-201-a.md`)).toBe(true);
    expect(r.fs.has(`${R}/done/req-203-c.md`)).toBe(true);
    expect(r.fs.has(`${R}/in-progress/req-202-b.md`)).toBe(false);
    expect(last.kind).toBe("error");
    expect("message" in last && last.message).toContain("req-202: Nachweis in dev misslungen: Storno bleibt stehen");
  });

  it("AC5: meldet der Lauf für ein Requirement nichts, gilt es als nicht nachgewiesen — nur dieses", async () => {
    const r = bestellenMitDev();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(proofReport({ "req-201": "gelungen", "req-203": "gelungen" }));
    await buildPage(r, claude, devDeps().deps);
    expect(r.fs.has(`${R}/failed/req-202-b.md`)).toBe(true);
    expect(r.fs.has(`${R}/done/req-201-a.md`)).toBe(true);
    expect(r.fs.has(`${R}/done/req-203-c.md`)).toBe(true);
  });

  it("AC6: nur req-202 hat LAUFZEITVERHALTEN: ja — der Nachweis-Lauf prüft NUR req-202", async () => {
    const r = bestellenMitDev();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(NEIN)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(NEIN)
      .mockResolvedValueOnce(proofReport({ "req-202": "gelungen — ok" }));
    const [first, , last] = await buildPage(r, claude, devDeps().deps);
    expect(first.kind).toBe("success");
    expect(r.fs.has(`${R}/done/req-201-a.md`)).toBe(true);
    const p = proofPrompts(claude);
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("req-202");
    expect(p[0]).not.toContain("req-201");
    expect(p[0]).not.toContain("req-203");
    expect(last.kind).toBe("success");
    for (const f of ["req-201-a.md", "req-202-b.md", "req-203-c.md"]) expect(r.fs.has(`${R}/done/${f}`)).toBe(true);
  });

  it("AC6: braucht kein Requirement der Seite einen Nachweis, gibt es keinen Nachweis-Lauf", async () => {
    const r = bestellenMitDev();
    const dev = devDeps();
    const claude = vi.fn(async () => NEIN);
    const [, , last] = await buildPage(r, claude, dev.deps);
    expect(last.kind).toBe("success");
    expect(proofPrompts(claude)).toHaveLength(0);
    expect(dev.probes).toHaveLength(0);
  });

  it("AC7: dev antwortet nicht — alle Requirements der Seite mit LAUFZEITVERHALTEN: ja in failed/, der Verlauf nennt dev", async () => {
    const r = bestellenMitDev();
    const dev = devDeps({ probe: () => ({ ok: false, reason: "https://dev.x.de antwortet nicht (fetch failed) — 10 Versuch(e)" }) });
    const claude = vi.fn().mockResolvedValueOnce(JA).mockResolvedValueOnce(NEIN).mockResolvedValueOnce(JA);
    const [, , last] = await buildPage(r, claude, dev.deps);
    expect(r.fs.has(`${R}/failed/req-201-a.md`)).toBe(true);
    expect(r.fs.has(`${R}/failed/req-203-c.md`)).toBe(true);
    expect(r.fs.has(`${R}/done/req-202-b.md`)).toBe(true);
    expect(proofPrompts(claude)).toHaveLength(0);
    expect(last.kind).toBe("error");
    const msg = "message" in last ? last.message : "";
    expect(msg).toContain("dev-Umgebung nicht erreichbar");
    expect(msg).toContain("https://dev.x.de antwortet nicht");
  });

  it("AC7: dev liefert den Stand der Seite nicht aus — dasselbe", async () => {
    const r = bestellenMitDev();
    const dev = devDeps();
    const claude = vi.fn(async () => JA);
    const deps = {
      ...dev.deps,
      awaitDevCommit: vi.fn(async () => ({ state: "alt" as const, running: "fff0000fff0000" })),
    };
    const [, , last] = await buildPage(r, claude, deps);
    for (const f of ["req-201-a.md", "req-202-b.md", "req-203-c.md"]) expect(r.fs.has(`${R}/failed/${f}`)).toBe(true);
    expect("message" in last && last.message).toContain("dev liefert den neuen Stand nicht aus");
  });

  it("AC8: scheitert der Nachweis NUR am fehlenden Zugang, liegt KEIN Requirement der Seite in failed/", async () => {
    const r = bestellenMitDev();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(
        proofReport({ "req-201": "ohne Zugang — Liste hinter Anmeldung", "req-202": "ohne Zugang — dito", "req-203": "gelungen — ok" }),
      );
    const [, , last] = await buildPage(r, claude, devDeps().deps);
    expect(last.kind).toBe("success");
    expect([...r.fs.keys()].filter((k) => k.startsWith(`${R}/failed/`))).toEqual([]);
    for (const f of ["req-201-a.md", "req-202-b.md", "req-203-c.md"]) expect(r.fs.has(`${R}/done/${f}`)).toBe(true);
    expect("message" in last && last.message).toContain("req-201: Nachweis in dev ohne Zugang zu Teilen");
  });

  it("AC9: ein Requirement OHNE guide: mit LAUFZEITVERHALTEN: ja wird einzeln nachgewiesen wie heute", async () => {
    const r = fakeRepo("ischenka", {
      [`${R}/ready/req-210-x.md`]: req("req-210", null),
      [`${R}/ready/req-211-y.md`]: req("req-211", null),
      ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
      "delivery/devops.md": DEVOPS,
    });
    const dev = devDeps();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce({ ok: true, summary: "nachgewiesen", report: "DEV-NACHWEIS: gelungen\nseite da" });
    const d = await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude, ...dev.deps }));
    expect(d.kind).toBe("success");
    // Sein eigener Deploy, sofort — kein Warten auf eine Seite.
    expect(r.pushes.every((p) => !p.skipCi)).toBe(true);
    expect(r.dispatches).toHaveLength(0);
    expect(dev.probes).toEqual(["https://dev.x.de"]);
    // Der bisherige Nachweis-Lauf für genau dieses Requirement.
    const p = prompts(claude);
    expect(p).toHaveLength(2);
    expect(p[1]).toContain(`${R}/in-progress/req-210-x.md`);
    expect(p[1]).not.toContain("Handbuchseite");
    expect(r.fs.has(`${R}/done/req-210-x.md`)).toBe(true);
    expect(r.fs.get(PAGE_PENDING_FILE)).toBeUndefined();
    expect(d.kind === "success" && d.message).toContain("Nachweis in dev: seite da");
  });

  it("Constraint: bricht ein Lauf vor dem Deploy ab, liefert der nächste die Seite aus und weist die wartenden nach", async () => {
    const r = fakeRepo("ischenka", {
      [`${R}/done/req-201-a.md`]: req("req-201", "bestellen", true),
      [`${R}/in-progress/req-202-b.md`]: req("req-202", "bestellen", true),
      [PAGE_PENDING_FILE]: JSON.stringify({ bestellen: ["req-201-a.md", "req-202-b.md"] }),
      ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
      "delivery/devops.md": DEVOPS,
      "guide/bestellen/page.md": PAGE,
    });
    const claude = vi.fn(async () => proofReport({ "req-202": "gelungen — ok" }));
    const d = await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude, ...devDeps().deps }));
    expect(d.kind).toBe("success");
    expect(r.deploys()).toBe(1);
    expect(proofPrompts(claude)).toHaveLength(1);
    expect(r.fs.has(`${R}/done/req-202-b.md`)).toBe(true);
  });

  it("Constraint: ist die volle Suite am Ende rot, geht auch das wartende Requirement zurück nach ready/ — kein Nachweis", async () => {
    const r = bestellenMitDev();
    const claude = vi.fn(async () => JA);
    let calls = 0;
    const red = (): TestGateResult =>
      ++calls >= 3
        ? { status: "red", command: "npm test", reason: "1 failed", failures: 1 }
        : { status: "green", command: "npx vitest related --run", reason: "", scope: "related" };
    for (let i = 0; i < 3; i++) await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude, ...devDeps().deps, gate: red }));
    expect(proofPrompts(claude)).toHaveLength(0);
    for (const f of ["req-201-a.md", "req-202-b.md", "req-203-c.md"]) expect(r.fs.has(`${R}/ready/${f}`)).toBe(true);
  });
});

// bug-056: `[skip ci]` im obersten Commit gilt für den ganzen Push. Trägt der
// Push Code, lässt commitAndPush es weg (skippedCi: false) — dann ist der Push
// selbst der dev-Deploy, und der Verlauf darf nicht "kein Deploy" sagen.
describe("bug-056: ein Push mit Code löst den dev-Deploy aus", () => {
  const withCode = (r: ReturnType<typeof bestellen>) => {
    const pushes: { message: string; skipCi: boolean }[] = [];
    const commitAndPush = vi.fn(
      async (_d: string, message: string, _t: string, opts?: { skipCi?: boolean }) => {
        // Der erste Push eines Requirements trägt seinen Code; der Aufräum-Push danach nicht.
        const code = !message.includes("ausgeliefert");
        pushes.push({ message, skipCi: Boolean(opts?.skipCi) && !code });
        return {
          pushed: true,
          detail: "auf dev gepusht",
          ...(opts?.skipCi ? { skippedCi: !code } : {}),
        };
      },
    );
    return { pushes, deps: () => r.deps({ commitAndPush }) };
  };

  it("Seite unvollständig: der Verlauf nennt den Deploy über den Push statt 'kein Deploy'", async () => {
    const r = bestellen();
    const w = withCode(r);
    const d = await executeStep(r.repo, requirement, [], w.deps());
    expect(d.kind).toBe("success");
    const msg = d.kind === "success" ? d.message : "";
    expect(msg).toContain("Seite bestellen unvollständig");
    expect(msg).toContain("Deploy über den Push");
    expect(msg).not.toContain("kein Deploy");
    expect(w.pushes[0].skipCi).toBe(false);
  });

  it("Seite vollständig: der Push hat deployt — kein zweiter Deploy per workflow_dispatch, die Liste wird geleert", async () => {
    const r = bestellen();
    const w = withCode(r);
    for (let i = 0; i < 3; i++) await executeStep(r.repo, requirement, [], w.deps());
    expect(r.dispatches).toHaveLength(0);
    expect(parsePending(r.fs.get(PAGE_PENDING_FILE) ?? null)).toEqual({});
    const last = w.pushes[w.pushes.length - 1];
    expect(last.message).toContain("ausgeliefert");
    expect(last.skipCi).toBe(true);
  });
});

describe("bug-057: gebaut ist eine Seite erst, wenn ihre Requirements abgearbeitet sind", () => {
  const handed = (r: ReturnType<typeof bestellen>, entry: Record<string, string>) =>
    r.fs.set(GUIDE_BUILT_FILE, JSON.stringify({ bestellen: entry }));

  it("zwei von drei Requirements fertig — der Eintrag bleibt übergeben, `built` fehlt", async () => {
    const r = bestellen();
    handed(r, { handed: "neu1234" });
    await executeStep(r.repo, requirement, [], r.deps());
    await executeStep(r.repo, requirement, [], r.deps());
    expect(parseBuiltNote(r.fs.get(GUIDE_BUILT_FILE) ?? null).bestellen).toEqual({ handed: "neu1234" });
  });

  it("zwei von drei fertig — ein alter gebauter Stand bleibt stehen", async () => {
    const r = bestellen();
    handed(r, { built: "alt1234", handed: "neu1234" });
    await executeStep(r.repo, requirement, [], r.deps());
    await executeStep(r.repo, requirement, [], r.deps());
    expect(parseBuiltNote(r.fs.get(GUIDE_BUILT_FILE) ?? null).bestellen).toEqual({
      built: "alt1234",
      handed: "neu1234",
    });
  });

  it("das letzte Requirement vollendet die Seite — der übergebene Stand wird gebaut und mit hinausgeschickt", async () => {
    const r = bestellen();
    handed(r, { built: "alt1234", handed: "neu1234" });
    for (let i = 0; i < 3; i++) await executeStep(r.repo, requirement, [], r.deps());
    expect(r.deploys()).toBe(1);
    const raw = JSON.parse(r.fs.get(GUIDE_BUILT_FILE) ?? "{}") as Record<string, unknown>;
    // Das Format, das der Handbuch-Generator liest.
    expect(raw).toEqual({ bestellen: { built: "neu1234" } });
    // Der letzte Push trägt die Notiz schon — sie bleibt nicht lokal liegen.
    const last = r.pushes[r.pushes.length - 1];
    expect(parseBuiltNote(last.built).bestellen).toEqual({ built: "neu1234" });
  });

  it("volle Suite rot am Ende — die Seite gilt NICHT als gebaut", async () => {
    const r = bestellen();
    handed(r, { handed: "neu1234" });
    await executeStep(r.repo, requirement, [], r.deps());
    await executeStep(r.repo, requirement, [], r.deps());
    await executeStep(
      r.repo,
      requirement,
      [],
      r.deps({
        gate: () => ({ status: "red", command: "npm test", reason: "npm test: FAIL", failures: 1 }),
        runClaude: vi
          .fn()
          .mockResolvedValueOnce({ ok: true, summary: "fertig", report: "LAUFZEITVERHALTEN: nein" })
          .mockResolvedValue({ ok: false, summary: "Reparatur ging nicht", report: "" }),
      }),
    );
    expect(parseBuiltNote(r.fs.get(GUIDE_BUILT_FILE) ?? null).bestellen).toEqual({ handed: "neu1234" });
  });
});

// req-080: Der Nachweis prüft seine Voraussetzungen, bevor er beginnt — auch
// der je Handbuchseite.
describe("req-080: Voraussetzungen des Seiten-Nachweises", () => {
  /** Vier Requirements der Seite "bestellen", req-201 bis req-204. */
  function vierAufDerSeite(over: Record<string, string> = {}) {
    return bestellenMitDev({ [`${R}/ready/req-204-d.md`]: req("req-204", "bestellen"), ...over });
  }
  const VIER = ["req-201-a.md", "req-202-b.md", "req-203-c.md", "req-204-d.md"];
  async function buildAll(r: ReturnType<typeof fakeRepo>, claude: ReturnType<typeof vi.fn>, extra: Partial<ExecuteDeps>) {
    const out = [];
    for (let i = 0; i < 4; i++) out.push(await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude, ...extra })));
    return out;
  }

  it("AC12/AC1-3: vier wartende Requirements, keine dev-URL — alle vier in done/, kein Nachweis-Lauf, der Verlauf nennt den Grund", async () => {
    const r = vierAufDerSeite({ "delivery/devops.md": "# DevOps\n\nnoch nichts eingerichtet\n" });
    const dev = devDeps();
    const claude = vi.fn(async () => JA);
    const out = await buildAll(r, claude, dev.deps);
    const last = out.at(-1)!;
    if (last.kind !== "success") throw new Error(`expected success: ${JSON.stringify(last)}`);
    for (const f of VIER) expect(r.fs.has(`${R}/done/${f}`)).toBe(true);
    expect([...r.fs.keys()].filter((k) => k.startsWith(`${R}/failed/`))).toEqual([]);
    expect(proofPrompts(claude)).toHaveLength(0);
    expect(claude).toHaveBeenCalledTimes(4);
    expect(dev.awaited).toHaveLength(0);
    expect(last.message).toContain(NO_DEV_URL_REASON);
    expect(last.message).toContain(DEV_PROOF_SKIPPED_LABEL);
    expect(parsePending(r.fs.get(PAGE_PENDING_FILE) ?? null)).toEqual({});
  });

  it("AC4/AC10: Anmeldung ohne hinterlegten Zugang — beide fehlenden Voraussetzungen einzeln, alle in done/", async () => {
    const r = bestellenMitDev();
    const dev = devDeps();
    const claude = vi.fn(async () => JA);
    const [, , last] = await buildPage(r, claude, { ...dev.deps, devNeedsLogin: vi.fn(async () => true) });
    if (last.kind !== "success") throw new Error(`expected success: ${JSON.stringify(last)}`);
    expect(last.message).toContain(`${MISSING_PREREQUISITE_LABEL}: ${NO_PROOF_KEY_REASON}`);
    expect(last.message).toContain(`${MISSING_PREREQUISITE_LABEL}: ${NO_ACCESS_SECTION_REASON}`);
    for (const f of ["req-201-a.md", "req-202-b.md", "req-203-c.md"]) expect(r.fs.has(`${R}/done/${f}`)).toBe(true);
    expect(proofPrompts(claude)).toHaveLength(0);
  });

  it("AC5: dev ohne Anmeldung — der Seiten-Nachweis läuft normal, auch ohne Nachweis-Zugang", async () => {
    const r = bestellenMitDev();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(proofReport({ "req-201": "gelungen — a", "req-202": "gelungen — b", "req-203": "gelungen — c" }));
    const [, , last] = await buildPage(r, claude, devDeps().deps);
    expect(last.kind).toBe("success");
    expect(proofPrompts(claude)).toHaveLength(1);
    expect("message" in last && last.message).not.toContain(DEV_PROOF_SKIPPED_LABEL);
  });

  it("AC6/7: dev meldet seinen Stand nicht — der Nachweis läuft ohne Warten, der Verlauf vermerkt es", async () => {
    const r = bestellenMitDev();
    const claude = vi
      .fn()
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(JA)
      .mockResolvedValueOnce(proofReport({ "req-201": "gelungen — a", "req-202": "gelungen — b", "req-203": "gelungen — c" }));
    const dev = devDeps();
    const [, , last] = await buildPage(r, claude, {
      ...dev.deps,
      awaitDevCommit: vi.fn(async () => ({ state: "unbekannt" as const })),
    });
    if (last.kind !== "success") throw new Error(`expected success: ${JSON.stringify(last)}`);
    expect(last.message).toContain(DEV_STATE_UNCONFIRMED_MESSAGE);
    const p = proofPrompts(claude)[0];
    expect(p).toContain("Warte NICHT auf");
    expect(p).not.toMatch(/warte notfalls/i);
  });

  it("AC9: dev liefert nachweislich einen älteren Stand — Urteil misslungen, alle in failed/", async () => {
    const r = bestellenMitDev();
    const claude = vi.fn(async () => JA);
    const [, , last] = await buildPage(r, claude, {
      ...devDeps().deps,
      awaitDevCommit: vi.fn(async () => ({ state: "alt" as const, running: "fff0000fff0000" })),
    });
    expect("message" in last && last.message).toContain("Nachweis in dev misslungen");
    for (const f of ["req-201-a.md", "req-202-b.md", "req-203-c.md"]) expect(r.fs.has(`${R}/failed/${f}`)).toBe(true);
  });

  it("AC11: ein Requirement ohne Handbuchseite bekommt bei fehlender Voraussetzung dasselbe Urteil", async () => {
    const r = fakeRepo("ischenka", {
      [`${R}/ready/req-210-x.md`]: req("req-210", null),
      ".github/workflows/deploy.yml": DEPLOY_WITH_DISPATCH,
      "delivery/devops.md": "# DevOps\n",
    });
    const claude = vi.fn(async () => JA);
    const d = await executeStep(r.repo, requirement, [], r.deps({ runClaude: claude, ...devDeps().deps }));
    if (d.kind !== "success") throw new Error(`expected success: ${JSON.stringify(d)}`);
    expect(d.message).toContain(DEV_PROOF_SKIPPED_LABEL);
    expect(d.message).toContain(NO_DEV_URL_REASON);
    expect(r.fs.has(`${R}/done/req-210-x.md`)).toBe(true);
    expect(proofPrompts(claude)).toHaveLength(0);
  });
});
