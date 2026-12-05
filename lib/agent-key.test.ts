import { describe, it, expect } from "vitest";
import { controlAllowed, createAgentKey, readAgentKey } from "./agent-key";

// req-055 AC8: Claude kann beim Untersuchen nichts am laufenden System
// ändern. Der Steuerungs-Port des health-agent (Neustart, Befehl) ist im
// Compose-Netz auch für den Worker erreichbar — er verlangt deshalb einen
// Schlüssel, den nur die App hat.

describe("controlAllowed", () => {
  const key = "a".repeat(64);

  it("AC8: ohne Schlüssel kein Neustart — so steht der Worker da", () => {
    expect(controlAllowed(key, undefined)).toBe(false);
  });

  it("AC8: ein falscher oder unvollständiger Schlüssel reicht nicht", () => {
    expect(controlAllowed(key, "b".repeat(64))).toBe(false);
    expect(controlAllowed(key, key.slice(1))).toBe(false);
    expect(controlAllowed(key, [key, key])).toBe(false);
  });

  it("die App mit dem richtigen Schlüssel darf", () => {
    expect(controlAllowed(key, key)).toBe(true);
  });

  it("ohne eingerichteten Schlüssel (lokale Entwicklung) bleibt es wie bisher", () => {
    expect(controlAllowed(null, undefined)).toBe(true);
  });
});

describe("createAgentKey / readAgentKey", () => {
  it("erzeugt jedes Mal einen anderen, langen Schlüssel", () => {
    const a = createAgentKey();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(createAgentKey()).not.toBe(a);
  });

  it("liest den Schlüssel ohne Zeilenende, und null, wenn es keinen gibt", () => {
    const read = ((_: string) => "abc123\n") as unknown as typeof import("node:fs").readFileSync;
    expect(readAgentKey("/agent-key/key", read)).toBe("abc123");
    expect(readAgentKey(undefined)).toBeNull();
    expect(readAgentKey("/gibt/es/nicht")).toBeNull();
  });
});
