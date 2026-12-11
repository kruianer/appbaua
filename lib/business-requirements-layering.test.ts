import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BR_FOLDERS,
  BR_LAYERS,
  bautAufOf,
  businessRequirementFileContent,
  businessRequirementFileName,
  frontmatterValue,
  parseBusinessRequirementFile,
  withLayering,
} from "./business-requirements";
import { readBusinessRequirementFiles } from "./business-requirements-files";
import { parseLayeringJson, planBackfill } from "./business-requirements-layering";
import { runBusinessRequirementsCli } from "./business-requirements-cli";

// req-071 AC11, AC12: Schicht und baut_auf in vorhandene Business Requirements
// nachtragen — so viele, wie Ischenka hat (262) —, ohne ihren Text anzufassen,
// und so, dass keine Schicht leer bleibt.

const root = path.resolve(__dirname, "..");
const skill = readFileSync(path.join(root, ".claude/skills/capture-business-requirements/SKILL.md"), "utf8");

/** Ein Kapitel → eine Schicht, wie es der Skill für Ischenka entscheiden könnte. */
const CHAPTERS: [string, string, number][] = [
  ["ALL", "fundament", 12],
  ["ZUT", "stammdaten", 30],
  ["DRK", "grundobjekt", 60],
  ["EVT", "grundobjekt", 60],
  ["KAR", "funktion", 50],
  ["CHAT", "funktion", 50],
];

/** 262 Business Requirements als Dateien — wie nach dem Aufteilen (ohne Schicht). */
function ischenkaFiles() {
  const files: { folder: string; name: string; content: string; key: string; schicht: string }[] = [];
  for (const [prefix, schicht, n] of CHAPTERS) {
    for (let i = 1; i <= n; i++) {
      const key = `${prefix}-${String(i).padStart(2, "0")}`;
      const heading = `${key} Anforderung ${i} mit Ümläut`;
      const text = `## ${heading}\n\nDie App kann ${i}. Gäste sehen das **sofort**.\n\n### Hinweis\n\nschicht: im Text bleibt Text\n\nStatus: fix`;
      // die ersten fünf jedes Kapitels sind schon verarbeitet
      const folder = i <= 5 ? BR_FOLDERS.done : BR_FOLDERS.ready;
      files.push({
        folder,
        name: businessRequirementFileName(key, heading),
        content: businessRequirementFileContent({ key, heading, text }, "ischenka.md"),
        key,
        schicht,
      });
    }
  }
  return files;
}

function layeringJson(files: ReturnType<typeof ischenkaFiles>, waitingOnly = true) {
  return Object.fromEntries(
    files
      .filter((f) => !waitingOnly || f.folder !== BR_FOLDERS.done)
      .map((f) => {
        const prefix = f.key.split("-")[0];
        const deps = prefix === "ALL" ? (f.key === "ALL-06" ? [] : ["ALL-06"]) : [`${prefix}-01`, "ALL-01"];
        return [f.key, { schicht: f.schicht, baut_auf: deps }];
      }),
  );
}

describe("withLayering (req-071)", () => {
  it("fügt schicht und baut_auf unter dem Titel ein und lässt alles andere Zeichen für Zeichen stehen", () => {
    const md = '---\nid: "A-01"\ntitel: "A-01 X"\nherkunft: "x.md"\n---\n\n## A-01 X\n\nschicht: im Text\n';
    const out = withLayering(md, { schicht: "fundament", baut_auf: [] });
    expect(out).toBe('---\nid: "A-01"\ntitel: "A-01 X"\nschicht: fundament\nbaut_auf: []\nherkunft: "x.md"\n---\n\n## A-01 X\n\nschicht: im Text\n');
    // ersetzt vorhandene Werte, auch eine YAML-Liste
    const again = withLayering('---\nid: A\nschicht: x\nbaut_auf:\n  - B\n  - C\n---\nText', {
      schicht: "funktion",
      baut_auf: ["D"],
    });
    expect(again).toBe('---\nid: A\nschicht: funktion\nbaut_auf: ["D"]\n---\nText');
    // Windows-Zeilenenden bleiben
    const crlf = withLayering('---\r\nid: A\r\n---\r\nText\r\n', { schicht: "stammdaten", baut_auf: [] });
    expect(crlf).toBe("---\r\nid: A\r\nschicht: stammdaten\r\nbaut_auf: []\r\n---\r\nText\r\n");
  });

  it("die Schichten-Datei: kaputtes JSON und fehlendes baut_auf fallen auf", () => {
    expect(parseLayeringJson("{").problems[0]).toMatch(/kein gültiges JSON/);
    expect(parseLayeringJson('{"A":{"schicht":"funktion"}}').problems).toEqual([
      "A: baut_auf fehlt oder ist keine Liste (baut auf nichts auf: [])",
    ]);
  });
});

