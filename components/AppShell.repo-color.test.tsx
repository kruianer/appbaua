import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppShell } from "./AppShell";
import { defaultTaskTypes } from "@/lib/task-types";
import type { Repo } from "@/lib/repos";
import { toneCss } from "@/lib/repo-color";

// req-078 AC3: einen anderen Ton wählen und speichern — die Aktivität zeigt
// ihn, ohne dass die Seite neu geladen wird.

const repos: Repo[] = [
  { id: "r1", name: "ischenka", url: "github.com/kruianer/ischenka", active: true, model: "sonnet", monitored: false, color: "tuerkis" },
  { id: "r2", name: "uftischa", url: "github.com/kruianer/uftischa", active: true, model: "sonnet", monitored: false, color: "rosa" },
];

const run = (repo: string) => ({
  repo,
  taskType: "Requirements",
  md: null,
  output: null,
  model: "sonnet",
  startedAt: new Date().toISOString(),
});

const status = {
  phase: "running",
  currentRepo: "ischenka",
  currentType: "Requirements",
  currentMd: null,
  currentOutput: null,
  currentModel: null,
  stepStartedAt: new Date().toISOString(),
  pauseUntil: null,
  pauseReason: null,
  today: { done: 0, errors: 0 },
  activeRepos: 2,
  totalRepos: 2,
  dueTypes: 0,
  lastError: null,
  preview: [],
  runs: [run("ischenka"), run("uftischa")],
};

let serverRepos: Repo[];
let colorCalls: { id: string; color: string }[];

function json(data: unknown) {
  return { ok: true, json: async () => data };
}

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 390 });
  window.localStorage.clear();
  serverRepos = repos.map((r) => ({ ...r }));
  colorCalls = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    // Mirrors PATCH /api/repos/:id/color (req-078).
    const m = /^\/api\/repos\/([^/]+)\/color$/.exec(url);
    if (m && init?.method === "PATCH") {
      const { color } = JSON.parse(String(init.body));
      colorCalls.push({ id: m[1], color });
      serverRepos = serverRepos.map((r) => (r.id === m[1] ? { ...r, color } : r));
      return json({ repos: serverRepos });
    }
    if (url.startsWith("/api/worker-status")) return json(status);
    if (url.startsWith("/api/run-log")) return json({ entries: [], total: 0, page: 0, hasMore: false });
    if (url === "/api/chat/unread") return json({ repoIds: [] });
    return json({});
  });
});

async function openSettingsOf(user: ReturnType<typeof userEvent.setup>, name: string) {
  const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
  await user.click(within(nav).getByRole("button", { name: "Repos" }));
  const toggle = screen
    .getAllByRole("button")
    .find((b) => b.hasAttribute("aria-expanded") && b.textContent?.includes(name))!;
  await user.click(toggle);
}

function dotOf(name: string) {
  return screen.getByRole("tab", { name }).querySelector<HTMLElement>(".repo-dot")!;
}

describe("Farbe wählen wirkt sofort in der Aktivität (req-078)", () => {
  it("AC3: ischenka von Türkis auf Koralle — der Punkt in der Aktivität ist Koralle, ohne Neuladen", async () => {
    const user = userEvent.setup();
    render(
      <AppShell initialRepos={repos} initialTaskTypes={defaultTaskTypes()} initialWorkerEnabled />,
    );
    await screen.findByRole("tab", { name: "ischenka" });
    expect(dotOf("ischenka").dataset.repoDot).toBe(toneCss("tuerkis"));

    await openSettingsOf(user, "ischenka");
    await user.selectOptions(screen.getByLabelText("ischenka: Farbe"), "Koralle");
    expect(colorCalls).toEqual([{ id: "r1", color: "koralle" }]);

    const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
    await user.click(within(nav).getByRole("button", { name: "Aktivität" }));
    await screen.findByRole("tab", { name: "ischenka" });
    expect(dotOf("ischenka").dataset.repoDot).toBe(toneCss("koralle"));
    expect(dotOf("uftischa").dataset.repoDot).toBe(toneCss("rosa"));
  });

  it("AC4: uftischa bekommt denselben Ton wie ischenka — gespeichert, ohne Warnung", async () => {
    const user = userEvent.setup();
    render(
      <AppShell initialRepos={repos} initialTaskTypes={defaultTaskTypes()} initialWorkerEnabled />,
    );
    await openSettingsOf(user, "uftischa");
    await user.selectOptions(screen.getByLabelText("uftischa: Farbe"), "Türkis");
    expect(colorCalls).toEqual([{ id: "r2", color: "tuerkis" }]);
    expect(serverRepos.map((r) => r.color)).toEqual(["tuerkis", "tuerkis"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/bereits|schon vergeben|Warnung/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText<HTMLSelectElement>("uftischa: Farbe").value).toBe("tuerkis");
  });
});
