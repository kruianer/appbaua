import { describe, it, expect } from "vitest";
import type { DockerClient } from "../lib/docker";
import { clampTail, handleInspect } from "./inspect";

// req-055: was der lesende Zugang Claude antwortet.

function fakeDocker(overrides: Partial<DockerClient> = {}): DockerClient {
  const refuse = async () => {
    throw new Error("darf am lesenden Zugang nie aufgerufen werden");
  };
  return {
    list: async () => [],
    env: refuse,
    exec: refuse,
    logs: async () => "",
    restart: refuse,
    stats: refuse,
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
