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
      { app: "appbaua", env: "dev", name: "GITHUB_TOKEN", setAt: "2025-06-01T00:00:00.000Z", exact: false },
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
