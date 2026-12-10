import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BR_FOLDERS,
  businessRequirementFileContent,
  businessRequirementFileName,
  parseBusinessRequirementFile,
} from "./business-requirements";
import { checkBusinessRequirementFiles, type BrFile } from "./business-requirements-files";
import { runBusinessRequirementsCli } from "./business-requirements-cli";

// req-070 AC7: der Skill capture-business-requirements legt je Business
// Requirement genau eine Datei in ready/ ab — Kennung im Dateinamen und im
// Frontmatter — und prüft sie gegen den Parser des Workers.

const root = path.resolve(__dirname, "..");
const skill = readFileSync(
  path.join(root, ".claude/skills/capture-business-requirements/SKILL.md"),
  "utf8",
);

describe("eine Business-Requirement-Datei (req-070)", () => {
  it("Kennung im Dateinamen und im Frontmatter, Text unverändert darunter", () => {
    const br = { key: "EVT-09", heading: "EVT-09 Drinks im laufenden Event hinzufügen", text: "## EVT-09 Drinks im laufenden Event hinzufügen\n\nWährend eines Events …" };
    const name = businessRequirementFileName(br.key, br.heading);
    expect(name).toBe("EVT-09-drinks-im-laufenden-event-hinzufugen.md");
    const content = businessRequirementFileContent(br);
    const back = parseBusinessRequirementFile(name, content);
    expect(back).toMatchObject({ key: "EVT-09", heading: br.heading, text: br.text, file: name });
  });

  it("ohne id im Frontmatter gilt die Kennung der Überschrift, zuletzt der Dateiname", () => {
    expect(parseBusinessRequirementFile("x.md", "## GAS-02 Etwas\n\nText").key).toBe("GAS-02");
    expect(parseBusinessRequirementFile("frei.md", "Nur Text").key).toBe("frei");
  });

  it("die Prüfung meldet fehlende Kennung, falschen Namen, leeren Text und Dubletten", () => {
    const ok = (folder: string, name: string, id: string): BrFile => ({
      folder,
      name,
      content: `---\nid: "${id}"\n---\n\n## ${id} X\n\nText\n`,
    });
    expect(checkBusinessRequirementFiles([ok(BR_FOLDERS.ready, "A-1-x.md", "A-1")])).toEqual([]);
    const problems = checkBusinessRequirementFiles([
      ok(BR_FOLDERS.ready, "A-1-x.md", "A-1"),
      ok(BR_FOLDERS.done, "A-1-y.md", "A-1"),
      ok(BR_FOLDERS.ready, "falsch.md", "A-2"),
      { folder: BR_FOLDERS.ready, name: "A-3.md", content: "kein Frontmatter" },
      { folder: BR_FOLDERS.ready, name: "A-4.md", content: '---\nid: "A-4"\n---\n' },
    ]);
    expect(problems).toHaveLength(4);
    expect(problems.join("\n")).toMatch(/A-1 gibt es schon/);
    expect(problems.join("\n")).toMatch(/falsch\.md: Dateiname beginnt nicht mit der Kennung A-2/);
    expect(problems.join("\n")).toMatch(/A-3\.md: keine Kennung/);
    expect(problems.join("\n")).toMatch(/A-4\.md: kein Text/);
  });
});

describe("Skill capture-business-requirements legt Einzeldateien ab (req-070 AC7)", () => {
  it("je Business Requirement genau eine Datei in ready/, kein Sammeldokument", () => {
    expect(skill).toContain("Phase 5 — Ablegen: eine Datei je Business Requirement");
    expect(skill).toContain("**Je entschiedenes Business Requirement genau eine Datei** in\n   `delivery/business-requirements/ready/`");
    expect(skill).toContain("Mehrere Business Requirements in eine Datei legen");
  });

  it("das Beispiel des Skills liest der Worker so, wie es gemeint ist", () => {
    const block = [...skill.matchAll(/```markdown\n([\s\S]*?)```/g)]
      .map((m) => m[1].replace(/^ {3}/gm, ""))
      .find((b) => b.startsWith("---\nid:"))!;
    const name = "GAS-01-gaesteliste-mit-nickname.md";
    expect(skill).toContain(name);
    const br = parseBusinessRequirementFile(name, block);
    expect(br.key).toBe("GAS-01");
    expect(checkBusinessRequirementFiles([{ folder: BR_FOLDERS.ready, name, content: block }])).toEqual([]);
  });

  it("req-070 AC8: der Skill teilt ein Sammeldokument mit dem Werkzeug auf — erst ansehen, dann schreiben", () => {
    expect(skill).toContain("### Ein Sammeldokument aufteilen (einmalig)");
    expect(skill).toContain("npm run br -- aufteilen <pfad-zur-arbeitskopie-der-app> <dokument.md>\n");
    expect(skill).toContain("--schreiben");
    expect(skill).toContain("**Du schreibst dabei\nkeinen Text selbst**");
  });

  it("der Skill prüft mit dem Werkzeug, das es wirklich gibt", () => {
    expect(skill).toContain("npm run br -- pruefen");
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    expect(pkg.scripts.br).toBe("tsx lib/business-requirements-cli.ts");
  });
});

describe("npm run br -- pruefen (req-070)", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "br-files-"));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  async function put(rel: string, content: string) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), content);
  }

  it("zählt je Postfach und sagt OK, wenn alles passt", async () => {
    const br = { key: "GAS-01", heading: "GAS-01 Gästeliste", text: "## GAS-01 Gästeliste\n\nText" };
    await put(`${BR_FOLDERS.ready}/${businessRequirementFileName(br.key, br.heading)}`, businessRequirementFileContent(br));
    await put(`${BR_FOLDERS.ready}/.gitkeep`, "");
    const out: string[] = [];
    expect(await runBusinessRequirementsCli(["pruefen", dir], (l) => out.push(l))).toBe(0);
    expect(out).toContain(`${BR_FOLDERS.ready}: 1`);
    expect(out.at(-1)).toBe("OK: 1 Dateien");
  });

  it("meldet Fehler und endet nicht mit 0", async () => {
    await put(`${BR_FOLDERS.ready}/ohne.md`, "Text");
    const out: string[] = [];
    expect(await runBusinessRequirementsCli(["pruefen", dir], (l) => out.push(l))).toBe(1);
    expect(out.some((l) => l.startsWith("FEHLER"))).toBe(true);
  });
});
