import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { RepoSettings } from "./RepoSettings";
import type { Repo } from "@/lib/repos";
import { REPO_COLORS, defaultRepoColor } from "@/lib/repo-color";

// req-066: die Einstellungen eines aufgeklappten Repos als beschriftete
// Zeilen; das Umstellen abgesetzt darunter, mit seiner Meldung als Block.

const repo: Repo = {
  id: "r1",
  name: "appbaua",
  url: "github.com/kruianer/appbaua",
  active: true,
  model: "sonnet",
  monitored: false,
};

function renderSettings(
  over: Partial<Parameters<typeof RepoSettings>[0]> = {},
) {
  const props = {
    repo,
    columns: 1 as const,
    usage: 0,
    busy: false,
    convertDisabled: false,
    onConvert: vi.fn(),
    onModel: vi.fn(),
    onColor: vi.fn(),
    onBudgetChange: vi.fn(),
    onBudgetCommit: vi.fn(),
    onToggleMonitored: vi.fn(),
    onToggleSelfAssign: vi.fn(),
    ...over,
  };
  return render(<RepoSettings {...props} />);
}

function settingRows(container: HTMLElement) {
  return [
    ...container.querySelectorAll<HTMLElement>("[data-settings-grid] > [data-setting]"),
  ];
}

describe("Repo-Einstellungen — Zeilen (req-066)", () => {
  it("AC1: jede Einstellung steht in einer eigenen Zeile mit ihrer Beschriftung", () => {
    const { container } = renderSettings();
    const rows = settingRows(container);
    expect(rows.map((r) => r.dataset.setting)).toEqual([
      "Modell",
      "Farbe",
      "Wochenbudget",
      "überwachen",
      "Selbstauftrag",
    ]);
    const controls: Record<string, () => HTMLElement> = {
      Modell: () => within(rows[0]).getByLabelText("appbaua: Modell"),
      Farbe: () => within(rows[1]).getByLabelText("appbaua: Farbe"),
      Wochenbudget: () => within(rows[2]).getByLabelText("appbaua: Wochenbudget"),
      überwachen: () => within(rows[3]).getByRole("switch", { name: "appbaua überwachen" }),
      Selbstauftrag: () =>
        within(rows[4]).getByRole("switch", { name: "appbaua Selbstauftrag" }),
    };
    for (const row of rows) {
      const label = row.querySelector("[data-setting-label]")!;
      expect(label).toHaveTextContent(row.dataset.setting!);
      // Beschriftung und Bedienelement stehen in derselben Zeile.
      expect(label.parentElement).toContainElement(controls[row.dataset.setting!]());
    }
  });

  it("AC1: am Telefon eine Einstellung pro Zeile (eine Spalte)", () => {
    const { container } = renderSettings({ columns: 1 });
    const grid = container.querySelector<HTMLElement>("[data-settings-grid]")!;
    expect(grid.style.display).toBe("grid");
    expect(grid.style.gridTemplateColumns).toBe("minmax(0, 1fr)");
  });

  it("AC2: keine Beschriftung wird abgeschnitten, nichts erzwingt seitliches Rollen", () => {
    const { container } = renderSettings({
      result: { ok: true, text: "x".repeat(400) },
    });
    for (const label of container.querySelectorAll<HTMLElement>("[data-setting-label]")) {
      expect(label.style.textOverflow).toBe("");
      expect(label.style.whiteSpace).not.toBe("nowrap");
      expect(label.style.overflow).not.toBe("hidden");
      expect(label.style.overflowWrap).toBe("anywhere");
    }
    // Spalten dürfen schmaler werden als ihr Inhalt — minmax(0, …).
    const grid = container.querySelector<HTMLElement>("[data-settings-grid]")!;
    expect(grid.style.gridTemplateColumns).toMatch(/^minmax\(0, 1fr\)$/);
    // Keine Breite in festen Pixeln, die über ein Telefon hinausgeht.
    for (const el of container.querySelectorAll<HTMLElement>("*")) {
      const w = parseFloat(el.style.width);
      const mw = parseFloat(el.style.minWidth);
      if (!Number.isNaN(w)) expect(w).toBeLessThanOrEqual(120);
      if (!Number.isNaN(mw)) expect(mw).toBeLessThanOrEqual(120);
    }
  });

  it("AC3: ab Tablet-Breite stehen zwei Einstellungen nebeneinander", () => {
    const { container } = renderSettings({ columns: 2 });
    const grid = container.querySelector<HTMLElement>("[data-settings-grid]")!;
    expect(grid.style.gridTemplateColumns).toBe("repeat(2, minmax(0, 1fr))");
    expect(settingRows(container)).toHaveLength(5);
  });
});

