import { describe, it, expect } from "vitest";
import {
  type SecretId,
  type SecretSource,
  collectSecrets,
  describeSetAt,
  findShared,
  isInventorySecret,
  isOlderThanAYear,
} from "./secret-inventory";

// Welche Geheimnisse die Übersicht kennt (req-056) — ohne Docker, aus den
// Umgebungen, die der health-agent einsammelt.

const source = (project: string, container: string, env: Record<string, string>): SecretSource => ({
  project,
  container,
  env,
});

const ids = (xs: SecretId[]): SecretId[] => xs.map(({ app, env, name }) => ({ app, env, name }));

describe("isInventorySecret", () => {
  it("erkennt die vier Wörter der Zählung", () => {
    for (const name of ["GITHUB_TOKEN", "SESSION_SECRET", "POSTGRES_PASSWORD", "PGPASSWORD", "OPENAI_API_KEY", "DB_PWD"]) {
      expect(isInventorySecret(name)).toBe(true);
    }
  });

  it("lässt harmlose Namen und Verweise auf einen Ort aus", () => {
    for (const name of ["APP_ORIGIN", "PGHOST", "NODE_ENV", "HEALTH_AGENT_KEY_FILE", "SSH_KEY_PATH", "TELEGRAM_CHAT_ID"]) {
      expect(isInventorySecret(name)).toBe(false);
    }
  });
});

describe("collectSecrets — AC1: Name, App, Umgebung", () => {
  it("nennt jedes Geheimnis mit App und Umgebung aus dem Projektnamen", () => {
    const entries = ids(
      collectSecrets([
        source("appbaua-prod", "appbaua-prod-app-1", { GITHUB_TOKEN: "g1", APP_ORIGIN: "https://app.appbaua.com" }),
        source("lgt-dev", "lgt-dev-app-1", { SESSION_SECRET: "s1" }),
      ]),
    );
    expect(entries).toEqual([
      { app: "appbaua", env: "prod", name: "GITHUB_TOKEN" },
      { app: "lgt", env: "dev", name: "SESSION_SECRET" },
    ]);
  });

  it("zählt ein Geheimnis, das app und worker derselben Umgebung tragen, einmal", () => {
    const entries = collectSecrets([
      source("appbaua-dev", "appbaua-dev-worker-1", { GITHUB_TOKEN: "g" }),
      source("appbaua-dev", "appbaua-dev-app-1", { GITHUB_TOKEN: "g" }),
    ]);
    expect(entries.map((e) => e.name)).toEqual(["GITHUB_TOKEN"]);
  });

  it("dasselbe Geheimnis in dev und prod sind zwei Einträge", () => {
    const entries = ids(
      collectSecrets([
        source("appbaua-dev", "a", { GITHUB_TOKEN: "x" }),
        source("appbaua-prod", "b", { GITHUB_TOKEN: "y" }),
      ]),
    );
    expect(entries.map((e) => e.env)).toEqual(["dev", "prod"]);
  });

  it("lässt Container ohne dev/prod im Projekt und leere Werte aus", () => {
    const entries = collectSecrets([
      source("portainer", "portainer", { ADMIN_PASSWORD: "p" }),
      source("appbaua-dev", "a", { TELEGRAM_BOT_TOKEN: "" }),
    ]);
    expect(entries).toEqual([]);
  });
});

describe("isOlderThanAYear — AC4", () => {
  const now = new Date("2026-12-04T10:00:00.000Z");

  it("älter als derselbe Tag ein Jahr zuvor: ja", () => {
    expect(isOlderThanAYear("2025-12-04T09:59:59.000Z", now)).toBe(true);
    expect(isOlderThanAYear("2019-01-01T00:00:00.000Z", now)).toBe(true);
  });

  it("genau ein Jahr oder jünger: nein", () => {
    expect(isOlderThanAYear("2025-12-04T10:00:00.000Z", now)).toBe(false);
    expect(isOlderThanAYear("2026-06-01T00:00:00.000Z", now)).toBe(false);
  });
});

describe("describeSetAt", () => {
  it("nennt das Datum, bei nicht beobachtetem Wechsel mit \"spätestens\"", () => {
    expect(describeSetAt({ setAt: "2026-12-10T12:00:00.000Z", exact: true })).toBe("zuletzt gesetzt am 10.12.2026");
    expect(describeSetAt({ setAt: "2025-06-01T08:00:00.000Z", exact: false })).toBe(
      "zuletzt gesetzt spätestens am 01.06.2025",
    );
  });
});

describe("findShared — AC5", () => {
  const d = (app: string, env: "dev" | "prod", name: string, fp: string) => ({ app, env, name, fp });

  it("gleicher Abdruck in dev und prod ist geteilt — auch über Apps hinweg", () => {
    const shared = findShared([
      d("appbaua", "dev", "GITHUB_TOKEN", "f1"),
      d("lgt", "prod", "GH_TOKEN", "f1"),
      d("appbaua", "prod", "GITHUB_TOKEN", "f2"),
    ]);
    expect(shared.get("appbaua|dev|GITHUB_TOKEN")).toEqual([{ app: "lgt", env: "prod", name: "GH_TOKEN" }]);
    expect(shared.get("lgt|prod|GH_TOKEN")).toEqual([{ app: "appbaua", env: "dev", name: "GITHUB_TOKEN" }]);
    expect(shared.get("appbaua|prod|GITHUB_TOKEN")).toEqual([]);
  });

  it("gleicher Wert innerhalb EINER Umgebung ist kein Befund", () => {
    const shared = findShared([d("appbaua", "dev", "PGPASSWORD", "f"), d("appbaua", "dev", "POSTGRES_PASSWORD", "f")]);
    expect(shared.get("appbaua|dev|PGPASSWORD")).toEqual([]);
  });
});
