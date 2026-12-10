import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ALREADY_BUILT_DIR,
  BR_DOC_FIELD,
  BR_FOLDERS,
  BR_KEY_FIELD,
  BUSINESS_REQUIREMENTS_DIR,
  businessRequirementDocs,
  parseBusinessRequirementFile,
  parseBusinessRequirements,
} from "./business-requirements";
import { OVERVIEW_DIR, planSplit } from "./business-requirements-split";
import { runBusinessRequirementsCli } from "./business-requirements-cli";

// req-070 AC8–AC10: ein Sammeldokument wie Ischenkas (205 Anforderungen)
// einmalig aufteilen — verarbeitete nach done/, offene nach ready/, nichts
// verloren, nichts doppelt, der Text wörtlich.

const CHAPTERS = ["ALL", "GAS", "EVT", "DRK", "CHAT"];

/** Ein Dokument im Worker-Format: 205 Anforderungen in fünf Kapiteln, mit Beiwerk. */
function ischenka(): { md: string; keys: string[] } {
  const keys: string[] = [];
  const parts = [
    "# Ischenka – Business Requirements",
    "",
    "Die Hausbar-App für Events mit Freunden. Stand: Vision und Code vom Dezember.",
    "",
  ];
  let n = 0;
  CHAPTERS.forEach((prefix, c) => {
    parts.push(`# ${c + 1}. Kapitel ${prefix}`, "", `Einleitung zu ${prefix}.`, "");
    for (let i = 1; i <= 41; i++) {
      n += 1;
      const key = `${prefix}-${String(i).padStart(2, "0")}`;
      keys.push(key);
      parts.push(`## ${key} Anforderung ${n} mit Ümläut`, "", `Die App kann ${n}. Gäste sehen das **sofort**.`, "");
      if (i === 3) parts.push("### Hinweis", "", "Gilt auch offline.", "", "```", "## KEIN-01 im Codeblock", "```", "");
      parts.push(`Status: fix`, "");
    }
  });
  parts.push("# 19. Entscheidungsprotokoll", "", "| Datum | Entscheidung |", "|---|---|", "| 2026-12-01 | alles fix |", "");
  return { md: parts.join("\n"), keys };
}

const draft = (n: number, key: string) =>
  `---\nid: req-${n}\n${BR_DOC_FIELD}: "ischenka.md"\n${BR_KEY_FIELD}: "${key}"\n---\n\n# Acceptance Criteria\n\n- [ ] x\n`;

describe("Aufteilen planen (req-070)", () => {
  it("AC10: jede Datei enthält den Abschnitt wörtlich — so, wie der Worker ihn bisher las", () => {
    const { md, keys } = ischenka();
    const plan = planSplit("ischenka.md", md, new Set());
    expect(plan.problems).toEqual([]);
    expect(plan.total).toBe(205);
    const sections = parseBusinessRequirements("ischenka.md", md);
    plan.files.forEach((f, i) => {
      const br = parseBusinessRequirementFile(f.name, f.content);
      expect(br.key).toBe(keys[i]);
      expect(br.text).toBe(sections[i].text);
      expect(f.content).toContain(sections[i].text);
    });
    // die Unterüberschrift und der Codeblock gehören zu ihrer Anforderung
    expect(plan.files[2].content).toContain("### Hinweis\n\nGilt auch offline.");
    expect(plan.files[2].content).toContain("## KEIN-01 im Codeblock");
  });

  it("das Beiwerk geht unverändert in den Überblick, nicht in eine Anforderung", () => {
    const { md } = ischenka();
    const plan = planSplit("ischenka.md", md, new Set());
    expect(plan.overview).toContain("Die Hausbar-App für Events mit Freunden.");
    expect(plan.overview).toContain("# 3. Kapitel EVT\n\nEinleitung zu EVT.");
    expect(plan.overview).toContain("| 2026-12-01 | alles fix |");
    expect(plan.overview).not.toContain("Die App kann");
  });

  it("doppelte Kennungen verhindern das Aufteilen, statt eine still zu verlieren", () => {
    const md = "## A-1 Eins\n\nText\n\n## A-1 Nochmal\n\nanders\n";
    const plan = planSplit("x.md", md, new Set());
    expect(plan.problems.join()).toContain("Kennung A-1 steht 2×");
  });
});

