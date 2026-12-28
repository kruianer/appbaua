// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { run } from "./workspace";

// bug-064: Der Worker reichte seine Datenbank-Zugangsdaten an alles weiter, was
// er in einem Ziel-Repo startete. Der Postgres-Treiber dort nimmt PG* von
// selbst — so landeten 46 Mitdenka-Migrationen in appbaua_prod. Gemessen an
// einem echten Prozess, weil der Fehler genau in der Übergabe an `spawn` lag.

/** Startet einen Prozess über run() und liefert die Umgebung, die er sieht. */
async function envOfChild(
  env?: Record<string, string | undefined>,
): Promise<Record<string, string>> {
  const res = await run(
    process.execPath,
    ["-e", "process.stdout.write(JSON.stringify(process.env))"],
    { env },
  );
  expect(res.ok).toBe(true);
  return JSON.parse(res.stdout);
}

const DB_VARS = {
  PGHOST: "db",
  PGPORT: "5432",
  PGUSER: "appbaua",
  PGPASSWORD: "geheim",
  PGDATABASE: "appbaua_prod",
  PGSSLMODE: "disable",
  DATABASE_URL: "postgres://appbaua:geheim@db:5432/appbaua_prod",
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Umgebung der gestarteten Prozesse (bug-064)", () => {
  it("ein gestarteter Prozess sieht weder PG*-Variablen noch DATABASE_URL", async () => {
    for (const [name, value] of Object.entries(DB_VARS)) vi.stubEnv(name, value);

    const seen = await envOfChild({ GIT_CONFIG_COUNT: "0" });

    expect(
      Object.keys(seen).filter((n) => n.startsWith("PG") || n === "DATABASE_URL"),
    ).toEqual([]);
    expect(seen.GIT_CONFIG_COUNT).toBe("0");
  });

  it("der Worker selbst behält seine Zugangsdaten", async () => {
    for (const [name, value] of Object.entries(DB_VARS)) vi.stubEnv(name, value);

    await envOfChild();

    for (const [name, value] of Object.entries(DB_VARS)) {
      expect(process.env[name]).toBe(value);
    }
  });

  it("was die Läufe sonst brauchen, kommt weiter an", async () => {
    const needed = {
      HOME: "/claude-home",
      SYSTEM_INSPECT_URL: "http://health-agent:3101",
      DEV_PROOF_KEY: "nachweis",
      GITHUB_TOKEN: "token",
    };
    for (const [name, value] of Object.entries(needed)) vi.stubEnv(name, value);

    const seen = await envOfChild();

    expect(seen).toMatchObject(needed);
    expect(seen.PATH).toBe(process.env.PATH);
  });
});
