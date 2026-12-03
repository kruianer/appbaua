import { describe, it, expect } from "vitest";
import {
  checkImage,
  formatImageCheck,
  imageCheckAnnotations,
  imageCheckHeadline,
  imageCheckPasses,
  toolsNeeded,
  type RepoStack,
} from "./image-check";

// req-054: Bevor eine neue Fassung des Workers ausgerollt wird, wird geprüft,
// ob ihr Abbild die Werkzeuge hat, die die betreuten Repos für ihre Befehle
// brauchen. Hier die Logik; dass sie IM neuen Abbild läuft und ein
// Fehlschlag das Ausrollen anhält, sichert deploy-workflow.test.ts.

function stack(install: string | null, test: string | null): string {
  const rows = [
    install ? `- Install: \`${install}\`` : "- Install: noch keiner",
    "- Build:   `npm run build`",
    test ? `- Test:    \`${test}\`` : "- Test: noch keiner",
    "- Deploy:  `docker compose up -d`",
  ];
  return ["# Tech Stack", "", "## Commands", "", ...rows, "", "## Testing", ""].join("\n");
}

const REPOS: RepoStack[] = [
  { repo: "Mitdenka", stack: stack("pnpm install", "pnpm test") },
  { repo: "CellarVoice", stack: stack("npm install", "npm test") },
  { repo: "Wellarita", stack: stack("pip install -e .", "pytest") },
];

/** Ein Abbild, das genau diese Programme auf dem PATH hat. */
const image = (...tools: string[]) => async (p: string) => tools.includes(p);

describe("toolsNeeded — dieselbe Quelle wie vor jedem Lauf (req-052)", () => {
  it("nimmt die Programme aus Install- und Test-Befehl jedes Repos", () => {
    const needs = toolsNeeded(REPOS);
    expect([...needs.keys()].sort()).toEqual(["npm", "pip", "pnpm", "pytest"]);
    expect(needs.get("pnpm")).toEqual(["Mitdenka"]);
  });

  it("ein Werkzeug, das mehrere Repos brauchen, nennt sie alle — einmal", () => {
    const needs = toolsNeeded([
      { repo: "A", stack: stack("npm install", "npm test") },
      { repo: "B", stack: stack("npm ci", "npm test") },
    ]);
    expect(needs.get("npm")).toEqual(["A", "B"]);
  });

  it("Build- und Deploy-Zeilen halten nichts auf — sie entscheiden auch vor dem Lauf nichts", () => {
    expect(toolsNeeded(REPOS).has("docker")).toBe(false);
  });

  it("Programme mit Pfad bringt das Repo selbst mit, nicht das Abbild", () => {
    const needs = toolsNeeded([{ repo: "J", stack: stack(null, "./gradlew test") }]);
    expect(needs.size).toBe(0);
  });

  it("Shell-Syntax ist kein Abbild-Problem (req-052 meldet sie vor dem Lauf)", () => {
    const needs = toolsNeeded([{ repo: "S", stack: stack(null, "npm ci && npm test") }]);
    expect(needs.size).toBe(0);
  });

  it("ein Repo ohne stack.md oder ohne Befehle braucht nichts", () => {
    expect(toolsNeeded([{ repo: "X", stack: null }]).size).toBe(0);
    expect(toolsNeeded([{ repo: "Y", stack: stack(null, null) }]).size).toBe(0);
  });
});

describe("checkImage", () => {
  it("AC: fehlt dem Abbild ein benötigtes Werkzeug, besteht es die Prüfung nicht", async () => {
    const result = await checkImage(REPOS, image("npm", "pip", "pytest"));
    expect(imageCheckPasses(result)).toBe(false);
    expect(result.missing).toEqual(["pnpm"]);
  });

  it("AC: hat das Abbild alle Werkzeuge, besteht es", async () => {
    const result = await checkImage(REPOS, image("npm", "pip", "pnpm", "pytest"));
    expect(imageCheckPasses(result)).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it("AC: das Ergebnis nennt JEDES geprüfte Werkzeug — auch die vorhandenen", async () => {
    const result = await checkImage(REPOS, image("npm", "pip", "pytest"));
    expect(result.checked.map((c) => [c.tool, c.present])).toEqual([
      ["npm", true],
      ["pip", true],
      ["pnpm", false],
      ["pytest", true],
    ]);
  });

  it("ein Nachschlagen, das selbst scheitert, zählt als fehlend — nicht als vorhanden", async () => {
    const result = await checkImage(REPOS, async (p) => {
      if (p === "pytest") throw new Error("EACCES");
      return true;
    });
    expect(result.missing).toEqual(["pytest"]);
  });

  it("eine nicht lesbare stack.md hält nicht auf, wird aber genannt", async () => {
    const result = await checkImage(
      [...REPOS, { repo: "Knipsa", error: "HTTP 502" }],
      image("npm", "pip", "pnpm", "pytest"),
    );
    expect(imageCheckPasses(result)).toBe(true);
    expect(result.unreadable).toEqual([{ repo: "Knipsa", reason: "HTTP 502" }]);
  });

  it("ohne Angabe sucht sie auf dem PATH der Umgebung, in der sie läuft", async () => {
    const result = await checkImage([
      { repo: "Selbst", stack: stack("node --version", "kein-solches-werkzeug-req054") },
    ]);
    expect(result.checked.find((c) => c.tool === "node")?.present).toBe(true);
    expect(result.missing).toEqual(["kein-solches-werkzeug-req054"]);
  });
});

describe("das Ergebnis, wie der Betreiber es sieht", () => {
  it("AC: bei einem Fehlschlag steht der Name des fehlenden Werkzeugs ganz oben", async () => {
    const result = await checkImage(REPOS, image("npm", "pip", "pytest"));
    expect(imageCheckHeadline(result)).toBe(
      "Worker-Abbild NICHT ausgerollt — Werkzeug fehlt: pnpm",
    );
    const text = formatImageCheck(result);
    expect(text.split("\n")[0]).toContain("pnpm");
    expect(text).toContain("| pnpm | Mitdenka | FEHLT |");
  });

  it("AC: der Fehler erscheint als Anmerkung am Deploy-Lauf, mit Werkzeug und Repo", async () => {
    const result = await checkImage(REPOS, image("npm", "pip", "pytest"));
    const notes = imageCheckAnnotations(result);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^::error /);
    expect(notes[0]).toContain("pnpm fehlt (gebraucht von Mitdenka)");
  });

  it("AC: auch bei Erfolg ist erkennbar, welche Werkzeuge geprüft wurden", async () => {
    const result = await checkImage(REPOS, image("npm", "pip", "pnpm", "pytest"));
    const text = formatImageCheck(result);
    expect(text).toContain("alle Werkzeuge vorhanden");
    for (const tool of ["npm", "pip", "pnpm", "pytest"]) {
      expect(text).toMatch(new RegExp(`\\| ${tool} \\| .* \\| vorhanden \\|`));
    }
    expect(imageCheckAnnotations(result)).toEqual([]);
  });

  it("sagt ausdrücklich, wenn es nichts zu prüfen gab", async () => {
    const text = formatImageCheck(await checkImage([], image()));
    expect(text).toContain("nichts zu prüfen");
  });

  it("nennt die Repos, deren stack.md nicht gelesen werden konnte", async () => {
    const text = formatImageCheck(
      await checkImage([{ repo: "Knipsa", error: "HTTP 502" }], image()),
    );
    expect(text).toContain("- Knipsa: HTTP 502");
  });
});
