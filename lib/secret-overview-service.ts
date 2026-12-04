import { AGENT_KEY_HEADER, readAgentKey } from "./agent-key";
import { DOCKER_TIMEOUT_MS } from "./docker";
import type { SecretEntry, SecretId } from "./secret-inventory";

// Anwendungsdienst der Übersicht der Geheimnisse (req-056). Die App fragt den
// health-agent — nur er sieht die Umgebungen der Container — und bekommt
// Namen zurück, nie Werte. Die Route bleibt dünn und ruft hierher.

export type SecretOverview =
  | { available: true; secrets: SecretEntry[] }
  | { available: false; reason: string };

export type SecretOverviewDeps = {
  /** Adresse des Steuerungs-Ports, leer = kein Agent (lokale Entwicklung). */
  agentUrl: string;
  agentKey: () => string | null;
  fetchImpl: typeof fetch;
};

function defaultDeps(): SecretOverviewDeps {
  const keyFile = (process.env.HEALTH_AGENT_KEY_FILE ?? "").trim() || undefined;
  return {
    agentUrl: (process.env.HEALTH_AGENT_URL ?? "").trim(),
    agentKey: () => readAgentKey(keyFile),
    fetchImpl: fetch,
  };
}

function pickId(raw: unknown): SecretId | null {
  if (!raw || typeof raw !== "object") return null;
  const { app, env, name } = raw as Record<string, unknown>;
  if (typeof app !== "string" || typeof name !== "string") return null;
  if (env !== "dev" && env !== "prod") return null;
  return { app, env, name };
}

/** Nur die bekannten Felder übernehmen — was der Agent sonst schickt, bleibt draußen. */
function pickEntry(raw: Record<string, unknown>): SecretEntry | null {
  const id = pickId(raw);
  const { setAt, exact, sharedWith } = raw;
  if (!id || typeof setAt !== "string") return null;
  return {
    ...id,
    setAt,
    exact: exact === true,
    sharedWith: (Array.isArray(sharedWith) ? sharedWith : [])
      .map(pickId)
      .filter((s): s is SecretId => s !== null),
  };
}

export async function readSecretOverview(
  deps: SecretOverviewDeps = defaultDeps(),
): Promise<SecretOverview> {
  if (!deps.agentUrl) {
    return { available: false, reason: "Kein health-agent eingerichtet — die Übersicht gibt es nur im Deploy." };
  }
  try {
    const key = deps.agentKey();
    const res = await deps.fetchImpl(`${deps.agentUrl.replace(/\/+$/, "")}/secrets`, {
      headers: key ? { [AGENT_KEY_HEADER]: key } : {},
      // Der Agent liest dafür jeden Container einzeln — großzügiger als ein
      // einzelner Docker-Aufruf.
      signal: AbortSignal.timeout(DOCKER_TIMEOUT_MS * 4),
    });
    if (!res.ok) return { available: false, reason: `health-agent antwortet mit HTTP ${res.status}.` };
    const data = (await res.json()) as { secrets?: unknown };
    const list = Array.isArray(data.secrets) ? data.secrets : [];
    const secrets = list
      .map((s) => (s && typeof s === "object" ? pickEntry(s as Record<string, unknown>) : null))
      .filter((s): s is SecretEntry => s !== null);
    return { available: true, secrets };
  } catch (err) {
    return {
      available: false,
      reason: `health-agent nicht erreichbar: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
