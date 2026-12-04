import { describe, it, expect } from "vitest";
import { readSecretOverview } from "./secret-overview-service";

// Wie die App die Übersicht der Geheimnisse beim health-agent abholt (req-056).

function agentReturning(body: unknown, status = 200) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

describe("readSecretOverview", () => {
  it("AC1: fragt den Steuerungs-Port mit dem Schlüssel der App und liefert Name, App, Umgebung", async () => {
    const { fetchImpl, calls } = agentReturning({
      secrets: [{ app: "appbaua", env: "prod", name: "GITHUB_TOKEN", setAt: "2025-01-02T00:00:00.000Z", exact: false }],
    });
    const overview = await readSecretOverview({
      agentUrl: "http://health-agent:3100/",
      agentKey: () => "k1",
      fetchImpl,
    });
    expect(calls[0].url).toBe("http://health-agent:3100/secrets");
    expect(calls[0].headers["x-agent-key"]).toBe("k1");
    expect(overview).toEqual({
      available: true,
      secrets: [
        { app: "appbaua", env: "prod", name: "GITHUB_TOKEN", setAt: "2025-01-02T00:00:00.000Z", exact: false, sharedWith: [] },
      ],
    });
  });

  it("ohne Agent (lokale Entwicklung) ist die Übersicht nicht verfügbar — mit Grund", async () => {
    const overview = await readSecretOverview({ agentUrl: "", agentKey: () => null, fetchImpl: fetch });
    expect(overview.available).toBe(false);
  });

  it("ein Agent, der nicht antwortet, wird gemeldet statt geworfen", async () => {
    const overview = await readSecretOverview({
      agentUrl: "http://health-agent:3100",
      agentKey: () => null,
      fetchImpl: (async () => {
        throw new Error("ECONNREFUSED");
      }) as unknown as typeof fetch,
    });
    expect(overview).toMatchObject({ available: false });
    expect(!overview.available && overview.reason).toMatch(/ECONNREFUSED/);
  });

  it("AC3: schickt der Agent mehr mit (etwa einen Wert), kommt es nicht weiter", async () => {
    const { fetchImpl } = agentReturning({
      secrets: [
        {
          app: "a",
          env: "dev",
          name: "X_TOKEN",
          setAt: "2025-01-02T00:00:00.000Z",
          exact: false,
          value: "ghp_durchgerutscht",
          fp: "abc",
        },
      ],
    });
    const overview = await readSecretOverview({ agentUrl: "http://x", agentKey: () => null, fetchImpl });
    expect(JSON.stringify(overview)).not.toContain("ghp_durchgerutscht");
    expect(JSON.stringify(overview)).not.toContain('"fp"');
  });

  it("AC5: reicht den Befund \"geteilt\" mit Gegenstück durch", async () => {
    const { fetchImpl } = agentReturning({
      secrets: [
        {
          app: "a",
          env: "dev",
          name: "X_TOKEN",
          setAt: "2025-01-02T00:00:00.000Z",
          exact: true,
          sharedWith: [{ app: "a", env: "prod", name: "X_TOKEN", value: "nicht weiter" }, "kaputt"],
        },
      ],
    });
    const overview = await readSecretOverview({ agentUrl: "http://x", agentKey: () => null, fetchImpl });
    expect(overview.available && overview.secrets[0].sharedWith).toEqual([{ app: "a", env: "prod", name: "X_TOKEN" }]);
  });

  it("verwirft Einträge mit unbekannter Umgebung", async () => {
    const { fetchImpl } = agentReturning({
      secrets: [
        { app: "a", env: "staging", name: "X_TOKEN", setAt: "2025-01-02T00:00:00.000Z", exact: true },
        { app: "a", env: "dev", name: "Y_TOKEN", setAt: "2025-01-02T00:00:00.000Z", exact: true },
      ],
    });
    const overview = await readSecretOverview({ agentUrl: "http://x", agentKey: () => null, fetchImpl });
    expect(overview.available && overview.secrets.map((s) => s.name)).toEqual(["Y_TOKEN"]);
  });
});