describe("npm run br -- nachtragen (req-071 AC11, AC12)", () => {
  let dir: string;
  let layers: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "br-backfill-"));
    layers = `${dir}-schichten.json`;
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(layers, { force: true });
  });
  const cli = async (...args: string[]) => {
    const out: string[] = [];
    const code = await runBusinessRequirementsCli(args, (l) => out.push(l));
    return { code, out };
  };
  async function seed() {
    const files = ischenkaFiles();
    for (const f of files) {
      await fs.mkdir(path.join(dir, f.folder), { recursive: true });
      await fs.writeFile(path.join(dir, f.folder, f.name), f.content);
    }
    return files;
  }

  it("AC11: 262 Dateien — jede wartende erhält Schicht und baut_auf, ihr Text bleibt im Übrigen unverändert; done/ bleibt unberührt", async () => {
    const files = await seed();
    expect(files).toHaveLength(262);
    // vorher: die Prüfung meldet die fehlenden Schichten
    expect((await cli("pruefen", dir)).code).toBe(1);

    await fs.writeFile(layers, JSON.stringify(layeringJson(files)));
    const look = await cli("nachtragen", dir, "--schichten", layers);
    expect(look.code).toBe(0);
    expect(look.out).toContain("zu ändern: 232 Dateien (nur das Frontmatter)");
    expect(look.out.at(-1)).toBe("nur angesehen — zum Schreiben mit --schreiben aufrufen");
    // nur angesehen: nichts geschrieben
    const first = files.find((f) => f.folder === BR_FOLDERS.ready)!;
    expect(await fs.readFile(path.join(dir, first.folder, first.name), "utf8")).toBe(first.content);

    const write = await cli("nachtragen", dir, "--schichten", layers, "--schreiben");
    expect(write.code).toBe(0);
    expect(write.out.at(-1)).toBe("geschrieben: 232 Dateien");

    for (const f of files) {
      const now = await fs.readFile(path.join(dir, f.folder, f.name), "utf8");
      if (f.folder === BR_FOLDERS.done) {
        expect(now).toBe(f.content);
        continue;
      }
      expect(frontmatterValue(now, "schicht")).toBe(f.schicht);
      expect(bautAufOf(now)).not.toBeNull();
      // nur die beiden Zeilen sind dazugekommen — sonst nichts verändert
      expect(now.replace(/^schicht: .*\n/m, "").replace(/^baut_auf: .*\n/m, "")).toBe(f.content);
      expect(parseBusinessRequirementFile(f.name, now).text).toBe(parseBusinessRequirementFile(f.name, f.content).text);
    }
    const check = await cli("pruefen", dir);
    expect(check.code).toBe(0);
    expect(check.out.at(-1)).toBe("OK: 262 Dateien");
  });

  it("AC12: in jeder der vier Schichten mindestens ein Business Requirement — nicht alles in einer", async () => {
    const files = await seed();
    await fs.writeFile(layers, JSON.stringify(layeringJson(files)));
    await cli("nachtragen", dir, "--schichten", layers, "--schreiben");
    const check = await cli("pruefen", dir);
    for (const l of BR_LAYERS) {
      const line = check.out.find((o) => o.startsWith(`Schicht ${l}: `))!;
      expect(Number(line.split(": ")[1])).toBeGreaterThan(0);
    }
    expect(check.out).toContain("Schicht ohne: 0");

    // alles in eine Schicht → abgelehnt, nichts geschrieben
    const lazy = await seed();
    const all = layeringJson(lazy);
    for (const k of Object.keys(all)) all[k].schicht = "funktion";
    await fs.writeFile(layers, JSON.stringify(all));
    const refused = await cli("nachtragen", dir, "--schichten", layers, "--schreiben");
    expect(refused.code).toBe(1);
    expect(refused.out).toContain("Schicht funktion: 232");
    expect(refused.out.join("\n")).toContain("Schicht fundament bliebe leer");
    const f = lazy.find((x) => x.folder === BR_FOLDERS.ready)!;
    expect(await fs.readFile(path.join(dir, f.folder, f.name), "utf8")).toBe(f.content);
    // bestätigt der Betreiber es ausdrücklich, geht es
    expect((await cli("nachtragen", dir, "--schichten", layers, "--leere-schicht-ok", "--schreiben")).code).toBe(0);
  });

  it("fehlt eine wartende Datei in der Schichten-Datei oder nennt baut_auf eine unbekannte Kennung, wird nichts geschrieben", async () => {
    const files = await seed();
    const map = layeringJson(files);
    delete map["KAR-50"];
    map["CHAT-50"].baut_auf = ["KAR-99"];
    await fs.writeFile(layers, JSON.stringify(map));
    const r = await cli("nachtragen", dir, "--schichten", layers, "--schreiben");
    expect(r.code).toBe(1);
    expect(r.out).toContain("FEHLER KAR-50: keine Schicht in der Schichten-Datei — keine darf leer bleiben");
    expect(r.out).toContain("FEHLER CHAT-50: baut_auf nennt KAR-99 — diese Kennung gibt es nicht");
    const all = await readBusinessRequirementFiles(dir);
    expect(all.every((f) => frontmatterValue(f.content, "schicht") === null)).toBe(true);
  });

  it("baut_auf darf auf done/ zeigen; Einträge für done/-Dateien ändern dort nichts", () => {
    const files = ischenkaFiles();
    const { map } = parseLayeringJson(JSON.stringify(layeringJson(files)));
    const plan = planBackfill(files, map);
    expect(plan.problems).toEqual([]);
    expect(plan.changes.every((c) => c.folder !== BR_FOLDERS.done)).toBe(true);
  });

  it("der Skill beschreibt das Nachtragen mit dem Werkzeug — done/ bleibt, Text bleibt, Verteilung ansehen", () => {
    expect(skill).toContain("### Schichten nachtragen (einmalig, req-071)");
    expect(skill).toContain("npm run br -- nachtragen <pfad-zur-arbeitskopie-der-app> --schichten <schichten.json> --schreiben");
    expect(skill).toContain("**`done/` bleibt unberührt**");
    expect(skill).toContain("**Du änderst dabei keinen Text**");
    expect(skill).toContain("**lehnt ab, wenn eine Schicht leer bliebe**");
  });
});
