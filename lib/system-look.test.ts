import { describe, it, expect } from "vitest";
import {
  createInspectClient,
  formatServices,
  runSystemLook,
  systemLookUrl,
  SYSTEM_LOOK_HINT,
  type InspectClient,
} from "./system-look";
import type { DockerContainer } from "./health";

// req-055: Claude sieht — im Worker wie im Chat — nach, wie es dem laufenden
// System geht. Ausschließlich über den lesenden Zugang des health-agent.

const CONTAINERS: DockerContainer[] = [
  { id: "1", name: "lgt-prod-app", state: "running", status: "Up 3 days", project: "lgt-prod" },
  { id: "2", name: "lgt-prod-db", state: "running", status: "Up 3 days", project: "lgt-prod" },
  { id: "3", name: "knipsa-dev-app", state: "exited", status: "Exited (1) 2 hours ago", project: "knipsa-dev" },
];

function fakeClient(overrides: Partial<InspectClient> = {}): InspectClient {
  return {
    list: async () => CONTAINERS,
    logs: async () => "",
    ...overrides,
  };
}

describe("systemblick dienste (req-055 AC1)", () => {
  it("AC1: der Worker stellt fest, welche Dienste laufen — und welche nicht", async () => {
    const res = await runSystemLook(["dienste"], { client: fakeClient() });
    expect(res.code).toBe(0);
    expect(res.output).toContain("2 von 3 Diensten laufen");
    expect(res.output).toMatch(/lgt-prod-app\s+running\s+Up 3 days\s+\[lgt-prod\]/);
    expect(res.output).toMatch(/knipsa-dev-app\s+exited\s+Exited \(1\) 2 hours ago/);
  });

  it("sagt es, wenn es keinen Dienst gibt", () => {
    expect(formatServices([])).toBe("keine Dienste gefunden");
  });

  it("ohne eingerichteten Zugang: eine klare Meldung statt eines Absturzes", async () => {
    const res = await runSystemLook(["dienste"], { client: null });
    expect(res.code).toBe(1);
    expect(res.output).toMatch(/SYSTEM_INSPECT_URL/);
  });

  it("ist der Überwachungsdienst nicht erreichbar, sagt es das — und wirft nicht", async () => {
    const res = await runSystemLook(["dienste"], {
      client: fakeClient({
        list: async () => {
          throw new Error("fetch failed");
        },
      }),
    });
    expect(res.code).toBe(1);
    expect(res.output).toBe("Überwachungsdienst: fetch failed");
  });

  it("nennt ohne Argument oder mit 'hilfe' die Auskünfte", async () => {
    expect((await runSystemLook([], { client: null })).output).toContain("dienste");
    const help = await runSystemLook(["hilfe"], { client: null });
    expect(help.code).toBe(0);
    expect(help.output).toContain("nur lesend");
  });

  it("weist eine unbekannte Auskunft ab", async () => {
    const res = await runSystemLook(["neustart", "lgt-prod-app"], { client: fakeClient() });
    expect(res.code).toBe(2);
    expect(res.output).toContain("Unbekannte Auskunft: neustart");
  });
});

describe("createInspectClient — spricht nur mit dem lesenden Zugang", () => {
  it("fragt GET /containers an der eingerichteten Adresse", async () => {
    const seen: { url: string; method?: string }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen.push({ url, method: init?.method });
      return new Response(JSON.stringify({ containers: CONTAINERS }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = createInspectClient("http://health-agent:3101/", fetchImpl);
    expect(await client.list()).toEqual(CONTAINERS);
    expect(seen).toEqual([{ url: "http://health-agent:3101/containers", method: undefined }]);
  });

  it("reicht die Begründung des Agenten bei einer Ablehnung weiter", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: "nicht erlaubt" }), {
        status: 400,
      })) as unknown as typeof fetch;
    await expect(createInspectClient("http://x", fetchImpl).list()).rejects.toThrow(
      "nicht erlaubt",
    );
  });
});

describe("Hinweis an Claude (req-055)", () => {
  it("gibt es nur, wenn ein lesender Zugang eingerichtet ist", () => {
    expect(systemLookUrl({})).toBeNull();
    expect(systemLookUrl({ SYSTEM_INSPECT_URL: "  " })).toBeNull();
    expect(systemLookUrl({ SYSTEM_INSPECT_URL: "http://health-agent:3101" })).toBe(
      "http://health-agent:3101",
    );
  });

  it("nennt das Kommando und dass es nur lesend ist", () => {
    expect(SYSTEM_LOOK_HINT).toContain("systemblick");
    expect(SYSTEM_LOOK_HINT).toMatch(/rein\s+lesend/);
  });
});

describe("systemblick meldungen (req-055 AC3)", () => {
  it("AC3: liest die letzten Meldungen eines auffälligen Dienstes", async () => {
    const asked: { service: string; tail: number }[] = [];
    const client = fakeClient({
      logs: async (service, tail) => {
        asked.push({ service, tail });
        return "ERROR: ENOSPC: no space left on device\n";
      },
    });
    const res = await runSystemLook(["meldungen", "lgt-prod-app", "20"], { client });
    expect(res.code).toBe(0);
    expect(res.output).toBe("ERROR: ENOSPC: no space left on device");
    expect(asked).toEqual([{ service: "lgt-prod-app", tail: 20 }]);
  });

  it("liest ohne Angabe 100 Zeilen und nie mehr als 500", async () => {
    const tails: number[] = [];
    const client = fakeClient({
      logs: async (_s, tail) => {
        tails.push(tail);
        return "x";
      },
    });
    await runSystemLook(["meldungen", "a"], { client });
    await runSystemLook(["meldungen", "a", "100000"], { client });
    expect(tails).toEqual([100, 500]);
  });

  it("weist einen fehlenden Dienst oder eine unsinnige Anzahl ab", async () => {
    expect((await runSystemLook(["meldungen"], { client: fakeClient() })).code).toBe(2);
    expect((await runSystemLook(["meldungen", "a", "-3"], { client: fakeClient() })).code).toBe(2);
    expect((await runSystemLook(["meldungen", "a", "viele"], { client: fakeClient() })).code).toBe(2);
  });

  it("sagt es, wenn ein Dienst nichts gemeldet hat", async () => {
    const res = await runSystemLook(["meldungen", "stumm"], {
      client: fakeClient({ logs: async () => "" }),
    });
    expect(res.output).toBe("stumm hat keine Meldungen geschrieben");
  });

  it("der Client fragt GET /containers/<dienst>/logs am lesenden Zugang", async () => {
    let seen = "";
    const fetchImpl = (async (url: string) => {
      seen = url;
      return new Response(JSON.stringify({ logs: "zeile" }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = createInspectClient("http://health-agent:3101", fetchImpl);
    expect(await client.logs("lgt-prod-app", 20)).toBe("zeile");
    expect(seen).toBe("http://health-agent:3101/containers/lgt-prod-app/logs?tail=20");
  });
});
