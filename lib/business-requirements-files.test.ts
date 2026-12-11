import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BR_FOLDERS,
  bautAufOf,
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
      content: `---\nid: "${id}"\nschicht: funktion\nbaut_auf: []\n---\n\n## ${id} X\n\nText\n`,
    });
    expect(checkBusinessRequirementFiles([ok(BR_FOLDERS.ready, "A-1-x.md", "A-1")])).toEqual([]);
    const problems = checkBusinessRequirementFiles([
      ok(BR_FOLDERS.ready, "A-1-x.md", "A-1"),
      ok(BR_FOLDERS.done, "A-1-y.md", "A-1"),
      ok(BR_FOLDERS.ready, "falsch.md", "A-2"),
      { folder: BR_FOLDERS.ready, name: "A-3.md", content: "kein Frontmatter" },
      { folder: BR_FOLDERS.ready, name: "A-4.md", content: '---\nid: "A-4"\nschicht: funktion\nbaut_auf: []\n---\n' },
    ]);
    // A-3 hat weder Kennung noch Schicht: req-071 meldet die fehlende Schicht und baut_auf dazu
    expect(problems.filter((p) => !p.startsWith(`${BR_FOLDERS.ready}/A-3.md`))).toHaveLength(3);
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
    await put(
      `${BR_FOLDERS.ready}/${businessRequirementFileName(br.key, br.heading)}`,
      businessRequirementFileContent(br, undefined, { schicht: "fundament", baut_auf: [] }),
    );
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

describe("Schicht und baut_auf beim Ablegen (req-071)", () => {
  const file = (name: string, front: string, folder: string = BR_FOLDERS.ready): BrFile => {
    const id = name.match(/^([A-Z]+-\d+)/)![1];
    return { folder, name, content: `---\nid: "${id}"\n${front}---\n\n## ${id} X\n\nText\n` };
  };

  it("AC5: der Skill legt Anmelden als fundament ab", () => {
    expect(skill).toContain("### Schicht und baut_auf (req-071)");
    expect(skill).toMatch(/\| `fundament` \| Anmeldung, Mandanten, Datenhaltung, Betriebsfähigkeit/);
    expect(skill).toContain("Alles rund ums **Anmelden**");
    expect(skill).toContain("ist **immer\n  `fundament`**");
    for (const l of ["`stammdaten`", "`grundobjekt`", "`funktion`"]) expect(skill).toContain(`| ${l} |`);
  });

  it("AC6: ist die Schicht nicht eindeutig, fragt der Skill vorher und schlägt eine mit Begründung vor", () => {
    expect(skill).toContain("**fragst du, bevor du ablegst**");
    expect(skill).toContain("schlägst eine Schicht mit Begründung vor");
    expect(skill).toMatch(/\*\*Empfehlung: `funktion`\*\* — /);
  });

  it("AC7: baut_auf trägt Kennungen, keine Umschreibung — und das Werkzeug liest sie", () => {
    expect(skill).toContain("**immer als Kennungen**, nie als Umschreibung");
    expect(bautAufOf('---\nbaut_auf: ["KAR-01", "EVT-03"]\n---\n')).toEqual(["KAR-01", "EVT-03"]);
    expect(bautAufOf("---\nbaut_auf: [KAR-01, 'EVT-03']\n---\n")).toEqual(["KAR-01", "EVT-03"]);
    expect(bautAufOf("---\nbaut_auf:\n  - KAR-01\n  - EVT-03\nx: 1\n---\n")).toEqual(["KAR-01", "EVT-03"]);
    const files = [
      file("KAR-01-karte.md", "schicht: grundobjekt\nbaut_auf: []\n"),
      file("EVT-03-event.md", "schicht: grundobjekt\nbaut_auf: []\n", BR_FOLDERS.done),
      file("KAR-07-export.md", 'schicht: funktion\nbaut_auf: ["KAR-01", "EVT-03"]\n'),
    ];
    expect(checkBusinessRequirementFiles(files)).toEqual([]);
    // eine Umschreibung ist keine Kennung
    const prose = [files[0], file("KAR-08-x.md", 'schicht: funktion\nbaut_auf: ["die Karte"]\n')];
    expect(checkBusinessRequirementFiles(prose).join()).toContain("baut_auf nennt die Karte — diese Kennung gibt es nicht");
  });

  it("AC8: baut auf nichts auf → baut_auf: [] steht da; fehlt das Feld, meldet die Prüfung es", () => {
    expect(skill).toContain("**`baut_auf: []`**. Das Feld fehlt nie");
    const content = businessRequirementFileContent(
      { key: "ALL-01", heading: "ALL-01 Anmelden", text: "## ALL-01 Anmelden\n\nText" },
      undefined,
      { schicht: "fundament", baut_auf: [] },
    );
    expect(content).toContain("schicht: fundament\nbaut_auf: []\n");
    expect(bautAufOf(content)).toEqual([]);
    const missing = checkBusinessRequirementFiles([file("ALL-02-x.md", "schicht: fundament\n")]);
    expect(missing).toEqual([`${BR_FOLDERS.ready}/ALL-02-x.md: kein baut_auf (baut auf nichts auf: baut_auf: [])`]);
    expect(bautAufOf('---\nid: "x"\n---\n')).toBeNull();
  });

  it("AC9: eine unbekannte Kennung in baut_auf meldet die Prüfung — abgelegt wird erst, wenn sie stimmt", async () => {
    expect(skill).toContain("**lege die Datei erst ab, wenn die Kennung stimmt oder er\n  sie entfernt**");
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "br-layer-"));
    try {
      const put = async (f: BrFile) => {
        await fs.mkdir(path.join(dir, f.folder), { recursive: true });
        await fs.writeFile(path.join(dir, f.folder, f.name), f.content);
      };
      await put(file("KAR-01-karte.md", "schicht: grundobjekt\nbaut_auf: []\n"));
      await put(file("KAR-07-export.md", 'schicht: funktion\nbaut_auf: ["KAR-09"]\n'));
      const out: string[] = [];
      expect(await runBusinessRequirementsCli(["pruefen", dir], (l) => out.push(l))).toBe(1);
      expect(out).toContain(
        `FEHLER ${BR_FOLDERS.ready}/KAR-07-export.md: baut_auf nennt KAR-09 — diese Kennung gibt es nicht`,
      );
      // korrigiert → OK
      await put(file("KAR-07-export.md", 'schicht: funktion\nbaut_auf: ["KAR-01"]\n'));
      const ok: string[] = [];
      expect(await runBusinessRequirementsCli(["pruefen", dir], (l) => ok.push(l))).toBe(0);
      expect(ok).toContain("Schicht funktion: 1");
      expect(ok).toContain("Schicht grundobjekt: 1");
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("die Prüfung meldet fehlende und unbekannte Schichten — done/ bleibt außen vor", () => {
    const problems = checkBusinessRequirementFiles([
      file("A-01-x.md", "baut_auf: []\n"),
      file("A-02-x.md", "schicht: irgendwas\nbaut_auf: []\n"),
      file("A-03-x.md", "", BR_FOLDERS.done),
    ]);
    expect(problems).toEqual([
      `${BR_FOLDERS.ready}/A-01-x.md: keine Schicht (schicht: fundament, stammdaten, grundobjekt, funktion)`,
      `${BR_FOLDERS.ready}/A-02-x.md: unbekannte Schicht "irgendwas" — erlaubt: fundament, stammdaten, grundobjekt, funktion`,
    ]);
  });
});
