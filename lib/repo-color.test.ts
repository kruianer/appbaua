import { describe, it, expect } from "vitest";
import {
  REPO_COLORS,
  REPO_TONES,
  defaultRepoColor,
  isRepoColor,
  repoColorCss,
  repoColorMap,
  toneCss,
} from "./repo-color";

// req-078: zwölf Töne je Repo, aus dem Namen vorbelegt.

describe("Repo-Farben (req-078)", () => {
  it("AC2: es gibt genau zwölf verschiedene Töne", () => {
    expect(REPO_TONES).toHaveLength(12);
    expect(new Set(REPO_COLORS).size).toBe(12);
    expect(new Set(REPO_TONES.map((t) => t.css)).size).toBe(12);
    expect(REPO_TONES.map((t) => t.label)).toEqual(
      expect.arrayContaining(["Türkis", "Koralle"]),
    );
  });

  it("Constraint: alle Töne liegen auf gleicher Sättigung und Helligkeit", () => {
    const parts = REPO_TONES.map((t) => {
      const m = /^hsl\((\d+) (\d+)% (\d+)%\)$/.exec(t.css);
      expect(m).not.toBeNull();
      return { s: m![2], l: m![3] };
    });
    expect(new Set(parts.map((p) => p.s)).size).toBe(1);
    expect(new Set(parts.map((p) => p.l)).size).toBe(1);
  });

  it("AC1/AC10: jeder Name bekommt immer denselben gültigen Ton", () => {
    for (const name of ["ischenka", "uftischa", "knipsa", "appbaua", "", "x"]) {
      const c = defaultRepoColor(name);
      expect(isRepoColor(c)).toBe(true);
      expect(defaultRepoColor(name)).toBe(c);
    }
  });

  it("die Vorbelegung verteilt sich über die Palette", () => {
    const names = Array.from({ length: 60 }, (_, i) => `repo-${i}`);
    expect(new Set(names.map(defaultRepoColor)).size).toBeGreaterThan(6);
  });

  it("isRepoColor lässt nur die zwölf Töne zu", () => {
    expect(isRepoColor("koralle")).toBe(true);
    expect(isRepoColor("#ff0000")).toBe(false);
    expect(isRepoColor(undefined)).toBe(false);
  });

  it("repoColorMap: gespeicherter Ton, sonst der aus dem Namen", () => {
    const map = repoColorMap([
      { name: "ischenka", color: "koralle" },
      { name: "knipsa" },
    ]);
    expect(map).toEqual({ ischenka: "koralle", knipsa: defaultRepoColor("knipsa") });
  });

  it("AC10: ein unbekanntes Repo hat trotzdem eine Farbe", () => {
    expect(repoColorCss("neu-dabei", {})).toBe(toneCss(defaultRepoColor("neu-dabei")));
    expect(repoColorCss("neu-dabei")).toBe(toneCss(defaultRepoColor("neu-dabei")));
    expect(repoColorCss("ischenka", { ischenka: "koralle" })).toBe(toneCss("koralle"));
  });
});

describe("Repo-Farbe in Postgres (req-078)", () => {
  it("das Schema legt eine Spalte für den Ton an", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const sql = readFileSync(path.join(process.cwd(), "lib", "schema.sql"), "utf8");
    expect(sql).toMatch(/ALTER TABLE repos ADD COLUMN IF NOT EXISTS color TEXT/);
  });
});
