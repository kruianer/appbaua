import { describe, it, expect } from "vitest";
import {
  checkResponds,
  createInspectClient,
  formatServices,
  formatUsage,
  runSystemLook,
  systemLookUrl,
  SYSTEM_LOOK_HINT,
  TABLES_SQL,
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
    stats: async () => ({ memoryBytes: 0, cpuTotalUsage: 0, cpuSystemUsage: 0, onlineCpus: 1 }),
    config: async () => {
      throw new Error("keine Konfiguration im Test");
    },
    query: async (_s, _sql, database) => ({ database: database ?? "app", output: "" }),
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

describe("systemblick abfrage / tabellen (req-055 AC4)", () => {
  it("AC4: nennt den Inhalt einer Tabelle einer überwachten App", async () => {
    const asked: { service: string; sql: string; database?: string }[] = [];
    const client = fakeClient({
      query: async (service, sql, database) => {
        asked.push({ service, sql, database });
        return {
          database: "lgt",
          output: " id | name\n----+------\n  1 | Eiche\n(1 row)",
        };
      },
    });
    const res = await runSystemLook(
      ["abfrage", "lgt-prod-db", "SELECT id, name FROM baeume LIMIT 5;"],
      { client },
    );
    expect(res.code).toBe(0);
    expect(res.output).toBe("lgt-prod-db / lgt:\n id | name\n----+------\n  1 | Eiche\n(1 row)");
    // Das abschließende Semikolon ist weg, sonst unverändert.
    expect(asked).toEqual([
      { service: "lgt-prod-db", sql: "SELECT id, name FROM baeume LIMIT 5", database: undefined },
    ]);
  });

  it("nimmt eine abweichende Datenbank mit --datenbank", async () => {
    let db: string | undefined;
    const client = fakeClient({
      query: async (_s, _sql, database) => {
        db = database;
        return { database: database ?? "", output: "x" };
      },
    });
    await runSystemLook(["abfrage", "lgt-prod-db", "--datenbank", "auswertung", "SELECT 1"], {
      client,
    });
    expect(db).toBe("auswertung");
  });

  it("tabellen: zeigt, welche Tabellen es gibt", async () => {
    let seenSql = "";
    const client = fakeClient({
      query: async (_s, sql) => {
        seenSql = sql;
        return { database: "lgt", output: "public | baeume" };
      },
    });
    const res = await runSystemLook(["tabellen", "lgt-prod-db"], { client });
    expect(res.code).toBe(0);
    expect(res.output).toContain("public | baeume");
    expect(seenSql).toBe(TABLES_SQL);
  });

  it("eine ändernde Abfrage wird schon hier abgewiesen und erreicht den Agenten nicht", async () => {
    let called = false;
    const client = fakeClient({
      query: async () => {
        called = true;
        return { database: "", output: "" };
      },
    });
    const res = await runSystemLook(["abfrage", "lgt-prod-db", "DELETE FROM baeume"], { client });
    expect(res.code).toBe(1);
    expect(res.output).toMatch(/^Abfrage abgewiesen: nur lesende Abfragen/);
    expect(called).toBe(false);
  });

  it("weist einen unvollständigen Aufruf ab", async () => {
    expect((await runSystemLook(["abfrage", "lgt-prod-db"], { client: fakeClient() })).code).toBe(2);
    expect((await runSystemLook(["tabellen"], { client: fakeClient() })).code).toBe(2);
  });

  it("der Client schickt die Abfrage als POST an /containers/<dienst>/query", async () => {
    const seen: { url: string; method?: string; body?: string }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen.push({ url, method: init?.method, body: init?.body as string });
      return new Response(JSON.stringify({ database: "lgt", output: "1" }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = createInspectClient("http://health-agent:3101", fetchImpl);
    expect(await client.query("lgt-prod-db", "SELECT 1")).toEqual({ database: "lgt", output: "1" });
    expect(seen).toEqual([
      {
        url: "http://health-agent:3101/containers/lgt-prod-db/query",
        method: "POST",
        body: JSON.stringify({ sql: "SELECT 1" }),
      },
    ]);
  });
});

describe("systemblick speicher (req-055 AC5)", () => {
  const MB = 1024 * 1024;
  // Zwei Messungen je Dienst: erst die erste Runde, dann die zweite.
  function sampling(perService: Record<string, { mem: number; cpu: [number, number] }>) {
    const round: Record<string, number> = {};
    return fakeClient({
      stats: async (name) => {
        const spec = perService[name];
        if (!spec) throw new Error("not running");
        const i = round[name] ?? 0;
        round[name] = i + 1;
        return {
          memoryBytes: spec.mem,
          cpuTotalUsage: spec.cpu[i],
          cpuSystemUsage: i === 0 ? 1_000 : 2_000,
          onlineCpus: 2,
        };
      },
    });
  }

  it("AC5: erfährt, wie viel Speicher die laufenden Dienste verbrauchen — größter zuerst", async () => {
    const client = sampling({
      "lgt-prod-app": { mem: 300 * MB, cpu: [0, 100] },
      "lgt-prod-db": { mem: 1200 * MB, cpu: [0, 50] },
    });
    const slept: number[] = [];
    const res = await runSystemLook(["speicher"], {
      client,
      sleep: async (ms) => {
        slept.push(ms);
      },
    });
    expect(res.code).toBe(0);
    const lines = res.output.split("\n");
    expect(lines[0]).toBe("Speicher der Dienste, zusammen 1500 MB:");
    expect(lines[1]).toMatch(/^lgt-prod-db\s+1200 MB\s+CPU 10\.0 %$/);
    expect(lines[2]).toMatch(/^lgt-prod-app\s+300 MB\s+CPU 20\.0 %$/);
    // Der beendete Dienst (knipsa-dev-app) wird gar nicht erst gemessen.
    expect(res.output).not.toContain("knipsa-dev-app");
    // Zwei Messungen im Abstand — eine allein ergibt keine CPU-Last.
    expect(slept).toEqual([1000]);
  });

  it("misst auf Wunsch nur einen Dienst", async () => {
    const client = sampling({ "lgt-prod-db": { mem: 64 * MB, cpu: [0, 0] } });
    const res = await runSystemLook(["speicher", "lgt-prod-db"], { client, sleep: async () => {} });
    expect(res.output).toContain("lgt-prod-db");
    expect(res.output).toContain("64 MB");
    expect(res.output).not.toContain("lgt-prod-app");
  });

  it("nennt Dienste, die sich nicht messen ließen, statt sie zu verschweigen", () => {
    expect(formatUsage([{ name: "a", memoryBytes: MB, cpuPercent: null }], ["b"])).toBe(
      "Speicher der Dienste, zusammen 1 MB:\na      1 MB  CPU ?\nnicht messbar: b",
    );
  });

  it("ein einzelner Dienst, der nicht messbar ist, ist ein Fehler", async () => {
    const res = await runSystemLook(["speicher", "weg"], { client: sampling({}), sleep: async () => {} });
    expect(res.code).toBe(1);
    expect(res.output).toMatch(/weg: nicht messbar/);
  });
});

describe("systemblick erreichbar (req-055 AC6)", () => {
  function clock(...times: number[]) {
    let i = 0;
    return () => times[Math.min(i++, times.length - 1)];
  }

  it("AC6: erfährt, dass eine App antwortet — und wie schnell", async () => {
    const seen: { url: string; method?: string }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen.push({ url, method: init?.method });
      return new Response("<html>", { status: 200, statusText: "OK" });
    }) as unknown as typeof fetch;
    const res = await runSystemLook(["erreichbar", "https://lgt.example.org"], {
      client: null,
      fetchImpl,
      now: clock(1000, 1240),
    });
    expect(res.code).toBe(0);
    expect(res.output).toBe("https://lgt.example.org/ antwortet: HTTP 200 OK nach 240 ms");
    // Nur abrufen — nichts schicken.
    expect(seen).toEqual([{ url: "https://lgt.example.org/", method: "GET" }]);
  });

  it("AC6: erfährt, dass eine App NICHT antwortet, mit Grund", async () => {
    const fetchImpl = (async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    }) as unknown as typeof fetch;
    const res = await checkResponds("https://lgt.example.org", { fetchImpl, now: clock(0, 15) });
    expect(res.code).toBe(1);
    expect(res.output).toBe(
      "https://lgt.example.org/ antwortet NICHT: fetch failed (ECONNREFUSED) (nach 15 ms)",
    );
  });

  it("unterscheidet 'antwortet mit Fehler' (z.B. 502 vom Tunnel) von 'antwortet nicht'", async () => {
    const fetchImpl = (async () => new Response("bad gateway", { status: 502 })) as unknown as typeof fetch;
    const res = await checkResponds("lgt.example.org", { fetchImpl, now: clock(0, 5) });
    expect(res.code).toBe(1);
    expect(res.output).toMatch(/^https:\/\/lgt\.example\.org\/ antwortet, aber mit Fehler: HTTP 502/);
  });

  it("braucht keinen Zugang zum Überwachungsdienst", async () => {
    const fetchImpl = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    const res = await runSystemLook(["erreichbar", "http://app:3000"], { client: null, fetchImpl });
    expect(res.code).toBe(0);
  });

  it("weist andere Protokolle und fehlende Adressen ab", async () => {
    expect((await checkResponds("file:///etc/passwd")).code).toBe(2);
    expect((await runSystemLook(["erreichbar"], { client: null })).code).toBe(2);
  });
});

