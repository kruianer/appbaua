// Was der health-agent auf GET /secrets antwortet (req-056). Eigene Datei
// ohne Nebenwirkungen beim Laden — wie routes.ts und inspect.ts —, damit die
// Antwort ohne Server und ohne Docker prüfbar ist; index.ts reicht nur durch.
//
// Die Werte liest der Agent ohnehin (er hat den Docker-Socket). Hinaus geht
// aber nur, was SecretEntry kennt: App, Umgebung, Name, Datum. Darum wird
// hier ausdrücklich Feld für Feld übernommen (toEntries), nicht das
// eingesammelte Objekt weitergereicht.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type SecretEntry, type SecretSource, collectSecrets, toEntries } from "../lib/secret-inventory";
import { type SecretLedger, emptyLedger, parseLedger, updateLedger } from "../lib/secret-ledger";

export type SecretsResponse = { secrets: SecretEntry[] };

/** Wo der Agent sich die Abdrücke und Daten merkt. */
export type LedgerStore = { load(): SecretLedger | null; save(ledger: SecretLedger): void };

/** Im Speicher — lokale Entwicklung ohne Volume; nach einem Neustart von vorn. */
export function memoryLedgerStore(): LedgerStore {
  let kept: SecretLedger | null = null;
  return {
    load: () => kept,
    save: (ledger) => {
      kept = ledger;
    },
  };
}

/** Als Datei im Volume des Agenten — nur er hat es eingehängt. */
export function fileLedgerStore(file: string): LedgerStore {
  return {
    load: () => {
      try {
        return parseLedger(readFileSync(file, "utf8"));
      } catch {
        return null;
      }
    },
    save: (ledger) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(ledger), { mode: 0o600 });
    },
  };
}

/**
 * Wann die env-Datei zuletzt geändert wurde. Der Agent sieht das Host-
 * Verzeichnis nur lesend unter `hostRoot` und schaut nur auf das Datum, nicht
 * hinein. Fehlt die Datei dort (anderer Ort, kein Mount), gibt es kein Datum.
 */
export function envFileChangedAt(hostRoot: string, envFile: string | null): string | null {
  if (!hostRoot || !envFile) return null;
  try {
    return statSync(path.join(hostRoot, envFile)).mtime.toISOString();
  } catch {
    return null;
  }
}

export type SecretsDeps = {
  scan: () => Promise<SecretSource[]>;
  store: LedgerStore;
  now: () => Date;
  fileChangedAt: (envFile: string | null) => string | null;
};

// Zwei Aufrufe gleichzeitig dürfen das Merkbuch nicht gegeneinander
// überschreiben — sie laufen nacheinander.
let queue: Promise<unknown> = Promise.resolve();

export function handleSecrets(deps: SecretsDeps): Promise<SecretsResponse> {
  const run = async (): Promise<SecretsResponse> => {
    const collected = collectSecrets(await deps.scan());
    const { ledger, dated } = updateLedger(
      deps.store.load() ?? emptyLedger(),
      collected.map((s) => ({ ...s, envFileChangedAt: deps.fileChangedAt(s.envFile) })),
      deps.now(),
    );
    deps.store.save(ledger);
    return { secrets: toEntries(dated) };
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