describe("npm run br -- aufteilen (req-070 AC8, AC9)", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "br-split-"));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  async function put(rel: string, content: string) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), content);
  }
  const list = async (rel: string) =>
    (await fs.readdir(path.join(dir, rel)).catch(() => [] as string[])).filter((n) => n.endsWith(".md")).sort();

  it("verarbeitete nach done/, offene nach ready/, Summe = Anforderungen, Dokument entfernt", async () => {
    const { md, keys } = ischenka();
    await put(`${BUSINESS_REQUIREMENTS_DIR}/README.md`, "# Anleitung");
    await put(`${BUSINESS_REQUIREMENTS_DIR}/ischenka.md`, md);
    // 59 Entwürfe in verschiedenen Ordnern, einer davon doppelt zu demselben BR
    const processed = keys.slice(0, 59);
    const folders = ["draft", "ready", "done"];
    for (const [i, key] of processed.entries()) {
      await put(`delivery/requirements/${folders[i % 3]}/req-${200 + i}-x.md`, draft(200 + i, key));
    }
    await put("delivery/requirements/draft/req-300-x.md", draft(300, keys[0]));
    // ein fremder Entwurf aus einem anderen Dokument zählt nicht
    await put(
      "delivery/requirements/draft/req-301-x.md",
      `---\n${BR_DOC_FIELD}: "landhus.md"\n${BR_KEY_FIELD}: "${keys[100]}"\n---\n`,
    );
    // zwei Schon-gebaut-Notizen
    for (const key of [keys[150], keys[151]]) {
      await put(`${ALREADY_BUILT_DIR}/ischenka--${key}.md`, `---\n${BR_DOC_FIELD}: "ischenka.md"\n${BR_KEY_FIELD}: "${key}"\n---\n`);
    }

    // erst nur ansehen: nichts wird geschrieben
    const look: string[] = [];
    expect(await runBusinessRequirementsCli(["aufteilen", dir, "ischenka.md"], (l) => look.push(l))).toBe(0);
    expect(look).toContain("Anforderungen im Dokument: 205");
    expect(look).toContain(`nach ${BR_FOLDERS.done}/: 61`);
    expect(look).toContain(`nach ${BR_FOLDERS.ready}/: 144`);
    expect(look).toContain("Summe: 205 (stimmt)");
    expect(await list(BR_FOLDERS.ready)).toEqual([]);
    expect(await list(BUSINESS_REQUIREMENTS_DIR)).toContain("ischenka.md");

    const out: string[] = [];
    expect(await runBusinessRequirementsCli(["aufteilen", dir, "ischenka.md", "--schreiben"], (l) => out.push(l))).toBe(0);

    const done = await list(BR_FOLDERS.done);
    const ready = await list(BR_FOLDERS.ready);
    expect(done).toHaveLength(61);
    expect(ready).toHaveLength(144);
    expect(done.length + ready.length).toBe(205);
    const ids = async (folder: string, names: string[]) =>
      Promise.all(
        names.map(async (n) => parseBusinessRequirementFile(n, await fs.readFile(path.join(dir, folder, n), "utf8")).key),
      );
    const all = [...(await ids(BR_FOLDERS.done, done)), ...(await ids(BR_FOLDERS.ready, ready))];
    expect(new Set(all).size).toBe(205);
    expect([...all].sort()).toEqual([...keys].sort());
    expect(await ids(BR_FOLDERS.done, done)).toEqual(expect.arrayContaining([...processed, keys[150], keys[151]]));
    expect(await ids(BR_FOLDERS.ready, ready)).toContain(keys[100]);

    // Dateiname und Frontmatter tragen die Kennung
    expect(ready[0]).toMatch(/^[A-Z]+-\d+-/);

    // das Sammeldokument ist weg — für den Worker gibt es kein Dokument mehr
    const rest = await fs.readdir(path.join(dir, BUSINESS_REQUIREMENTS_DIR));
    expect(rest).not.toContain("ischenka.md");
    expect(businessRequirementDocs(rest)).toEqual([]);
    expect(await list(OVERVIEW_DIR)).toEqual(["ischenka.md"]);

    // und die Prüfung ist zufrieden
    const check: string[] = [];
    expect(await runBusinessRequirementsCli(["pruefen", dir], (l) => check.push(l))).toBe(0);
    expect(check.at(-1)).toBe("OK: 205 Dateien");
  });

  it("schreibt nichts, solange etwas nicht stimmt", async () => {
    await put(`${BUSINESS_REQUIREMENTS_DIR}/doppelt.md`, "## A-1 Eins\n\nText\n\n## A-1 Zwei\n\nText\n");
    const out: string[] = [];
    expect(await runBusinessRequirementsCli(["aufteilen", dir, "doppelt.md", "--schreiben"], (l) => out.push(l))).toBe(1);
    expect(out.some((l) => l.startsWith("FEHLER"))).toBe(true);
    expect(await list(BUSINESS_REQUIREMENTS_DIR)).toEqual(["doppelt.md"]);
    expect(await list(BR_FOLDERS.ready)).toEqual([]);
  });
});
