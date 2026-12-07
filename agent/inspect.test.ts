import { describe, it, expect } from "vitest";
import type { ContainerConfig } from "../lib/container-config";
import { clampTail, handleInspect, type InspectDocker } from "./inspect";

// req-055: was der lesende Zugang Claude antwortet.

function fakeDocker(overrides: Partial<InspectDocker> = {}): InspectDocker {
  const refuse = async () => {
    throw new Error("darf am lesenden Zugang nie aufgerufen werden");
  };
  return {
    list: async () => [],
    env: refuse,
    exec: refuse,
    logs: async () => "",
    restart: refuse,
    // req-068: Anhalten und Starten sind Eingriffe — am lesenden Zugang
    // (req-055) gibt es sie nicht, genau wie den Neustart.
    stop: refuse,
    start: refuse,
    stats: refuse,
    config: refuse,
    ...overrides,
  };
}

describe("handleInspect — Meldungen (AC3)", () => {
  it("AC3: gibt die letzten Meldungen eines Dienstes heraus", async () => {
    const docker = fakeDocker({ logs: async (id, tail) => `${id}: ${tail} Zeilen` });
    expect(await handleInspect(docker, { kind: "logs", id: "lgt-prod-app" }, { tail: "20" })).toEqual({
      logs: "lgt-prod-app: 20 Zeilen",
    });
  });

  it("entfernt einen Zugangsschlüssel aus den Meldungen, bevor sie hinausgehen", async () => {
    const docker = fakeDocker({
      logs: async () => "clone https://x-access-token:ghp_abcdefghijklmnopqrstuvwxyz0123@github.com/a/b failed",
    });
    const res = (await handleInspect(docker, { kind: "logs", id: "a" }, { tail: null })) as {
      logs: string;
    };
    expect(res.logs).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123");
    expect(res.logs).toContain("https://***@github.com");
  });

  it("begrenzt die Anzahl immer — auch bei Unsinn", () => {
    expect(clampTail(null)).toBe(500);
    expect(clampTail("100000")).toBe(500);
    expect(clampTail("0")).toBe(1);
    expect(clampTail("abc")).toBe(500);
    expect(clampTail("20")).toBe(20);
  });
});

describe("handleInspect — Abfrage (AC4)", () => {
  const dbEnv: Record<string, string> = { POSTGRES_USER: "lgt", POSTGRES_DB: "lgtdb" };

  it("AC4: führt eine lesende Abfrage im DB-Container aus und nennt den Inhalt", async () => {
    const execs: string[][] = [];
    const docker = fakeDocker({
      env: async (_id, name) => dbEnv[name] ?? null,
      exec: async (_id, cmd) => {
        execs.push(cmd);
        return { exitCode: 0, output: "BEGIN\r\nSET\r\n id | name\r\n----+------\r\n  1 | Eiche\r\n(1 row)\r\n\r\nROLLBACK" };
      },
    });
    const res = await handleInspect(
      docker,
      { kind: "query", id: "lgt-prod-db" },
      { tail: null, body: JSON.stringify({ sql: "SELECT id, name FROM baeume" }) },
    );
    expect(res).toEqual({ database: "lgtdb", output: " id | name\n----+------\n  1 | Eiche\n(1 row)" });
    expect(execs).toHaveLength(1);
    expect(execs[0]).toEqual(expect.arrayContaining(["-U", "lgt", "-d", "lgtdb", "BEGIN READ ONLY", "ROLLBACK"]));
  });

  it("nimmt eine ausdrücklich genannte Datenbank", async () => {
    const docker = fakeDocker({
      env: async (_id, name) => dbEnv[name] ?? null,
      exec: async () => ({ exitCode: 0, output: "x" }),
    });
    const res = (await handleInspect(
      docker,
      { kind: "query", id: "db" },
      { tail: null, body: JSON.stringify({ sql: "SELECT 1", database: "auswertung" }) },
    )) as { database: string };
    expect(res.database).toBe("auswertung");
  });

  it("weist eine ändernde Abfrage ab, BEVOR etwas im Container läuft", async () => {
    let executed = false;
    const docker = fakeDocker({
      env: async () => null,
      exec: async () => {
        executed = true;
        return { exitCode: 0, output: "" };
      },
    });
    await expect(
      handleInspect(docker, { kind: "query", id: "db" }, {
        tail: null,
        body: JSON.stringify({ sql: "SELECT 1; DELETE FROM baeume" }),
      }),
    ).rejects.toThrow(/Abfrage abgewiesen/);
    expect(executed).toBe(false);
  });

  it("weist eine Verbindungsangabe statt eines Datenbanknamens ab", async () => {
    const docker = fakeDocker({ env: async () => null, exec: async () => ({ exitCode: 0, output: "" }) });
    await expect(
      handleInspect(docker, { kind: "query", id: "db" }, {
        tail: null,
        body: JSON.stringify({ sql: "SELECT 1", database: "host=anderer-rechner dbname=x" }),
      }),
    ).rejects.toThrow(/ungültiger Datenbankname/);
  });

  it("meldet einen Fehler der Datenbank als Fehler — mit ihrer Begründung", async () => {
    const docker = fakeDocker({
      env: async () => null,
      exec: async () => ({ exitCode: 1, output: 'ERROR:  relation "gibtsnicht" does not exist' }),
    });
    await expect(
      handleInspect(docker, { kind: "query", id: "db" }, {
        tail: null,
        body: JSON.stringify({ sql: "SELECT * FROM gibtsnicht" }),
      }),
    ).rejects.toThrow(/gibtsnicht/);
  });
});

