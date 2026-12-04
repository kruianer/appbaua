import { createHmac, randomBytes } from "node:crypto";
import { type CollectedSecret, secretKey } from "./secret-inventory";

// Wann ein Geheimnis zuletzt gesetzt wurde (req-056). Das weiß keine Datei
// auf dem Rechner — es gibt kein Datum je Variable. Also merkt sich der
// health-agent zu jedem Geheimnis einen Fingerabdruck seines Werts und das
// Datum, seit dem dieser Fingerabdruck gilt. Ändert sich der Abdruck, wurde
// der Wert gewechselt.
//
// Der Abdruck ist ein HMAC mit einem Zufallsschlüssel, der nur im Merkbuch
// des Agenten liegt — kein nackter Hash: ein kurzes Passwort ließe sich aus
// einem SHA-256 schlicht zurückraten. Weder Abdruck noch Schlüssel verlassen
// den Agenten.

export type LedgerEntry = {
  fp: string;
  /** ISO-Zeitpunkt, seit dem dieser Wert gilt. */
  setAt: string;
  /**
   * true: der Wechsel wurde beobachtet, setAt ist der Zeitpunkt, zu dem der
   * neue Wert in Kraft trat. false: der Wert war schon da, als der Agent ihn
   * das erste Mal sah — setAt ist dann nur "spätestens".
   */
  exact: boolean;
};

export type SecretLedger = { salt: string; entries: Record<string, LedgerEntry> };

export function emptyLedger(): SecretLedger {
  return { salt: randomBytes(32).toString("hex"), entries: {} };
}

export function fingerprint(salt: string, value: string): string {
  return createHmac("sha256", salt).update(value).digest("hex");
}

/** Was der Agent je Geheimnis zusätzlich zum Wert über dessen Herkunft weiß. */
export type SecretOrigin = {
  /** Wann der Container entstand, der den Wert trägt (ISO), falls bekannt. */
  containerCreatedAt: string | null;
  /** Letzte Änderung der env-Datei, aus der er stammt (ISO), falls lesbar. */
  envFileChangedAt: string | null;
};

export type DatedSecret = CollectedSecret & { fp: string; setAt: string; exact: boolean };

function validIso(value: string | null): string | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : null;
}

function earlier(a: string, b: string): string {
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

/**
 * Das Merkbuch mit dem aktuellen Stand abgleichen. Gibt das neue Merkbuch
 * und je Geheimnis sein Datum zurück; das alte bleibt unangetastet.
 *
 * - Neu gesehen: spätestens seit der letzten Änderung seiner env-Datei, ohne
 *   lesbare Datei spätestens seit jetzt.
 * - Gleicher Abdruck wie gemerkt: Datum bleibt.
 * - Anderer Abdruck: gewechselt — seit der Container mit dem neuen Wert
 *   entstand (der Wechsel wirkt erst mit dem Neu-Ausrollen), sonst seit jetzt.
 */
export function updateLedger(
  ledger: SecretLedger,
  secrets: (CollectedSecret & SecretOrigin)[],
  now: Date,
): { ledger: SecretLedger; dated: DatedSecret[] } {
  const nowIso = now.toISOString();
  const entries = { ...ledger.entries };
  const dated: DatedSecret[] = [];
  for (const s of secrets) {
    const key = secretKey(s);
    const fp = fingerprint(ledger.salt, s.value);
    const known = entries[key];
    let entry: LedgerEntry;
    if (!known) {
      const fileAt = validIso(s.envFileChangedAt);
      entry = { fp, setAt: fileAt ? earlier(fileAt, nowIso) : nowIso, exact: false };
    } else if (known.fp === fp) {
      entry = known;
    } else {
      const createdAt = validIso(s.containerCreatedAt);
      const changedAt =
        createdAt && Date.parse(createdAt) > Date.parse(known.setAt) ? earlier(createdAt, nowIso) : nowIso;
      entry = { fp, setAt: changedAt, exact: true };
    }
    entries[key] = entry;
    dated.push({ app: s.app, env: s.env, name: s.name, value: s.value, ...entry });
  }
  return { ledger: { salt: ledger.salt, entries }, dated };
}

/** Ein gelesenes Merkbuch prüfen — eine kaputte Datei heißt: von vorn. */
export function parseLedger(text: string): SecretLedger | null {
  try {
    const raw = JSON.parse(text) as Partial<SecretLedger>;
    if (typeof raw.salt !== "string" || !raw.salt || typeof raw.entries !== "object" || !raw.entries) {
      return null;
    }
    return { salt: raw.salt, entries: raw.entries as Record<string, LedgerEntry> };
  } catch {
    return null;
  }
}
