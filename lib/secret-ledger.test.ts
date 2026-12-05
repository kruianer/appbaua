import { describe, it, expect } from "vitest";
import { type SecretLedger, emptyLedger, fingerprint, parseLedger, updateLedger } from "./secret-ledger";

// Wann ein Geheimnis zuletzt gesetzt wurde (req-056): das Merkbuch des
// health-agent, ohne Docker und ohne Dateien.

const NOW = new Date("2026-12-04T10:00:00.000Z");
const LATER = new Date("2026-12-20T08:00:00.000Z");

const secret = (value: string, origin: { containerCreatedAt?: string | null; envFileChangedAt?: string | null } = {}) => ({
  app: "appbaua",
  env: "prod" as const,
  name: "GITHUB_TOKEN",
  value,
  containerCreatedAt: origin.containerCreatedAt ?? null,
  envFileChangedAt: origin.envFileChangedAt ?? null,
});

describe("updateLedger — AC2: wann zuletzt gesetzt", () => {
  it("ein neu gesehenes Geheimnis gilt spätestens seit der letzten Änderung seiner env-Datei", () => {
    const { dated } = updateLedger(
      emptyLedger(),
      [secret("ghp_a", { envFileChangedAt: "2025-03-01T09:00:00.000Z" })],
      NOW,
    );
    expect(dated[0]).toMatchObject({ setAt: "2025-03-01T09:00:00.000Z", exact: false });
  });

  it("ohne lesbare env-Datei gilt es spätestens seit jetzt", () => {
    const { dated } = updateLedger(emptyLedger(), [secret("ghp_a")], NOW);
    expect(dated[0]).toMatchObject({ setAt: NOW.toISOString(), exact: false });
  });

  it("ein Dateidatum in der Zukunft (falsche Uhr) wird auf jetzt begrenzt", () => {
    const { dated } = updateLedger(
      emptyLedger(),
      [secret("ghp_a", { envFileChangedAt: "2030-01-01T00:00:00.000Z" })],
      NOW,
    );
    expect(dated[0].setAt).toBe(NOW.toISOString());
  });

  it("bleibt der Wert gleich, bleibt das Datum — auch wenn die env-Datei inzwischen jünger ist", () => {
    const first = updateLedger(
      emptyLedger(),
      [secret("ghp_a", { envFileChangedAt: "2025-03-01T09:00:00.000Z" })],
      NOW,
    );
    const second = updateLedger(
      first.ledger,
      [secret("ghp_a", { envFileChangedAt: "2026-12-10T00:00:00.000Z" })],
      LATER,
    );
    expect(second.dated[0]).toMatchObject({ setAt: "2025-03-01T09:00:00.000Z", exact: false });
  });
});

describe("updateLedger — AC7: ein gewechseltes Geheimnis bekommt das neue Datum", () => {
  it("anderer Wert: gesetzt, als der Container mit dem neuen Wert entstand", () => {
    const first = updateLedger(emptyLedger(), [secret("ghp_alt")], NOW);
    const second = updateLedger(
      first.ledger,
      [secret("ghp_neu", { containerCreatedAt: "2026-12-15T07:30:00.000Z" })],
      LATER,
    );
    expect(second.dated[0]).toMatchObject({ setAt: "2026-12-15T07:30:00.000Z", exact: true });
    expect(second.ledger.entries["appbaua|prod|GITHUB_TOKEN"].setAt).toBe("2026-12-15T07:30:00.000Z");
  });

  it("ohne verwertbares Entstehungsdatum gilt der Wechsel ab jetzt", () => {
    const first = updateLedger(emptyLedger(), [secret("ghp_alt")], NOW);
    const second = updateLedger(
      first.ledger,
      // Container älter als das gemerkte Datum: kann den neuen Wert nicht gebracht haben.
      [secret("ghp_neu", { containerCreatedAt: "2026-01-01T00:00:00.000Z" })],
      LATER,
    );
    expect(second.dated[0]).toMatchObject({ setAt: LATER.toISOString(), exact: true });
  });

  it("das alte Merkbuch bleibt unangetastet", () => {
    const first = updateLedger(emptyLedger(), [secret("ghp_alt")], NOW);
    const before = JSON.stringify(first.ledger);
    updateLedger(first.ledger, [secret("ghp_neu")], LATER);
    expect(JSON.stringify(first.ledger)).toBe(before);
  });
});

describe("Abdruck und Merkbuch", () => {
  it("der Abdruck hängt vom Schlüssel des Merkbuchs ab — kein nackter Hash", () => {
    expect(fingerprint("a", "geheim")).not.toBe(fingerprint("b", "geheim"));
    expect(fingerprint("a", "geheim")).toBe(fingerprint("a", "geheim"));
    expect(fingerprint("a", "geheim")).not.toContain("geheim");
  });

  it("im Merkbuch steht kein Wert", () => {
    const { ledger } = updateLedger(emptyLedger(), [secret("ghp_streng_geheim")], NOW);
    expect(JSON.stringify(ledger)).not.toContain("ghp_streng_geheim");
  });

  it("eine kaputte Datei heißt: von vorn", () => {
    expect(parseLedger("{kaputt")).toBeNull();
    expect(parseLedger("{}")).toBeNull();
    const ledger: SecretLedger = { salt: "s", entries: {} };
    expect(parseLedger(JSON.stringify(ledger))).toEqual(ledger);
  });
});
