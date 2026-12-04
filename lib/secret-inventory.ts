import { parseProjectEnv } from "./container-overview";

// Die Übersicht der Geheimnisse (req-056): welche es gibt, zu welcher App und
// Umgebung sie gehören. Nur der Name verlässt den health-agent — der Wert
// bleibt, wo er ist (in der Umgebung des Containers, aus der env-Datei des
// Betreibers). Diese Datei ist ohne Nebenwirkungen; der Agent reicht ihr die
// Umgebungen der Container herein (agent/secrets.ts).

/**
 * Was der Agent je Container einsammelt. Der Wert steht hier noch drin — darum
 * verlässt ein SecretSource den Agenten nie.
 */
export type SecretSource = {
  /** Compose-Projekt, z.B. "appbaua-prod". */
  project: string;
  /** Containername — nur zum stabilen Sortieren. */
  container: string;
  env: Record<string, string>;
};

/** Ein Geheimnis, wie es den Agenten verlassen darf: OHNE Wert. */
export type SecretEntry = {
  app: string;
  env: "dev" | "prod";
  name: string;
};

/**
 * Namen, hinter denen ein Geheimnis steht — dieselben vier Wörter wie in der
 * Zählung der Analyse (af-001, Befund 6): TOKEN, SECRET, PASSWORD, KEY (samt
 * der Kurzformen PASS/PWD). Enger als isSecretName in container-config.ts:
 * dort geht es ums Maskieren, wo ein Wert zu viel nicht schadet; hier wäre
 * jeder Fehlgriff ein falscher Eintrag in der Übersicht.
 */
const SECRET_WORD = /(TOKEN|SECRET|PASS|PWD|KEY)/i;
/** Verweise auf einen Ort statt auf einen Wert (HEALTH_AGENT_KEY_FILE=/agent-key/key). */
const REFERENCE_SUFFIX = /_(FILE|PATH|DIR)$/i;

export function isInventorySecret(name: string): boolean {
  return SECRET_WORD.test(name) && !REFERENCE_SUFFIX.test(name);
}

/** Ein Geheimnis samt Wert — nur innerhalb des Agenten. */
export type CollectedSecret = SecretEntry & { value: string };

export function secretKey(s: SecretEntry): string {
  return `${s.app}|${s.env}|${s.name}`;
}

/**
 * Alle Geheimnisse aller Container, je App, Umgebung und Name EINMAL — app und
 * worker derselben Umgebung tragen etwa beide GITHUB_TOKEN aus derselben
 * env-Datei. Container ohne dev/prod im Projektnamen gehören zu keiner
 * Umgebung dieses Standards und bleiben außen vor; leere Werte ebenso.
 */
export function collectSecrets(sources: SecretSource[]): CollectedSecret[] {
  const byKey = new Map<string, CollectedSecret>();
  const sorted = [...sources].sort((a, b) => a.container.localeCompare(b.container));
  for (const source of sorted) {
    const parsed = parseProjectEnv(source.project);
    if (!parsed) continue;
    for (const [name, value] of Object.entries(source.env)) {
      if (!value || !isInventorySecret(name)) continue;
      const entry: CollectedSecret = { app: parsed.app, env: parsed.env, name, value };
      const key = secretKey(entry);
      if (!byKey.has(key)) byKey.set(key, entry);
    }
  }
  return [...byKey.values()].sort(compareEntries);
}

export function compareEntries(a: SecretEntry, b: SecretEntry): number {
  return a.app.localeCompare(b.app) || a.env.localeCompare(b.env) || a.name.localeCompare(b.name);
}

/** Was hinausgeht: genau die Felder von SecretEntry, kein Wert. */
export function toEntries(collected: CollectedSecret[]): SecretEntry[] {
  return collected.map(({ app, env, name }) => ({ app, env, name }));
}
