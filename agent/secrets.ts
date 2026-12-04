// Was der health-agent auf GET /secrets antwortet (req-056). Eigene Datei
// ohne Nebenwirkungen — wie routes.ts und inspect.ts —, damit die Antwort
// ohne Server und ohne Docker prüfbar ist; index.ts reicht nur durch.
//
// Die Werte liest der Agent ohnehin (er hat den Docker-Socket). Hinaus geht
// aber nur, was SecretEntry kennt: App, Umgebung, Name. Darum wird hier
// ausdrücklich Feld für Feld übernommen, nicht das eingesammelte Objekt
// weitergereicht.

import { type SecretEntry, type SecretSource, collectSecrets, toEntries } from "../lib/secret-inventory";

export type SecretsResponse = { secrets: SecretEntry[] };

export async function handleSecrets(scan: () => Promise<SecretSource[]>): Promise<SecretsResponse> {
  return { secrets: toEntries(collectSecrets(await scan())) };
}
