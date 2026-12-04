import { mkdtempSync, utimesSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";
import type { SecretSource } from "../lib/secret-inventory";
import { type SecretsDeps, envFileChangedAt, fileLedgerStore, handleSecrets, memoryLedgerStore } from "./secrets";

// Was der health-agent auf GET /secrets hinausgibt (req-056).

const NOW = new Date("2026-12-04T10:00:00.000Z");

function deps(sources: () => SecretSource[], overrides: Partial<SecretsDeps> = {}): SecretsDeps {
  return {
    scan: async () => sources(),
    store: memoryLedgerStore(),
    now: () => NOW,
    fileChangedAt: () => null,
    ...overrides,
  };
}

const appDev = (value: string, extra: Partial<SecretSource> = {}): SecretSource => ({
  project: "appbaua-dev",
  container: "appbaua-dev-app-1",
  env: { GITHUB_TOKEN: value },
  ...extra,
});

describe("handleSecrets", () => {
  it("AC1/AC2: nennt je Geheimnis App, Umgebung, Namen und wann es zuletzt gesetzt wurde", async () => {
    const res = await handleSecrets(
      deps(() => [appDev("ghp_geheim123", { envFile: "/home/k/appbaua-env/dev.env" })], {
        fileChangedAt: (f) => (f === "/home/k/appbaua-env/dev.env" ? "2025-06-01T00:00:00.000Z" : null),
      }),
    );
    expect(res.secrets).toEqual([
      {
        app: "appbaua",
        env: "dev",
        name: "GITHUB_TOKEN",
        setAt: "2025-06-01T00:00:00.000Z",
        exact: false,
        sharedWith: [],
      },
    ]);
  });

  it("AC7: nach dem Wechsel und Neu-Ausrollen steht beim nächsten Öffnen das neue Datum", async () => {
    let value = "ghp_alt";
    let createdAt = "2026-11-01T00:00:00.000Z";
    let now = NOW;
    const d = deps(() => [appDev(value, { createdAt })], { now: () => now });
    const before = await handleSecrets(d);
    expect(before.secrets[0].setAt).toBe(NOW.toISOString());

    value = "ghp_neu";
    createdAt = "2026-12-10T12:00:00.000Z";
    now = new Date("2026-12-11T00:00:00.000Z");
    const after = await handleSecrets(d);
    expect(after.secrets[0]).toMatchObject({ setAt: "2026-12-10T12:00:00.000Z", exact: true });
  });

  it("AC3: in der Antwort steht kein Wert und kein Abdruck — nur die bekannten Felder", async () => {
    const values = ["ghp_wert_dev_123", "pg-passwort-prod", "sk-ant-xyz987"];
    const res = await handleSecrets(
      deps((): SecretSource[] => [
        { project: "appbaua-dev", container: "a", env: { GITHUB_TOKEN: values[0], APP_ORIGIN: "https://dev" } },
        { project: "appbaua-prod", container: "b", env: { PGPASSWORD: values[1], ANTHROPIC_API_KEY: values[2] } },
      ]),
    );
    const body = JSON.stringify(res);
    for (const v of values) expect(body).not.toContain(v);
    for (const s of res.secrets) {
      expect(Object.keys(s).sort()).toEqual(["app", "env", "exact", "name", "setAt", "sharedWith"]);
    }
  });

  it("AC5: ein Wert, den dev und prod teilen, ist ein Befund — ohne den Wert zu nennen", async () => {
    const res = await handleSecrets(
      deps((): SecretSource[] => [
        { project: "appbaua-dev", container: "a", env: { GITHUB_TOKEN: "ghp_gleich", PGPASSWORD: "dev-pw" } },
        { project: "appbaua-prod", container: "b", env: { GITHUB_TOKEN: "ghp_gleich", PGPASSWORD: "prod-pw" } },
      ]),
    );
    const byKey = Object.fromEntries(res.secrets.map((s) => [`${s.env}|${s.name}`, s.sharedWith]));
    expect(byKey["dev|GITHUB_TOKEN"]).toEqual([{ app: "appbaua", env: "prod", name: "GITHUB_TOKEN" }]);
    expect(byKey["prod|GITHUB_TOKEN"]).toEqual([{ app: "appbaua", env: "dev", name: "GITHUB_TOKEN" }]);
    expect(byKey["dev|PGPASSWORD"]).toEqual([]);
    expect(byKey["prod|PGPASSWORD"]).toEqual([]);
    expect(JSON.stringify(res)).not.toContain("ghp_gleich");
  });

  it("gleichzeitige Aufrufe überschreiben das Merkbuch nicht gegeneinander", async () => {
    const d = deps(() => [appDev("x")]);
    const [a, b] = await Promise.all([handleSecrets(d), handleSecrets(d)]);
    expect(a.secrets[0].setAt).toBe(b.secrets[0].setAt);
  });
});

describe("Merkbuch als Datei", () => {
  it("übersteht einen Neustart des Agenten und ist nur für ihn lesbar", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "ledger-")), "sub", "secrets.json");
    let now = NOW;
    await handleSecrets(deps(() => [appDev("ghp_a")], { store: fileLedgerStore(file), now: () => now }));
    now = new Date("2027-01-01T00:00:00.000Z");
    // Neuer Store = neuer Prozess, gleiche Datei.
    const res = await handleSecrets(deps(() => [appDev("ghp_a")], { store: fileLedgerStore(file), now: () => now }));
    expect(res.secrets[0].setAt).toBe(NOW.toISOString());
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, "utf8")).not.toContain("ghp_a");
  });
});

describe("envFileChangedAt", () => {
  it("liest das Änderungsdatum der env-Datei unter dem Host-Verzeichnis", () => {
    const root = mkdtempSync(path.join(tmpdir(), "host-"));
    const file = path.join(root, "app-env-dev.env");
    writeFileSync(file, "X_TOKEN=1\n");
    const at = new Date("2025-02-03T04:05:06.000Z");
    utimesSync(file, at, at);
    expect(envFileChangedAt(root, "/app-env-dev.env")).toBe(at.toISOString());
  });

  it("ohne Datei, ohne Pfad oder ohne Host-Verzeichnis gibt es kein Datum", () => {
    expect(envFileChangedAt("/gibt/es/nicht", "/x.env")).toBeNull();
    expect(envFileChangedAt("", "/x.env")).toBeNull();
    expect(envFileChangedAt("/", null)).toBeNull();
  });
});
