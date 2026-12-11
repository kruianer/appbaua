import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { businessRequirementsMayWait, dependenciesMayWait, plannerMayWait } from "./business-requirements-presence";
import { BUSINESS_REQUIREMENTS_DIR } from "./business-requirements";
import { repoDir } from "./workspace";

// bug-048: ob ein Repo ein Business-Requirements-Dokument hat, wird an seiner
// Arbeitskopie abgelesen, bevor ein Lauf beginnt.

const URL = "github.com/kruianer/knipsa";
let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "br-presence-"));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function workingCopy(files: Record<string, string> = {}) {
  const dir = repoDir(URL, root);
  await fs.mkdir(path.join(dir, ".git"), { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), content);
  }
}

describe("Business Requirements: liegt ein Dokument im Repo? (bug-048)", () => {
  it("Repo ohne den Ordner → kein Lauf", async () => {
    await workingCopy({ "delivery/bugs/ready/.gitkeep": "" });
    expect(await businessRequirementsMayWait(URL, root)).toBe(false);
  });

  it("Ordner nur mit der README → kein Lauf", async () => {
    await workingCopy({ [`${BUSINESS_REQUIREMENTS_DIR}/README.md`]: "# Anleitung" });
    expect(await businessRequirementsMayWait(URL, root)).toBe(false);
  });

  it("Ordner mit einem Dokument → der Lauf beginnt wie bisher", async () => {
    await workingCopy({
      [`${BUSINESS_REQUIREMENTS_DIR}/README.md`]: "# Anleitung",
      [`${BUSINESS_REQUIREMENTS_DIR}/ischenka.md`]: "# BR-1 Etwas",
    });
    expect(await businessRequirementsMayWait(URL, root)).toBe(true);
  });

  it("noch keine Arbeitskopie → unbekannt, der Lauf beginnt wie bisher", async () => {
    expect(await businessRequirementsMayWait(URL, root)).toBe(true);
  });
});

describe("Business Requirements als eigene Dateien (req-070)", () => {
  it("eine Datei in ready/ oder in-progress/ → der Lauf beginnt", async () => {
    for (const folder of ["ready", "in-progress"]) {
      await fs.rm(root, { recursive: true, force: true });
      await workingCopy({ [`${BUSINESS_REQUIREMENTS_DIR}/${folder}/EVT-09-drinks.md`]: "---\nid: EVT-09\n---\n" });
      expect(await businessRequirementsMayWait(URL, root)).toBe(true);
    }
  });

  it("nur Dateien in draft/, done/, failed/ (und Platzhalter) → kein Lauf", async () => {
    await workingCopy({
      [`${BUSINESS_REQUIREMENTS_DIR}/draft/EVT-10-x.md`]: "x",
      [`${BUSINESS_REQUIREMENTS_DIR}/done/EVT-09-x.md`]: "x",
      [`${BUSINESS_REQUIREMENTS_DIR}/failed/EVT-11-x.md`]: "x",
      [`${BUSINESS_REQUIREMENTS_DIR}/ready/.gitkeep`]: "",
    });
    expect(await businessRequirementsMayWait(URL, root)).toBe(false);
  });
});

describe("Abhängigkeiten: liegt etwas in ready/? (req-072)", () => {
  it("nur in done/ oder planning/ → kein Lauf", async () => {
    await workingCopy({
      [`${BUSINESS_REQUIREMENTS_DIR}/done/KAR-01.md`]: "x",
      [`${BUSINESS_REQUIREMENTS_DIR}/planning/KAR-02.md`]: "x",
    });
    expect(await dependenciesMayWait(URL, root)).toBe(false);
  });

  it("eine Datei in ready/ → Lauf", async () => {
    await workingCopy({ [`${BUSINESS_REQUIREMENTS_DIR}/ready/KAR-01.md`]: "x" });
    expect(await dependenciesMayWait(URL, root)).toBe(true);
  });

  it("noch keine Arbeitskopie → im Zweifel ja", async () => {
    expect(await dependenciesMayWait(URL, root)).toBe(true);
  });
});

describe("Planer: liegt etwas in planning/? (req-073)", () => {
  it("nur in ready/ oder done/ → kein Lauf", async () => {
    await workingCopy({
      [`${BUSINESS_REQUIREMENTS_DIR}/ready/KAR-01.md`]: "x",
      [`${BUSINESS_REQUIREMENTS_DIR}/done/KAR-02.md`]: "x",
    });
    expect(await plannerMayWait(URL, root)).toBe(false);
  });

  it("eine Datei in planning/ → Lauf", async () => {
    await workingCopy({ [`${BUSINESS_REQUIREMENTS_DIR}/planning/KAR-01.md`]: "x" });
    expect(await plannerMayWait(URL, root)).toBe(true);
  });

  it("noch keine Arbeitskopie → im Zweifel ja", async () => {
    expect(await plannerMayWait(URL, root)).toBe(true);
  });
});
