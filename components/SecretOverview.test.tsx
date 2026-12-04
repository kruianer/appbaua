import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SecretOverview } from "./SecretOverview";
import type { SecretEntry } from "@/lib/secret-inventory";

// Die Übersicht der Geheimnisse aus Sicht des Betreibers (req-056).

let secrets: SecretEntry[];
let overview: unknown;

beforeEach(() => {
  secrets = [
    { app: "appbaua", env: "dev", name: "GITHUB_TOKEN" },
    { app: "appbaua", env: "prod", name: "GITHUB_TOKEN" },
    { app: "lgt", env: "prod", name: "SESSION_SECRET" },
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

  it("ohne Agent sagt die Übersicht, warum sie nichts zeigt", async () => {
    overview = { available: false, reason: "Kein health-agent eingerichtet." };
    render(<SecretOverview />);
    expect(await screen.findByText(/Kein health-agent eingerichtet/)).toBeInTheDocument();
  });
});