describe("Repo-Einstellungen — Umstellen (req-066)", () => {
  it("AC8: der Knopf zum Umstellen steht abgesetzt außerhalb der Einstellungen", () => {
    const { container } = renderSettings();
    const button = screen.getByRole("button", { name: "appbaua auf appbaua umstellen" });
    const grid = container.querySelector("[data-settings-grid]")!;
    const section = container.querySelector<HTMLElement>("[data-convert-section]")!;
    expect(grid).not.toContainElement(button);
    expect(section).toContainElement(button);
    // Abgesetzt: Trennlinie und Abstand zu den Einstellungen.
    expect(section.style.borderTop).toMatch(/1px solid/);
    expect(section.style.paddingTop).not.toBe("");
    // Die Einstellungen stehen vor der Handlung.
    expect(
      grid.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("AC9: die Meldung steht als eigener Block unter dem Knopf, nicht neben einem Schalter", () => {
    const { container } = renderSettings({
      result: { ok: true, text: "Umstellung abgeschlossen." },
    });
    const msg = screen.getByRole("status");
    const button = screen.getByRole("button", { name: "appbaua auf appbaua umstellen" });
    expect(msg.tagName).toBe("DIV");
    expect(msg).toHaveTextContent("Umstellung abgeschlossen.");
    // Gleicher Abschnitt wie der Knopf, untereinander gestapelt, nach dem Knopf.
    const section = container.querySelector<HTMLElement>("[data-convert-section]")!;
    expect(msg.parentElement).toBe(section);
    expect(section.style.flexDirection).toBe("column");
    expect(
      button.compareDocumentPosition(msg) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Kein Schalter teilt sich die Zeile mit der Meldung.
    expect(within(section).queryAllByRole("switch")).toHaveLength(0);
    expect(container.querySelector("[data-settings-grid]")).not.toContainElement(msg);
  });

  it("AC10: eine mehrzeilige Meldung behält ihre Zeilen und bricht um, statt abgeschnitten zu werden", () => {
    const text = "Zeile eins\nZeile zwei mit einem sehr_langen_pfad/ohne/leerzeichen/der/umbrechen/muss\nZeile drei";
    renderSettings({ result: { ok: true, text } });
    const msg = screen.getByRole("status");
    expect(msg.textContent).toBe(text);
    expect(msg.style.whiteSpace).toBe("pre-wrap");
    expect(msg.style.overflowWrap).toBe("anywhere");
    expect(msg.style.overflow).not.toBe("hidden");
    expect(msg.style.textOverflow).toBe("");
  });

  it("AC11: eine fehlgeschlagene Umstellung ist an der Darstellung als Fehler erkennbar", () => {
    renderSettings({ result: { ok: false, text: "Zielrepo nicht erreichbar." } });
    const msg = screen.getByRole("alert");
    expect(within(msg).getByText("Fehler")).toBeInTheDocument();
    expect(within(msg).getByText("Zielrepo nicht erreichbar.")).toBeInTheDocument();
    expect(msg.dataset.convertResult).toBe("error");
    expect(msg.style.color).toBe("var(--color-bad)");
    expect(msg.style.borderLeft).toContain("var(--color-bad)");
  });

  it("AC11: eine gelungene Umstellung sieht nicht wie ein Fehler aus", () => {
    renderSettings({ result: { ok: true, text: "Umstellung abgeschlossen." } });
    const msg = screen.getByRole("status");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(msg.textContent).not.toMatch(/Fehler/);
    expect(msg.style.color).not.toBe("var(--color-bad)");
    expect(msg.style.borderLeft).not.toContain("var(--color-bad)");
  });
});

describe("Repo-Einstellungen — Wochenbudget (req-066)", () => {
  it("AC4: beim Feld steht, dass die Zahl Bugs und Requirements pro Woche begrenzt", () => {
    const { container } = renderSettings();
    const input = screen.getByLabelText("appbaua: Wochenbudget");
    const hint = container.querySelector<HTMLElement>("[data-budget-hint]")!;
    expect(hint).toHaveTextContent(/Bugs und Requirements pro Woche/);
    // Die Erklärung steht in der Zeile des Wochenbudgets und gehört zum Feld.
    expect(input.closest("[data-setting]")).toContainElement(hint);
    expect(input).toHaveAttribute("aria-describedby", hint.id);
  });

  it("AC5: ein leeres Feld ist als 'kein Budget' erkennbar", () => {
    const { container } = renderSettings({ repo: { ...repo, weeklyBudget: null } });
    const input = screen.getByLabelText("appbaua: Wochenbudget");
    expect(input).toHaveValue(null);
    expect(input).toHaveAttribute("placeholder", "kein Budget");
    expect(container.querySelector("[data-budget-hint]")).toHaveTextContent(
      /Leer = kein Budget/,
    );
  });

  it("AC6: bei Budget 10 und 3 verbrauchten Läufen steht '3 von 10' als eigene Angabe", () => {
    const { container } = renderSettings({
      repo: { ...repo, weeklyBudget: 10 },
      usage: 3,
    });
    const usage = container.querySelector<HTMLElement>("[data-budget-usage]")!;
    expect(usage).toHaveTextContent("Diese Woche verbraucht");
    expect(within(usage).getByText("3 von 10")).toBeInTheDocument();
    // Eigene Angabe: nicht in der Zeile von Beschriftung und Feld.
    const input = screen.getByLabelText("appbaua: Wochenbudget");
    expect(input.parentElement).not.toContainElement(usage);
    expect(usage.tagName).toBe("DIV");
  });

  it("AC7: ohne Wochenbudget steht keine Verbrauchsangabe", () => {
    const { container } = renderSettings({
      repo: { ...repo, weeklyBudget: null },
      usage: 3,
    });
    expect(container.querySelector("[data-budget-usage]")).toBeNull();
    expect(screen.queryByText(/verbraucht/)).not.toBeInTheDocument();
  });
});

describe("Repo-Einstellungen — Farbe (req-078)", () => {
  const ischenka: Repo = {
    id: "r9",
    name: "ischenka",
    url: "github.com/kruianer/ischenka",
    active: true,
    model: "sonnet",
    monitored: false,
  };

  it("AC1: die Farbe steht zur Auswahl und hat schon einen Wert — auch ohne gespeicherten Ton", () => {
    renderSettings({ repo: ischenka });
    const select = screen.getByLabelText<HTMLSelectElement>("ischenka: Farbe");
    expect(select.value).toBe(defaultRepoColor("ischenka"));
    expect(REPO_COLORS).toContain(select.value);
  });

  it("AC1: ein gespeicherter Ton ist vorausgewählt", () => {
    renderSettings({ repo: { ...ischenka, color: "tuerkis" } });
    const select = screen.getByLabelText<HTMLSelectElement>("ischenka: Farbe");
    expect(select.value).toBe("tuerkis");
    expect(select.selectedOptions[0]).toHaveTextContent("Türkis");
  });

  it("AC2: die Farbauswahl bietet genau zwölf Töne", () => {
    renderSettings({ repo: ischenka });
    const select = screen.getByLabelText("ischenka: Farbe");
    const options = within(select).getAllByRole("option");
    expect(options).toHaveLength(12);
    expect(new Set(options.map((o) => (o as HTMLOptionElement).value)).size).toBe(12);
  });

  it("wählen meldet den Ton nach oben", () => {
    const onColor = vi.fn();
    renderSettings({ repo: { ...ischenka, color: "tuerkis" }, onColor });
    fireEvent.change(screen.getByLabelText("ischenka: Farbe"), {
      target: { value: "koralle" },
    });
    expect(onColor).toHaveBeenCalledWith("koralle");
  });
});
