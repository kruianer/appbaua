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
  /** Wann der Container entstand (ISO) — damit wirkt ein gewechselter Wert. */
  createdAt?: string | null;
  /** Host-Pfad der env-Datei, aus der Compose ihn startete, falls bekannt. */
  envFile?: string | null;
};

/** Welches Geheimnis: App, Umgebung, Name. */
export type SecretId = {
  app: string;
  env: "dev" | "prod";
  name: string;
};

/** Ein Geheimnis, wie es den Agenten verlassen darf: OHNE Wert. */
export type SecretEntry = SecretId & {
  /** Wann zuletzt gesetzt (ISO), siehe lib/secret-ledger.ts. */
  setAt: string;
  /** false: setAt ist nur "spätestens" — der Wechsel selbst wurde nicht beobachtet. */
  exact: boolean;
  /**
   * Geheimnisse der JEWEILS ANDEREN Umgebung mit demselben Wert (Befund:
   * kein Wert darf von dev und prod geteilt werden). Leer = getrennt.
   */
  sharedWith: SecretId[];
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
export type CollectedSecret = SecretId & { value: string };

/** Dazu, woher es stammt (für das Datum, lib/secret-ledger.ts). */
export type SourcedSecret = CollectedSecret & { containerCreatedAt: string | null; envFile: string | null };

export function secretKey(s: SecretId): string {
  return `${s.app}|${s.env}|${s.name}`;
}

/**
 * Alle Geheimnisse aller Container, je App, Umgebung und Name EINMAL — app und
 * worker derselben Umgebung tragen etwa beide GITHUB_TOKEN aus derselben
 * env-Datei. Container ohne dev/prod im Projektnamen gehören zu keiner
 * Umgebung dieses Standards und bleiben außen vor; leere Werte ebenso.
 */
export function collectSecrets(sources: SecretSource[]): SourcedSecret[] {
  const byKey = new Map<string, SourcedSecret>();
  const sorted = [...sources].sort((a, b) => a.container.localeCompare(b.container));
  for (const source of sorted) {
    const parsed = parseProjectEnv(source.project);
    if (!parsed) continue;
    for (const [name, value] of Object.entries(source.env)) {
      if (!value || !isInventorySecret(name)) continue;
      const entry: SourcedSecret = {
        app: parsed.app,
        env: parsed.env,
        name,
        value,
        containerCreatedAt: source.createdAt ?? null,
        envFile: source.envFile ?? null,
      };
      const key = secretKey(entry);
      if (!byKey.has(key)) byKey.set(key, entry);
    }
  }
  return [...byKey.values()].sort(compareEntries);
}

export function compareEntries(a: SecretId, b: SecretId): number {
  return a.app.localeCompare(b.app) || a.env.localeCompare(b.env) || a.name.localeCompare(b.name);
}

/** Was hinausgeht: genau die Felder von SecretEntry, kein Wert. */
/**
 * Je Geheimnis die der anderen Umgebung mit gleichem Abdruck (fp). Verglichen
 * wird über alle Apps hinweg: ein Schlüssel, den App A in dev und App B in
 * prod benutzt, ist genauso geteilt.
 */
export function findShared(dated: (SecretId & { fp: string })[]): Map<string, SecretId[]> {
  const byFp = new Map<string, SecretId[]>();
  for (const d of dated) byFp.set(d.fp, [...(byFp.get(d.fp) ?? []), d]);
  const shared = new Map<string, SecretId[]>();
  for (const d of dated) {
    const others = (byFp.get(d.fp) ?? [])
      .filter((o) => o.env !== d.env)
      .map(({ app, env, name }) => ({ app, env, name }))
      .sort(compareEntries);
    shared.set(secretKey(d), others);
  }
  return shared;
}

/** Was hinausgeht: genau die Felder von SecretEntry — kein Wert, kein Abdruck. */
export function toEntries(dated: (SecretId & { setAt: string; exact: boolean; fp: string })[]): SecretEntry[] {
  const shared = findShared(dated);
  return dated.map(({ app, env, name, setAt, exact }) => ({
    app,
    env,
    name,
    setAt,
    exact,
    sharedWith: shared.get(secretKey({ app, env, name })) ?? [],
  }));
}

/** "appbaua · prod · GITHUB_TOKEN" */
export function secretLabel(s: SecretId): string {
  return `${s.app} · ${s.env} · ${s.name}`;
}

/** "03.02.2025" — Tag, wie der Betreiber ihn liest (deutsche Zeit). */
export function formatSecretDate(iso: string): string {
  return new Date(iso).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Berlin",
  });
}

/**
 * Wann zuletzt gesetzt, in einem Satz. "spätestens", wenn der Wechsel selbst
 * nicht beobachtet wurde — dann ist das Geheimnis eher älter als angegeben.
 */
export function describeSetAt(s: Pick<SecretEntry, "setAt" | "exact">): string {
  return s.exact
    ? `zuletzt gesetzt am ${formatSecretDate(s.setAt)}`
    : `zuletzt gesetzt spätestens am ${formatSecretDate(s.setAt)}`;
}

/**
 * Älter als ein Jahr? Gerechnet im Kalender (derselbe Tag ein Jahr zuvor),
 * nicht in 365 Tagen. Bei "spätestens" ist das Geheimnis eher noch älter —
 * ein Treffer stimmt also immer, nur ein Fehlen kann zu optimistisch sein.
 */
export function isOlderThanAYear(setAt: string, now: Date): boolean {
  const yearAgo = new Date(now);
  yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1);
  return Date.parse(setAt) < yearAgo.getTime();
}