describe("systemblick — AC8: es sieht nach, es greift nicht ein", () => {
  it.each(["neustart", "restart", "stoppen", "ausfuehren", "exec", "schreiben"])(
    "%s gibt es nicht — und der Überwachungsdienst wird gar nicht erst gefragt",
    async (command) => {
      let asked = false;
      const touch = async () => {
        asked = true;
        throw new Error("darf nicht passieren");
      };
      const client: InspectClient = { list: touch, logs: touch, stats: touch, config: touch, query: touch };
      const res = await runSystemLook([command, "lgt-prod-app"], { client });
      expect(res.code).toBe(2);
      expect(asked).toBe(false);
    },
  );

  it("das Werkzeug kennt nur Auskünfte — kein Aufruf am Client ändert etwas", () => {
    // Die Schnittstelle selbst ist die Grenze: nur Auskünfte.
    const client: InspectClient = createInspectClient("http://x");
    expect(Object.keys(client).sort()).toEqual(["config", "list", "logs", "query", "stats"]);
  });
});

describe("systemblick konfiguration (req-055 AC9)", () => {
  it("AC9: zeigt die Konfiguration — ohne Passwort und Zugangsschlüssel, selbst wenn der Agent sie schickte", async () => {
    const client = fakeClient({
      config: async () => ({
        name: "knipsa-prod-app",
        image: "knipsa:latest",
        state: "running",
        startedAt: "2026-12-01T03:00:00Z",
        restartCount: 0,
        restartPolicy: "unless-stopped",
        health: "healthy",
        memoryLimitBytes: 512 * 1024 * 1024,
        env: { NODE_ENV: "production", POSTGRES_PASSWORD: "geheim123", GITHUB_TOKEN: "ghp_abcdefghijklmnopqrstuvwxyz0123" },
        command: ["node", "server.js"],
        mounts: [{ source: "/srv/fotos", destination: "/data", readOnly: true }],
        ports: [],
      }),
    });
    const res = await runSystemLook(["konfiguration", "knipsa-prod-app"], { client });
    expect(res.code).toBe(0);
    expect(res.output).not.toContain("geheim123");
    expect(res.output).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123");
    expect(res.output).toContain("POSTGRES_PASSWORD=***");
    expect(res.output).toContain("NODE_ENV=production");
    expect(res.output).toContain("/srv/fotos -> /data (nur lesend)");
    expect(res.output).toContain("Speichergrenze: 512 MB");
    expect(res.output).toContain("running (healthy)");
  });

  it("weist einen fehlenden Dienst ab", async () => {
    expect((await runSystemLook(["konfiguration"], { client: fakeClient() })).code).toBe(2);
  });
});
