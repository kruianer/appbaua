import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { WorkerDashboard } from "./WorkerDashboard";
import type { DashboardData } from "@/lib/dashboard";
import type { PreviewRow } from "@/lib/preview";
import { readFileSync } from "node:fs";
import path from "node:path";
import { defaultRepoColor, toneCss } from "@/lib/repo-color";

// Aktivität tab (req-005 status card + req-008 md name and live output). The
// status comes from /api/worker-status, so the component is driven against a
// stubbed fetch here.

const IDLE: DashboardData & { preview: PreviewRow[] } = {
  phase: "idle",
  currentRepo: null,
  currentType: null,
  currentMd: null,
  currentOutput: null,
  currentModel: null,
  stepStartedAt: null,
  pauseUntil: null,
  pauseReason: null,
  preview: [],
};

function running(
  over: Partial<DashboardData & { preview: PreviewRow[] }> = {},
): DashboardData & { preview: PreviewRow[] } {
  return {
    ...IDLE,
    phase: "running",
    currentRepo: "appbaua",
    currentType: "Requirements",
    stepStartedAt: new Date().toISOString(),
    ...over,
  };
}

function stubStatus(data: DashboardData & { preview?: PreviewRow[] }) {
  vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => data }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Aktivität — mehrere Läufe untereinander (req-061)", () => {
  const run = (repo: string, taskType: string, md: string | null, output: string | null) => ({
    repo,
    taskType,
    md,
    output,
    model: "sonnet",
    startedAt: new Date().toISOString(),
  });

  it("AC2: drei gleichzeitige Läufe sind alle da, mit Repo und Aufgabe — je als eigener Tab (req-062)", async () => {
    stubStatus(
      running({
        currentRepo: "mitdenka",
        currentType: "Bugs",
        runs: [
          run("mitdenka", "Bugs", "bug-007-login.md", "Ausgabe M"),
          run("cellarvoice", "Requirements", "req-012-export.md", "Ausgabe C"),
          run("appbaua", "Doku", null, null),
        ],
      }),
    );
    render(<WorkerDashboard />);

    expect(await screen.findByText(/Bugs × mitdenka/)).toBeInTheDocument();
    expect(screen.getByText("3 Läufe gleichzeitig")).toBeInTheDocument();
    // In der Reihenfolge, in der sie begonnen haben.
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "mitdenka",
      "cellarvoice",
      "appbaua",
    ]);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("bug-007-login.md");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Ausgabe M");
  });

  it("AC10: trifft ein Lauf das Rate-Limit, zeigt die Karte die Pause — die noch endenden Läufe darunter", async () => {
    stubStatus({
      ...IDLE,
      phase: "pause",
      pauseUntil: new Date(Date.now() + 3600_000).toISOString(),
      pauseReason: "Pause wegen Rate-Limit bis",
      runs: [run("mitdenka", "Bugs", "bug-007-login.md", null)],
    });
    render(<WorkerDashboard />);
    expect(await screen.findByText(/Pause wegen Rate-Limit bis/)).toBeInTheDocument();
    expect(screen.getByText(/Bugs × mitdenka/)).toBeInTheDocument();
    expect(screen.getByText(/ein neuer beginnt erst nach/)).toBeInTheDocument();
  });

  it("ein einzelner Lauf sieht aus wie bisher — ohne Sammelzeile", async () => {
    stubStatus(running({ runs: [run("appbaua", "Requirements", "req-001.md", null)] }));
    render(<WorkerDashboard />);
    expect(await screen.findByText(/Requirements × appbaua/)).toBeInTheDocument();
    expect(screen.queryByText(/Läufe gleichzeitig/)).not.toBeInTheDocument();
  });
});

const runOf = (repo: string, taskType: string, md: string | null, output: string | null) => ({
  repo,
  taskType,
  md,
  output,
  model: "sonnet",
  startedAt: new Date(Date.now() - 125_000).toISOString(),
});

