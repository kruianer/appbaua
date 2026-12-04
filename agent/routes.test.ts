import { describe, it, expect } from "vitest";
import { inspectRoute, route } from "./routes";

// Der Health-Agent ist der einzige Prozess mit dem Docker-Socket (req-032).
// Was er annimmt und was er abweist, ist damit eine Sicherheitsaussage.

describe("route — genau sieben Aufrufe, sonst nichts", () => {
  it("kennt die Container-Liste", () => {
    expect(route("GET", "/containers")).toEqual({ kind: "list" });
  });

  it("kennt die fünf Aufrufe an einen einzelnen Container", () => {
    expect(route("GET", "/containers/abc/env")).toEqual({ kind: "env", id: "abc" });
    expect(route("POST", "/containers/abc/exec")).toEqual({ kind: "exec", id: "abc" });
    expect(route("GET", "/containers/abc/logs")).toEqual({ kind: "logs", id: "abc" });
    expect(route("POST", "/containers/abc/restart")).toEqual({
      kind: "restart",
      id: "abc",
    });
    expect(route("GET", "/containers/abc/stats")).toEqual({ kind: "stats", id: "abc" });
  });

  it("req-056: kennt die Übersicht der Geheimnisse — nur lesend", () => {
    expect(route("GET", "/secrets")).toEqual({ kind: "secrets" });
    expect(route("POST", "/secrets")).toBeNull();
    expect(route("GET", "/secrets/x")).toBeNull();
  });

  it("req-056: der lesende Zugang für Worker und Chat kennt sie nicht", () => {
    expect(inspectRoute("GET", "/secrets")).toBeNull();
  });

  it("req-042: die Messwerte werden nur gelesen — POST ist keins", () => {
    expect(route("POST", "/containers/abc/stats")).toBeNull();
  });

  it("das Log wird nur gelesen (req-035) — POST ist keins", () => {
    expect(route("POST", "/containers/abc/logs")).toBeNull();
  });

  it("weist ein falsches Verb ab — ein Neustart ist kein GET", () => {
    expect(route("GET", "/containers/abc/restart")).toBeNull();
    expect(route("POST", "/containers")).toBeNull();
  });

  it("weist alles ab, was nicht in der Liste steht — kein Durchgriff auf die Engine", () => {
    expect(route("GET", "/")).toBeNull();
    expect(route("GET", "/version")).toBeNull();
    expect(route("POST", "/containers/abc/kill")).toBeNull();
    expect(route("GET", "/images/json")).toBeNull();
    expect(route("POST", "/containers/create")).toBeNull();
  });

  it("nimmt einen Container-Namen mit Bindestrichen entgegen", () => {
    expect(route("POST", "/containers/lgt-prod-app/restart")).toEqual({
      kind: "restart",
      id: "lgt-prod-app",
    });
  });
});

// req-055: der zweite, rein lesende Zugang für Worker und Chat.
describe("inspectRoute — nur Auskünfte, nichts Steuerndes", () => {
  it("AC1: kennt die Liste der Dienste", () => {
    expect(inspectRoute("GET", "/containers")).toEqual({ kind: "list" });
  });

  it("AC3: kennt die letzten Meldungen eines Dienstes — nur lesend", () => {
    expect(inspectRoute("GET", "/containers/lgt-prod-app/logs")).toEqual({
      kind: "logs",
      id: "lgt-prod-app",
    });
    expect(inspectRoute("POST", "/containers/lgt-prod-app/logs")).toBeNull();
  });

  it("AC4: kennt die lesende Abfrage einer Datenbank", () => {
    expect(inspectRoute("POST", "/containers/lgt-prod-db/query")).toEqual({
      kind: "query",
      id: "lgt-prod-db",
    });
    expect(inspectRoute("GET", "/containers/lgt-prod-db/query")).toBeNull();
  });

  it("AC5: kennt die Speicher-Messung eines Dienstes — nur lesend", () => {
    expect(inspectRoute("GET", "/containers/lgt-prod-db/stats")).toEqual({
      kind: "stats",
      id: "lgt-prod-db",
    });
    expect(inspectRoute("POST", "/containers/lgt-prod-db/stats")).toBeNull();
  });

  it("AC9: kennt die Konfiguration eines Dienstes — nur lesend", () => {
    expect(inspectRoute("GET", "/containers/lgt-prod-app/config")).toEqual({
      kind: "config",
      id: "lgt-prod-app",
    });
    expect(inspectRoute("POST", "/containers/lgt-prod-app/config")).toBeNull();
  });

  it("kennt keinen Neustart, keinen Befehl und keine einzelne Umgebungsvariable", () => {
    expect(inspectRoute("POST", "/containers/abc/restart")).toBeNull();
    expect(inspectRoute("POST", "/containers/abc/exec")).toBeNull();
    expect(inspectRoute("GET", "/containers/abc/env")).toBeNull();
  });
});

describe("inspectRoute — AC8: über den lesenden Zugang lässt sich nichts ändern", () => {
  it.each([
    ["POST", "/containers/abc/restart"],
    ["POST", "/containers/abc/exec"],
    ["POST", "/containers/abc/kill"],
    ["POST", "/containers/abc/stop"],
    ["POST", "/containers/abc/start"],
    ["DELETE", "/containers/abc"],
    ["POST", "/containers/create"],
    ["GET", "/containers/abc/env"],
    ["POST", "/images/create"],
    ["GET", "/containers/abc/restart"],
  ])("%s %s wird abgewiesen", (method, path) => {
    expect(inspectRoute(method, path)).toBeNull();
  });
});
