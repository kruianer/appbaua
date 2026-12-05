import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SecretOverview } from "./SecretOverview";
import type { SecretEntry } from "@/lib/secret-inventory";

// Die Übersicht der Geheimnisse aus Sicht des Betreibers (req-056).

let secrets: SecretEntry[];
let overview: unknown;

beforeEach(() => {
  secrets = [
    { app: "appbaua", env: "dev", name: "GITHUB_TOKEN", setAt: "2026-12-10T12:00:00.000Z", exact: true, sharedWith: [] },
    { app: "appbaua", env: "prod", name: "GITHUB_TOKEN", setAt: "2025-06-01T08:00:00.000Z", exact: false, sharedWith: [] },
    { app: "lgt", env: "prod", name: "SESSION_SECRET", setAt: "2026-11-30T23:30:00.000Z", exact: true, sharedWith: [] },
  ];
  overview = undefined;
  vi.stubGlobal("fetch", async () => ({
    ok: true,
    json: async () => overview ?? { available: true, secrets },
  }));
});

describe("Übersicht der Geheimnisse (req-056)", () => {
  it("AC1: zu jedem Geheimnis stehen Name, App und Umgebung", async () => {
    const { container } = render(<SecretOverview />);
    await screen.findByText(/3 Geheimnisse/);
    for (const s of secrets) {
      const row = container.querySelector<HTMLElement>(`[data-secret="${s.app}|${s.env}|${s.name}"]`);
      expect(row).not.toBeNull();
      expect(row!.textContent).toContain(s.name);
      expect(row!.textContent).toContain(`App ${s.app}`);
      expect(row!.textContent).toContain(`Umgebung ${s.env}`);
    }
    expect(container.querySelector('[data-secret-group="appbaua · dev"]')).not.toBeNull();
    expect(container.querySelector('[data-secret-group="lgt · prod"]')).not.toBeNull();
  });

  it("AC2: zu jedem Geheimnis steht, wann es zuletzt gesetzt wurde", async () => {
    const { container } = render(<SecretOverview />);
    await screen.findByText(/3 Geheimnisse/);
    const setAt = (key: string) =>
      container.querySelector(`[data-secret="${key}"] [data-secret-set-at]`)?.textContent;
    expect(setAt("appbaua|dev|GITHUB_TOKEN")).toBe("zuletzt gesetzt am 10.12.2026");
    // Wechsel nicht beobachtet: nur eine Obergrenze.
    expect(setAt("appbaua|prod|GITHUB_TOKEN")).toBe("zuletzt gesetzt spätestens am 01.06.2025");
    // Deutsche Zeit: 23:30 UTC ist in Berlin schon der nächste Tag.
    expect(setAt("lgt|prod|SESSION_SECRET")).toBe("zuletzt gesetzt am 01.12.2026");
  });

  it("AC7: beim erneuten Öffnen steht das neue Datum eines gewechselten Geheimnisses", async () => {
    const first = render(<SecretOverview />);
    await screen.findByText(/3 Geheimnisse/);
    first.unmount();

    secrets = secrets.map((s) =>
      s.app === "lgt" ? { ...s, setAt: "2026-12-20T09:00:00.000Z", exact: true } : s,
    );
    const { container } = render(<SecretOverview />);
    await screen.findByText(/3 Geheimnisse/);
    expect(
      container.querySelector('[data-secret="lgt|prod|SESSION_SECRET"] [data-secret-set-at]')?.textContent,
    ).toBe("zuletzt gesetzt am 20.12.2026");
  });

  it("AC3: auf der Seite steht kein Wert — auch nicht, wenn die Antwort fälschlich einen enthielte", async () => {
    overview = {
      available: true,
      secrets: secrets.map((s, i) => ({ ...s, value: `wert-${i}-ghp_123` })),
    };
    const { container } = render(<SecretOverview />);
    await screen.findByText(/3 Geheimnisse/);
    expect(container.textContent).not.toMatch(/wert-\d-ghp_123/);
    expect(container.innerHTML).not.toMatch(/wert-\d-ghp_123/);
  });

  it("AC4: ein Geheimnis älter als ein Jahr ist erkennbar — am Eintrag und in der Summe", async () => {
    const now = new Date("2026-12-12T00:00:00.000Z");
    const { container } = render(<SecretOverview now={now} />);
    await screen.findByText(/3 Geheimnisse/);
    const finding = (key: string) =>
      container.querySelector(`[data-secret="${key}"] [data-secret-finding="alt"]`);
    expect(finding("appbaua|prod|GITHUB_TOKEN")?.textContent).toBe("älter als ein Jahr");
    expect(finding("appbaua|dev|GITHUB_TOKEN")).toBeNull();
    expect(finding("lgt|prod|SESSION_SECRET")).toBeNull();
    expect(container.querySelector('[data-secret-summary="alt"]')?.textContent).toBe("1 älter als ein Jahr.");
  });

  it("AC4: ist keines älter als ein Jahr, steht auch kein Hinweis da", async () => {
    const { container } = render(<SecretOverview now={new Date("2026-03-01T00:00:00.000Z")} />);
    await screen.findByText(/3 Geheimnisse/);
    expect(container.querySelector("[data-secret-finding]")).toBeNull();
    expect(container.querySelector("[data-secret-summary]")).toBeNull();
  });

  it("AC5: ein von dev und prod geteilter Wert ist als Befund erkennbar — mit Gegenstück", async () => {
    secrets = secrets.map((s) =>
      s.app === "appbaua"
        ? { ...s, sharedWith: [{ app: "appbaua", env: s.env === "dev" ? "prod" : "dev", name: "GITHUB_TOKEN" }] }
        : s,
    );
    const { container } = render(<SecretOverview now={new Date("2026-12-12T00:00:00.000Z")} />);
    await screen.findByText(/3 Geheimnisse/);
    const finding = (key: string) =>
      container.querySelector(`[data-secret="${key}"] [data-secret-finding="geteilt"]`)?.textContent;
    expect(finding("appbaua|dev|GITHUB_TOKEN")).toBe("gleicher Wert wie appbaua · prod · GITHUB_TOKEN");
    expect(finding("appbaua|prod|GITHUB_TOKEN")).toBe("gleicher Wert wie appbaua · dev · GITHUB_TOKEN");
    expect(finding("lgt|prod|SESSION_SECRET")).toBeUndefined();
    expect(container.querySelector('[data-secret-summary="geteilt"]')?.textContent).toBe(
      "2 mit gleichem Wert in dev und prod.",
    );
  });

  it("AC6: am iPhone nichts seitlich — lange Namen und Befunde brechen um, keine Tabelle", async () => {
    const lang = "EIN_SEHR_LANGER_NAME_OHNE_LEERZEICHEN_FUER_EINEN_ZUGANGSSCHLUESSEL_TOKEN";
    secrets = [
      {
        app: "eine-app-mit-sehr-langem-namen-ohne-leerzeichen",
        env: "dev",
        name: lang,
        setAt: "2020-01-01T00:00:00.000Z",
        exact: false,
        sharedWith: [{ app: "eine-app-mit-sehr-langem-namen-ohne-leerzeichen", env: "prod", name: lang }],
      },
    ];
    const { container } = render(<SecretOverview now={new Date("2026-12-12T00:00:00.000Z")} />);
    await screen.findByText(/1 Geheimnisse/);
    expect(container.querySelector("table")).toBeNull();
    const row = container.querySelector<HTMLElement>("[data-secret]")!;
    expect(row.style.flexDirection).toBe("column");
    expect(row.style.minWidth).toBe("0");
    for (const sel of ["[data-secret-name]", "[data-secret-origin]", '[data-secret-finding="alt"]', '[data-secret-finding="geteilt"]']) {
      expect(row.querySelector<HTMLElement>(sel)!.style.overflowWrap).toBe("anywhere");
    }
    expect(row.querySelector<HTMLElement>('[data-secret-finding="geteilt"]')!.style.maxWidth).toBe("100%");
    const group = container.querySelector<HTMLElement>("[data-secret-group]")!;
    expect(group.firstElementChild instanceof HTMLElement && group.firstElementChild.style.overflowWrap).toBe("anywhere");
  });

  it("ohne Agent sagt die Übersicht, warum sie nichts zeigt", async () => {
    overview = { available: false, reason: "Kein health-agent eingerichtet." };
    render(<SecretOverview />);
    expect(await screen.findByText(/Kein health-agent eingerichtet/)).toBeInTheDocument();
  });
});