const THREE = [
  runOf("mitdenka", "Bugs", "bug-007-login.md", "Ausgabe M"),
  runOf("CellarVoice", "Requirements", "req-012-export.md", "Ausgabe C"),
  runOf("appbaua", "Doku", null, null),
];

describe("Aktivität — laufende Repos als Tabs (req-062)", () => {
  it("AC1: drei gleichzeitige Läufe — drei Tabs mit den Namen der Repos", async () => {
    stubStatus(running({ runs: THREE }));
    render(<WorkerDashboard />);
    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["mitdenka", "CellarVoice", "appbaua"]);
    expect(screen.getByRole("tablist")).toBeInTheDocument();
    // Der erste ist ausgewählt; es gibt genau eine Tab-Seite.
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  });

  it("AC3: ein Tab zeigt Repo, Aufgabe und seit wann der Lauf läuft — wie bisher ein einzelner Lauf", async () => {
    stubStatus(running({ runs: THREE }));
    render(<WorkerDashboard />);
    const panel = await screen.findByRole("tabpanel");
    expect(panel).toHaveTextContent(/Bugs × mitdenka · seit 2:0\d/);
    expect(panel).toHaveTextContent("bug-007-login.md");
    expect(panel).toHaveTextContent("Modell: sonnet");
    expect(within(panel).getByLabelText("Live-Ausgabe")).toHaveTextContent("Ausgabe M");
    // Nur der ausgewählte Lauf steht da, nicht alle untereinander.
    expect(screen.queryByText(/Requirements × CellarVoice/)).not.toBeInTheDocument();
  });

  it("AC11: am Laptop wechselt ein Klick auf den Tab ohne Wischen — auch bei fünf Läufen", async () => {
    stubStatus(
      running({
        runs: [
          ...THREE,
          runOf("kruianer-home", "Security", null, null),
          runOf("weinkeller", "Ideen", null, null),
        ],
      }),
    );
    render(<WorkerDashboard />);
    fireEvent.click(await screen.findByRole("tab", { name: "weinkeller" }));
    expect(screen.getByRole("tab", { name: "weinkeller" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Ideen × weinkeller");
    fireEvent.click(screen.getByRole("tab", { name: "CellarVoice" }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Requirements × CellarVoice");
  });

  const swipe = (el: Element, dx: number, dy = 0) => {
    fireEvent.touchStart(el, { touches: [{ clientX: 200, clientY: 300 }] });
    fireEvent.touchEnd(el, { changedTouches: [{ clientX: 200 + dx, clientY: 300 + dy }] });
  };

  it("AC2: nach links wischen zeigt den Lauf des nächsten Repos, nach rechts den vorigen", async () => {
    stubStatus(running({ runs: THREE }));
    render(<WorkerDashboard />);
    const panel = await screen.findByRole("tabpanel");
    swipe(panel, -120);
    expect(screen.getByRole("tab", { name: "CellarVoice" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Requirements × CellarVoice");
    swipe(screen.getByRole("tabpanel"), -120);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Doku × appbaua");
    // Am letzten Tab ist Schluss — er bleibt stehen, statt ins Leere zu laufen.
    swipe(screen.getByRole("tabpanel"), -120);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Doku × appbaua");
    swipe(screen.getByRole("tabpanel"), 120);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Requirements × CellarVoice");
  });

  it("AC2: Scrollen nach unten oder ein kurzes Antippen wechselt den Tab nicht", async () => {
    stubStatus(running({ runs: THREE }));
    render(<WorkerDashboard />);
    const panel = await screen.findByRole("tabpanel");
    swipe(panel, -60, -200);
    swipe(screen.getByRole("tabpanel"), -10);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Bugs × mitdenka");
  });

  it("AC5: arbeitet der Worker an keinem Repo, gibt es keine Tabs und einen Hinweis, dass nichts läuft", async () => {
    stubStatus({ ...IDLE, runs: [] });
    render(<WorkerDashboard />);
    expect(await screen.findByText("Leerlauf — nichts zu tun")).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByText(/ × /)).not.toBeInTheDocument();
  });

  it.each([
    ["pausiert", { phase: "pause" as const, pauseUntil: new Date(Date.now() + 600_000).toISOString() }],
    ["gestoppt", { phase: "stopped" as const }],
  ])("AC5: auch %s und ohne Lauf sagt die Anzeige, dass gerade nichts läuft", async (_, over) => {
    stubStatus({ ...IDLE, ...over, runs: [] });
    render(<WorkerDashboard />);
    expect(await screen.findByText("Gerade läuft nichts.")).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("AC10: fünf Läufe am Telefon — alle Tabs erreichbar, die Namen ganz und lesbar", async () => {
    const long = "ein-sehr-langer-repo-name-der-nicht-passt";
    stubStatus(
      running({
        runs: [
          ...THREE,
          runOf("kruianer-home", "Security", null, null),
          runOf(long, "Ideen", null, null),
        ],
      }),
    );
    render(<WorkerDashboard />);
    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "mitdenka",
      "CellarVoice",
      "appbaua",
      "kruianer-home",
      long,
    ]);
    // Die Reihe bricht um, statt seitlich aus dem Bild zu laufen — alle Tabs
    // stehen auf einen Blick da, ohne zu wischen oder zu scrollen.
    const list = screen.getByRole("tablist");
    expect(list.style.flexWrap).toBe("wrap");
    expect(list.style.overflowX).toBe("");
    for (const tab of tabs) {
      // Kein Abschneiden mit „…“: ein langer Name bricht um, statt zu verschwinden.
      expect(tab.style.textOverflow).not.toBe("ellipsis");
      expect(tab.style.overflow).not.toBe("hidden");
      expect(tab.style.whiteSpace).not.toBe("nowrap");
      expect(tab.style.maxWidth).toBe("100%");
      // Groß genug, um ihn mit dem Finger zu treffen.
      expect(parseInt(tab.style.minHeight, 10)).toBeGreaterThanOrEqual(32);
    }
  });

  it("AC4: arbeitet der Worker an genau einem Repo, gibt es keine Tabs — die Anzeige wie bisher", async () => {
    stubStatus(running({ runs: [THREE[0]] }));
    render(<WorkerDashboard />);
    expect(await screen.findByText(/Bugs × mitdenka/)).toBeInTheDocument();
    expect(screen.getByText("bug-007-login.md")).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });
});

describe("Aktivität — Tabs kommen und gehen ohne Neuladen (req-062)", () => {
  // The display polls /api/worker-status every 5s; `status` is what the next
  // poll answers.
  let status: DashboardData & { preview: PreviewRow[] };
  const nextPoll = () => act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => status }));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const tabNames = () => screen.queryAllByRole("tab").map((t) => t.textContent);
  const selected = () =>
    screen.getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")
      ?.textContent;

  it("AC6: drei Läufe, einer endet — ohne Neuladen sind nur noch zwei Tabs da", async () => {
    status = running({ runs: THREE });
    render(<WorkerDashboard />);
    await screen.findAllByRole("tab");
    expect(tabNames()).toHaveLength(3);

    status = running({ runs: [THREE[0], THREE[2]] });
    await nextPoll();
    expect(tabNames()).toEqual(["mitdenka", "appbaua"]);
  });

  it("AC7: zwei Läufe, ein dritter beginnt — ohne Neuladen ist ein dritter Tab dazugekommen", async () => {
    status = running({ runs: [THREE[0], THREE[1]] });
    render(<WorkerDashboard />);
    await screen.findAllByRole("tab");
    expect(tabNames()).toEqual(["mitdenka", "CellarVoice"]);

    status = running({ runs: THREE });
    await nextPoll();
    expect(tabNames()).toEqual(["mitdenka", "CellarVoice", "appbaua"]);
  });

  it("AC8: „CellarVoice“ ist ausgewählt und ein anderer Lauf endet — „CellarVoice“ bleibt ausgewählt", async () => {
    status = running({ runs: THREE });
    render(<WorkerDashboard />);
    fireEvent.click(await screen.findByRole("tab", { name: "CellarVoice" }));

    // The run before it ends: its position changes, the choice must not.
    status = running({ runs: [THREE[1], THREE[2]] });
    await nextPoll();
    expect(tabNames()).toEqual(["CellarVoice", "appbaua"]);
    expect(selected()).toBe("CellarVoice");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Requirements × CellarVoice");

    // A new one starting does not move it either.
    status = running({ runs: [THREE[1], THREE[2], runOf("weinkeller", "Ideen", null, null)] });
    await nextPoll();
    expect(selected()).toBe("CellarVoice");
  });

  it("AC9: endet der Lauf des ausgewählten Tabs, ist ein noch laufender ausgewählt und die Anzeige lesbar", async () => {
    status = running({ runs: THREE });
    render(<WorkerDashboard />);
    fireEvent.click(await screen.findByRole("tab", { name: "CellarVoice" }));

    status = running({ runs: [THREE[0], THREE[2]] });
    await nextPoll();
    expect(["mitdenka", "appbaua"]).toContain(selected());
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByRole("tabpanel")).toHaveTextContent(new RegExp(`× ${selected()} · seit`));

    // Starts the ended repo again later, the shown tab does not jump back.
    const shown = selected();
    status = running({ runs: [THREE[0], THREE[2], THREE[1]] });
    await nextPoll();
    expect(selected()).toBe(shown);
  });

  it("AC9: endet der zuletzt stehende ausgewählte Lauf, rückt der davor nach", async () => {
    status = running({ runs: THREE });
    render(<WorkerDashboard />);
    fireEvent.click(await screen.findByRole("tab", { name: "appbaua" }));
    expect(selected()).toBe("appbaua");

    status = running({ runs: [THREE[0], THREE[1]] });
    await nextPoll();
    expect(selected()).toBe("CellarVoice");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Requirements × CellarVoice");
  });

  it("AC9: bleibt nur ein Lauf übrig, verschwinden die Tabs und er steht da wie bisher", async () => {
    status = running({ runs: THREE });
    render(<WorkerDashboard />);
    fireEvent.click(await screen.findByRole("tab", { name: "CellarVoice" }));

    status = running({ runs: [THREE[2]] });
    await nextPoll();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getByText(/Doku × appbaua/)).toBeInTheDocument();
  });
});

describe("Aktivität — laufender Schritt (req-008)", () => {
  it("AC: shows the .md being worked on under 'Typ × Repo'", async () => {
    stubStatus(running({ currentMd: "req-042-beispiel.md" }));
    render(<WorkerDashboard />);

    expect(
      await screen.findByText(/Requirements × appbaua/),
    ).toBeInTheDocument();
    expect(screen.getByText("req-042-beispiel.md")).toBeInTheDocument();
  });

  it("AC: a recurring type shows the placeholder instead of a filename", async () => {
    stubStatus(running({ currentType: "Code-Review", currentMd: null }));
    render(<WorkerDashboard />);

    expect(await screen.findByText(/Code-Review × appbaua/)).toBeInTheDocument();
    expect(screen.getByText("wiederkehrende Aufgabe")).toBeInTheDocument();
  });

  it("AC: shows the live Claude output while the step runs", async () => {
    stubStatus(
      running({
        currentMd: "req-042-beispiel.md",
        currentOutput: "Zeile 1\nZeile 2\nZeile 3",
      }),
    );
    render(<WorkerDashboard />);

    const out = await screen.findByLabelText("Live-Ausgabe");
    expect(out).toHaveTextContent("Zeile 1");
    expect(out).toHaveTextContent("Zeile 3");
  });

  it("AC: once the step is done, md line and live output are gone", async () => {
    stubStatus(IDLE);
    render(<WorkerDashboard />);

    expect(await screen.findByText("Leerlauf — nichts zu tun")).toBeInTheDocument();
    expect(screen.queryByLabelText("Live-Ausgabe")).not.toBeInTheDocument();
    expect(
      screen.queryByText("wiederkehrende Aufgabe"),
    ).not.toBeInTheDocument();
  });

  it("req-027: shows the model actually in use while the step runs", async () => {
    stubStatus(running({ currentModel: "sonnet" }));
    render(<WorkerDashboard />);
    expect(await screen.findByText("Modell: sonnet")).toBeInTheDocument();
  });

  it("req-027: shows no model field once the step is over", async () => {
    stubStatus(IDLE);
    render(<WorkerDashboard />);
    await screen.findByText("Leerlauf — nichts zu tun");
    expect(screen.queryByText(/^Modell:/)).not.toBeInTheDocument();
  });

  it("a running step without any output yet shows no empty output box", async () => {
    stubStatus(running({ currentMd: "req-042-beispiel.md", currentOutput: null }));
    render(<WorkerDashboard />);

    expect(await screen.findByText("req-042-beispiel.md")).toBeInTheDocument();
    expect(screen.queryByLabelText("Live-Ausgabe")).not.toBeInTheDocument();
  });
});

describe("Nächste Aktivitäten (req-022)", () => {
  it("AC: shows 'Nichts geplant' when the preview is empty", async () => {
    stubStatus(IDLE);
    render(<WorkerDashboard />);
    expect(await screen.findByText("Nichts geplant")).toBeInTheDocument();
  });

  it("AC: lists repo × task type, the waiting file, and the due text", async () => {
    stubStatus({
      ...IDLE,
      preview: [
        {
          repo: "appbaua",
          taskType: "Requirements",
          mdName: "req-030-beispiel.md",
          due: { kind: "queue", position: 0 },
        },
      ],
    });
    render(<WorkerDashboard />);
    expect(await screen.findByText(/Requirements × appbaua/)).toBeInTheDocument();
    expect(screen.getByText("req-030-beispiel.md")).toBeInTheDocument();
    expect(screen.getByText("als nächstes")).toBeInTheDocument();
  });

  it("AC: a recurring type shows the placeholder, not a filename", async () => {
    stubStatus({
      ...IDLE,
      preview: [
        {
          repo: "appbaua",
          taskType: "Code-Review",
          mdName: "wiederkehrende Aufgabe",
          due: { kind: "queue", position: 1 },
        },
      ],
    });
    render(<WorkerDashboard />);
    expect(await screen.findByText("wiederkehrende Aufgabe")).toBeInTheDocument();
    expect(screen.getByText("danach")).toBeInTheDocument();
  });

  it("AC: a scheduled type shows its next window start, not an invented time", async () => {
    const at = new Date();
    at.setDate(at.getDate() + 1);
    at.setHours(2, 0, 0, 0);
    stubStatus({
      ...IDLE,
      preview: [
        {
          repo: "appbaua",
          taskType: "Doku",
          mdName: "wiederkehrende Aufgabe",
          due: { kind: "at", at: at.toISOString() },
        },
      ],
    });
    render(<WorkerDashboard />);
    expect(await screen.findByText("Doku × appbaua")).toBeInTheDocument();
    expect(screen.getByText(/02:00/)).toBeInTheDocument();
  });
});

describe("Warteliste zeigt die Folge (req-079)", () => {
  it("AC10: knipsa zwei Fehler, wegfara einer → drei Einträge mit den Positionen 1, 2 und 3 in dieser Reihenfolge", async () => {
    const row = (repo: string, mdName: string, position: number): PreviewRow => ({
      repo,
      taskType: "Bugs",
      mdName,
      due: { kind: "queue", position },
    });
    stubStatus({
      ...IDLE,
      preview: [
        row("knipsa", "bug-001.md", 0),
        row("knipsa", "bug-002.md", 1),
        row("wegfara", "bug-005.md", 2),
      ],
    });
    render(<WorkerDashboard />);
    const positions = await screen.findAllByLabelText(/^Position/);
    expect(positions.map((p) => p.parentElement?.textContent)).toEqual([
      "1. Bugs × knipsa",
      "2. Bugs × knipsa",
      "3. Bugs × wegfara",
    ]);
  });

  it("ein Eintrag mit Fensterzeit trägt keine Position", async () => {
    const at = new Date();
    at.setDate(at.getDate() + 1);
    stubStatus({
      ...IDLE,
      preview: [
        { repo: "appbaua", taskType: "Doku", mdName: "wiederkehrende Aufgabe", due: { kind: "at", at: at.toISOString() } },
      ],
    });
    render(<WorkerDashboard />);
    expect(await screen.findByText("Doku × appbaua")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Position/)).not.toBeInTheDocument();
  });
});