describe("handleInspect — Speicher (AC5)", () => {
  it("AC5: gibt die Momentaufnahme eines Dienstes heraus", async () => {
    const sample = { memoryBytes: 42, cpuTotalUsage: 1, cpuSystemUsage: 2, onlineCpus: 4 };
    const docker = fakeDocker({ stats: async () => sample });
    expect(await handleInspect(docker, { kind: "stats", id: "a" }, { tail: null })).toEqual(sample);
  });
});

describe("handleInspect — Konfiguration (AC9)", () => {
  const raw: ContainerConfig = {
    name: "lgt-prod-app",
    image: "lgt-prod-app:latest",
    state: "running",
    startedAt: "2026-12-01T03:00:00Z",
    restartCount: 2,
    restartPolicy: "unless-stopped",
    health: "",
    memoryLimitBytes: 0,
    env: {
      NODE_ENV: "production",
      PGHOST: "db",
      PGPASSWORD: "Sup3r+Geheim/=",
      DATABASE_URL: "postgres://lgt:Sup3r@db:5432/lgt",
      OPENAI_API_KEY: "sk-proj-abc",
      CLOUDFLARE_TUNNEL_TOKEN: "eyJhIjoiYWJjIn0",
      WEBHOOK: "https://user:pw@hooks.example.org/x",
    },
    command: ["tunnel", "run", "--token", "eyJhIjoiYWJjIn0", "--password=hunter2"],
    mounts: [{ source: "lgt-prod_db-data", destination: "/var/lib/postgresql/data", readOnly: false }],
    ports: ["3001 -> 3000/tcp"],
  };

  it("AC9: KEIN Passwort und KEIN Zugangsschlüssel verlässt den Agenten", async () => {
    const docker = fakeDocker({ config: async () => raw });
    const res = (await handleInspect(docker, { kind: "config", id: "lgt-prod-app" }, { tail: null })) as ContainerConfig;
    const text = JSON.stringify(res);
    for (const secret of ["Sup3r+Geheim/=", "Sup3r", "sk-proj-abc", "eyJhIjoiYWJjIn0", "hunter2", "user:pw"]) {
      expect(text).not.toContain(secret);
    }
    // Das Harmlose bleibt lesbar — sonst nützt der Blick nichts.
    expect(res.env.NODE_ENV).toBe("production");
    expect(res.env.PGHOST).toBe("db");
    expect(res.env.PGPASSWORD).toBe("***");
    expect(res.command).toEqual(["tunnel", "run", "--token", "***", "--password=***"]);
    expect(res.restartCount).toBe(2);
    expect(res.mounts[0].destination).toBe("/var/lib/postgresql/data");
  });
});
