import { describe, it, expect } from "vitest";
import { decideProofAccess, isDevOrigin, MIN_PROOF_KEY_LENGTH } from "./proof-access";

// bug-045: der Zugang für den Nachweis gilt ausschließlich für dev, nie für
// prod, und öffnet die App nicht für andere.

const KEY = "a".repeat(MIN_PROOF_KEY_LENGTH);

describe("isDevOrigin (bug-045)", () => {
  it("dev und lokale Entwicklung sind dev", () => {
    expect(isDevOrigin("https://dev.appbaua.com")).toBe(true);
    expect(isDevOrigin("http://localhost:3000")).toBe(true);
    expect(isDevOrigin("http://127.0.0.1:3000")).toBe(true);
  });

  it("prod, eine fremde Adresse oder gar keine sind es nicht", () => {
    expect(isDevOrigin("https://app.appbaua.com")).toBe(false);
    expect(isDevOrigin("https://devil.example.com")).toBe(false);
    expect(isDevOrigin("https://app.appbaua.com/dev.")).toBe(false);
    expect(isDevOrigin("")).toBe(false);
    expect(isDevOrigin(undefined)).toBe(false);
    expect(isDevOrigin("kein url")).toBe(false);
  });
});

describe("decideProofAccess (bug-045)", () => {
  const dev = "https://dev.appbaua.com";

  it("dev + eingerichteter Schlüssel + richtiger Schlüssel -> Zugang", () => {
    expect(decideProofAccess({ expectedKey: KEY, origin: dev, givenKey: KEY })).toEqual({ ok: true });
  });

  it("nie für prod — auch nicht, wenn der Schlüssel dort aus Versehen gesetzt ist", () => {
    expect(
      decideProofAccess({ expectedKey: KEY, origin: "https://app.appbaua.com", givenKey: KEY }),
    ).toEqual({ ok: false, status: 404, error: "not-available" });
  });

  it("ohne eingerichteten Schlüssel gibt es den Zugang nicht — auch nicht mit leerem Kopf", () => {
    for (const expectedKey of [undefined, null, "", "   "]) {
      expect(decideProofAccess({ expectedKey, origin: dev, givenKey: "" })).toEqual({
        ok: false,
        status: 404,
        error: "not-available",
      });
    }
  });

  it("ein zu kurzer Schlüssel gilt als nicht eingerichtet (kein Raten)", () => {
    const short = "a".repeat(MIN_PROOF_KEY_LENGTH - 1);
    expect(decideProofAccess({ expectedKey: short, origin: dev, givenKey: short }).ok).toBe(false);
  });

  it("öffnet die App nicht für andere: falscher oder fehlender Schlüssel -> 401", () => {
    for (const givenKey of [undefined, "", "b".repeat(MIN_PROOF_KEY_LENGTH), `${KEY}x`]) {
      expect(decideProofAccess({ expectedKey: KEY, origin: dev, givenKey })).toEqual({
        ok: false,
        status: 401,
        error: "wrong-key",
      });
    }
  });
});