describe("Aktivität — Farbe je Repo (req-078)", () => {
  const colors = {
    mitdenka: "apricot",
    CellarVoice: "mint",
    appbaua: "lavendel",
  } as const;

  it("AC5/AC12: drei laufende Repos — jeder Reiter trägt einen Punkt in der Farbe seines Repos, mit dem Namen daneben", async () => {
    stubStatus(running({ runs: THREE }));
    render(<WorkerDashboard repoColors={{ ...colors }} />);
    const tabs = await screen.findAllByRole("tab");
    expect(tabs).toHaveLength(3);
    for (const tab of tabs) {
      const name = tab.textContent as keyof typeof colors;
      const dot = tab.querySelector<HTMLElement>(".repo-dot")!;
      expect(dot).not.toBeNull();
      expect(dot.dataset.repoDot).toBe(toneCss(colors[name]));
      expect(tab.style.getPropertyValue("--repo")).toBe(toneCss(colors[name]));
      // Die Farbe steht nie allein: der Name steht im selben Reiter.
      expect(tab).toHaveTextContent(name);
    }
  });

  it("AC6: der Punkt eines laufenden Reiters pulst — bei „Bewegung reduzieren“ steht er still", async () => {
    stubStatus(running({ runs: THREE }));
    render(<WorkerDashboard repoColors={{ ...colors }} />);
    const tabs = await screen.findAllByRole("tab");
    for (const tab of tabs) expect(tab.querySelector(".repo-dot")).not.toBeNull();

    const css = readFileSync(path.join(process.cwd(), "app", "nocturne.css"), "utf8");
    const dotRule = css.slice(css.indexOf(".repo-dot {"), css.indexOf("}", css.indexOf(".repo-dot {")));
    expect(dotRule).toMatch(/animation:\s*wpulse/);
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/^@media \(prefers-reduced-motion: reduce\) \{\s*\.repo-dot \{\s*animation: none;/);
  });

  it("AC7/AC12: genau ein laufendes Repo — keine Reiter, ein Streifen in seiner Farbe links, der Name daneben", async () => {
    stubStatus(running({ runs: [runOf("ischenka", "Requirements", "req-1.md", null)] }));
    const { container } = render(<WorkerDashboard repoColors={{ ischenka: "tuerkis" }} />);
    await screen.findByText(/Requirements × ischenka/);
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    const run = container.querySelector<HTMLElement>('[data-run="ischenka"]')!;
    expect(run.dataset.repoStripe).toBe(toneCss("tuerkis"));
    expect(run.style.borderLeftWidth).toBe("3px");
    expect(run.style.borderLeftStyle).toBe("solid");
    expect(run.style.borderLeftColor).not.toBe("");
    expect(run).toHaveTextContent("ischenka");
  });

  it("AC10: ein neues Repo, das noch niemand eingefärbt hat, hat beim ersten Lauf schon einen Farbpunkt", async () => {
    stubStatus(running({ runs: [...THREE, runOf("frischling", "Bugs", null, null)] }));
    render(<WorkerDashboard repoColors={{ ...colors }} />);
    const tab = await screen.findByRole("tab", { name: "frischling" });
    const dot = tab.querySelector<HTMLElement>(".repo-dot")!;
    expect(dot.dataset.repoDot).toBe(toneCss(defaultRepoColor("frischling")));
  });

  it("die Farbe bewertet nicht: der Status-Chip bleibt in der Akzentfarbe", async () => {
    stubStatus(running({ runs: THREE }));
    render(<WorkerDashboard repoColors={{ ...colors }} />);
    expect(await screen.findByText("läuft")).toHaveStyle({ color: "var(--color-accent-300)" });
  });
});

// req-081: die vier Kennzahlen-Kacheln fallen ersatzlos weg; die Warteliste
// rückt unmittelbar unter die Worker-Statuskarte.
describe("Aktivität ohne Kennzahlen-Kacheln (req-081)", () => {
  // Eine Antwort, wie sie ein noch nicht aktualisierter Server schicken
  // könnte: Auch dann erscheint keine Kachel mehr.
  const withOldTileData = {
    ...IDLE,
    today: { done: 3, errors: 1 },
    activeRepos: 2,
    totalRepos: 3,
    dueTypes: 4,
    lastError: { at: new Date().toISOString(), message: "boom" },
  } as DashboardData & { preview: PreviewRow[] };

  it.each(["Heute", "Aktive Repos", "Fällige Typen", "Letzter Fehler"])(
    "AC1–AC4: keine Kachel „%s“",
    async (label) => {
      stubStatus(withOldTileData);
      render(<WorkerDashboard />);
      expect(await screen.findByText("Nichts geplant")).toBeInTheDocument();
      expect(screen.queryByText(label)).toBeNull();
    },
  );

  it("auch die Zusätze der Kacheln sind weg", async () => {
    stubStatus(withOldTileData);
    render(<WorkerDashboard />);
    await screen.findByText("Nichts geplant");
    expect(screen.queryByText("Kein Fehler bisher")).toBeNull();
    expect(screen.queryByText(/^\d+ Fehler$/)).toBeNull();
    expect(screen.queryByText(/^von \d+$/)).toBeNull();
  });

  it("AC5/AC9: die Warteliste steht unmittelbar unter dem Worker-Status — nichts dazwischen", async () => {
    stubStatus(IDLE);
    render(<WorkerDashboard />);
    const heading = await screen.findByText("Nächste Aktivitäten");
    const statusCard = screen.getByText("Leerlauf — nichts zu tun").closest(".card");
    expect(statusCard).not.toBeNull();
    // Kein leerer Bereich, kein Platzhalter: das Element direkt vor der
    // Überschrift der Warteliste ist die Statuskarte selbst.
    expect(heading.previousElementSibling).toBe(statusCard);
  });
});

// req-081: was neben den Kacheln stand, bleibt unverändert.
describe("Aktivität ohne Kacheln — der Rest bleibt (req-081)", () => {
  const runOf2 = (repo: string, taskType: string, output: string) => ({
    repo,
    taskType,
    md: null,
    output,
    model: "sonnet",
    startedAt: new Date().toISOString(),
  });

  it("AC6: zwei gleichzeitige Läufe — beide Reiter da, mit Live-Ausgabe", async () => {
    stubStatus(
      running({
        currentRepo: "knipsa",
        currentType: "Bugs",
        runs: [runOf2("knipsa", "Bugs", "Ausgabe K"), runOf2("wegfara", "Doku", "Ausgabe W")],
      }),
    );
    render(<WorkerDashboard />);
    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["knipsa", "wegfara"]);
    expect(
      within(screen.getByRole("tabpanel")).getByLabelText("Live-Ausgabe"),
    ).toHaveTextContent("Ausgabe K");
    fireEvent.click(tabs[1]);
    expect(
      within(screen.getByRole("tabpanel")).getByLabelText("Live-Ausgabe"),
    ).toHaveTextContent("Ausgabe W");
  });

  it("AC7: ein pausierter Worker — die Statuszeile zeigt „Pause“", async () => {
    stubStatus({
      ...IDLE,
      phase: "pause",
      pauseUntil: new Date(Date.now() + 3600_000).toISOString(),
    });
    render(<WorkerDashboard />);
    expect(await screen.findByText(/^Pause bis \d\d:\d\d$/)).toBeInTheDocument();
    expect(screen.getByText("Pause")).toBeInTheDocument();
  });
});
