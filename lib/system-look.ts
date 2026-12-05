import type { DockerContainer } from "./health";
import { checkReadOnlySql } from "./read-only-sql";
import { cpuPercentFromSamples, formatCpuPercent, formatMemory } from "./container-overview";
import type { ContainerStatsSample } from "./docker";
import { type ContainerConfig, formatContainerConfig, maskConfig } from "./container-config";

// Systemblick (req-055): wie Claude — nachts im Worker wie tagsüber im Chat —
// nachsieht, wie es dem laufenden System geht, wenn es einen Fehler untersucht.
//
// Das Werkzeug ist ein Kommando (`systemblick`, Einstieg worker/systemblick.ts),
// das Claude über sein Bash-Werkzeug aufruft. Es spricht AUSSCHLIESSLICH mit
// dem lesenden Zugang des health-agent (SYSTEM_INSPECT_URL, agent/routes.ts
// inspectRoute) — weder Worker noch Chat bekommen einen eigenen Zugang zur
// Docker-Engine (bug-005, req-032). Was dieser Zugang nicht kennt, kann das
// Werkzeug nicht: es sieht nach, es greift nicht ein.

/** Der Name, unter dem Claude das Werkzeug aufruft. */
export const SYSTEM_LOOK_COMMAND = "systemblick";

/** Wie lange eine einzelne Auskunft dauern darf. */
export const SYSTEM_LOOK_TIMEOUT_MS = 10_000;

/** Die Auskünfte des lesenden Zugangs, so wie das Werkzeug sie braucht. */
export interface InspectClient {
  list(): Promise<DockerContainer[]>;
  /** Die letzten `tail` Logzeilen eines Dienstes, bereits bereinigt. */
  logs(service: string, tail: number): Promise<string>;
  /** Speicher- und CPU-Momentaufnahme eines laufenden Dienstes. */
  stats(service: string): Promise<ContainerStatsSample>;
  /** Die Konfiguration eines Dienstes — bereits maskiert vom health-agent. */
  config(service: string): Promise<ContainerConfig>;
  /** Eine lesende Abfrage im Datenbank-Dienst `service`. */
  query(service: string, sql: string, database?: string): Promise<{ database: string; output: string }>;
}

/** Die Tabellen einer Datenbank — der übliche erste Blick vor einer Abfrage. */
export const TABLES_SQL =
  "SELECT table_schema AS schema, table_name AS tabelle FROM information_schema.tables " +
  "WHERE table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY 1, 2";

/** Wie viele Meldungen ohne Angabe gelesen werden — und höchstens. */
export const DEFAULT_LOG_LINES = 100;
export const MAX_LOG_LINES = 500;

export function createInspectClient(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): InspectClient {
  const call = async (path: string, init?: RequestInit): Promise<unknown> => {
    const res = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}${path}`, {
      ...init,
      signal: AbortSignal.timeout(SYSTEM_LOOK_TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: unknown };
    if (!res.ok) {
      const reason = typeof data.error === "string" ? data.error : `HTTP ${res.status}`;
      throw new Error(reason);
    }
    return data;
  };
  return {
    async list() {
      const data = (await call("/containers")) as { containers?: DockerContainer[] };
      return data.containers ?? [];
    },
    async logs(service, tail) {
      const data = (await call(
        `/containers/${encodeURIComponent(service)}/logs?tail=${encodeURIComponent(String(tail))}`,
      )) as { logs?: string };
      return data.logs ?? "";
    },
    async stats(service) {
      const data = (await call(
        `/containers/${encodeURIComponent(service)}/stats`,
      )) as Partial<ContainerStatsSample>;
      return {
        memoryBytes: data.memoryBytes ?? 0,
        cpuTotalUsage: data.cpuTotalUsage ?? 0,
        cpuSystemUsage: data.cpuSystemUsage ?? 0,
        onlineCpus: data.onlineCpus ?? 1,
      };
    },
    async config(service) {
      return (await call(`/containers/${encodeURIComponent(service)}/config`)) as ContainerConfig;
    },
    async query(service, sql, database) {
      const data = (await call(`/containers/${encodeURIComponent(service)}/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(database ? { sql, database } : { sql }),
      })) as { database?: string; output?: string };
      return { database: data.database ?? database ?? "", output: data.output ?? "" };
    },
  };
}

export type SystemLookResult = { code: number; output: string };

export type SystemLookDeps = {
  /** null, wenn kein lesender Zugang eingerichtet ist (SYSTEM_INSPECT_URL). */
  client: InspectClient | null;
  /**
   * Wartet zwischen den zwei Messungen, aus denen sich die CPU-Last ergibt
   * (req-042: eine einzelne Aufnahme reicht dafür nicht). Für Tests ersetzbar.
   */
  sleep?: (ms: number) => Promise<void>;
  /** Für `erreichbar`: der Abruf und die Uhr. Für Tests ersetzbar. */
  fetchImpl?: typeof fetch;
  now?: () => number;
};

/**
 * Ob eine App antwortet — von hier aus über ihre öffentliche Adresse abgerufen,
 * also auf demselben Weg wie ein Besucher. Nur GET, nur http(s): ein Abruf,
 * kein Formular, keine Änderung.
 */
export async function checkResponds(
  rawUrl: string,
  deps: { fetchImpl?: typeof fetch; now?: () => number } = {},
): Promise<SystemLookResult> {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
  } catch {
    return { code: 2, output: `Keine gültige Adresse: ${rawUrl}` };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { code: 2, output: `Nur http- und https-Adressen: ${rawUrl}` };
  }
  const doFetch = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => Date.now());
  const started = now();
  try {
    const res = await doFetch(url.toString(), {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(SYSTEM_LOOK_TIMEOUT_MS),
    });
    const ms = Math.round(now() - started);
    // Den Rumpf nicht lesen: es geht ums Antworten, nicht um den Inhalt.
    await res.body?.cancel().catch(() => {});
    const verdict = res.ok ? "antwortet" : "antwortet, aber mit Fehler";
    return {
      code: res.ok ? 0 : 1,
      output: `${url.toString()} ${verdict}: HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""} nach ${ms} ms`,
    };
  } catch (err) {
    const ms = Math.round(now() - started);
    const cause = (err as { cause?: { code?: unknown } })?.cause?.code;
    const reason = typeof cause === "string" ? `${messageOf(err)} (${cause})` : messageOf(err);
    return { code: 1, output: `${url.toString()} antwortet NICHT: ${reason} (nach ${ms} ms)` };
  }
}

/** Abstand der zwei CPU-Messungen. */
export const CPU_SAMPLE_GAP_MS = 1_000;

export type ServiceUsage = { name: string; memoryBytes: number; cpuPercent: number | null };

/** Die Dienste nach Speicher absteigend, mit Summe — der größte zuerst. */
export function formatUsage(rows: ServiceUsage[], failed: string[] = []): string {
  if (rows.length === 0 && failed.length === 0) return "kein laufender Dienst";
  const sorted = [...rows].sort((a, b) => b.memoryBytes - a.memoryBytes);
  const width = Math.max(0, ...sorted.map((r) => r.name.length));
  const total = sorted.reduce((sum, r) => sum + r.memoryBytes, 0);
  const lines = sorted.map((r) => {
    const cpu = r.cpuPercent === null ? "CPU ?" : `CPU ${formatCpuPercent(r.cpuPercent)}`;
    return `${r.name.padEnd(width)}  ${formatMemory(r.memoryBytes).padStart(8)}  ${cpu}`;
  });
  const out = [`Speicher der Dienste, zusammen ${formatMemory(total)}:`, ...lines];
  if (failed.length > 0) out.push(`nicht messbar: ${failed.join(", ")}`);
  return out.join("\n");
}

export const SYSTEM_LOOK_USAGE = [
  `${SYSTEM_LOOK_COMMAND} — sieht nach, wie es dem laufenden System geht (nur lesend).`,
  ``,
  `  ${SYSTEM_LOOK_COMMAND} dienste                           welche Dienste (Container) es gibt und ob sie laufen`,
  `  ${SYSTEM_LOOK_COMMAND} meldungen <dienst> [n]            die letzten n Logzeilen eines Dienstes (Standard ${DEFAULT_LOG_LINES}, höchstens ${MAX_LOG_LINES})`,
  `  ${SYSTEM_LOOK_COMMAND} konfiguration <dienst>            Abbild, Befehl, Eingehängtes, Umgebung (Passwörter/Schlüssel als ***)`,
  `  ${SYSTEM_LOOK_COMMAND} speicher [dienst]                 Speicher und CPU-Last der laufenden Dienste (oder eines)`,
  `  ${SYSTEM_LOOK_COMMAND} erreichbar <adresse>              ob eine App unter ihrer Adresse antwortet (z.B. https://dev.appbaua.com)`,
  `  ${SYSTEM_LOOK_COMMAND} tabellen <db-dienst>              die Tabellen einer Datenbank`,
  `  ${SYSTEM_LOOK_COMMAND} abfrage <db-dienst> "<SELECT …>"  eine lesende Abfrage (SELECT/WITH/TABLE/SHOW/EXPLAIN/VALUES)`,
  `  (tabellen und abfrage nehmen --datenbank <name>, wenn es nicht die Standard-Datenbank sein soll)`,
  ``,
  `<dienst> ist der Name aus \`${SYSTEM_LOOK_COMMAND} dienste\`, z.B. lgt-prod-db.`,
].join("\n");

/** Ein Dienst als eine Zeile: Name, Zustand, seit wann, Compose-Projekt. */
export function formatServices(containers: DockerContainer[]): string {
  if (containers.length === 0) return "keine Dienste gefunden";
  const width = Math.max(...containers.map((c) => c.name.length));
  const running = containers.filter((c) => c.state === "running").length;
  const lines = containers.map((c) => {
    const project = c.project ? `  [${c.project}]` : "";
    return `${c.name.padEnd(width)}  ${c.state || "?"}  ${c.status}${project}`.trimEnd();
  });
  return [`${running} von ${containers.length} Diensten laufen:`, ...lines].join("\n");
}

/** Holt `--name wert` aus den Argumenten; der Rest bleibt in Reihenfolge. */
function takeOption(args: string[], name: string): { rest: string[]; database?: string } {
  const at = args.indexOf(name);
  if (at === -1) return { rest: args };
  const value = args[at + 1];
  return { rest: [...args.slice(0, at), ...args.slice(at + 2)], database: value || undefined };
}

function fail(message: string): SystemLookResult {
  return { code: 1, output: message };
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Ein Aufruf des Werkzeugs: Argumente rein, Text raus. Wirft nie. */
export async function runSystemLook(
  args: string[],
  deps: SystemLookDeps,
): Promise<SystemLookResult> {
  const [command] = args;
  if (!command || command === "hilfe" || command === "--help" || command === "-h") {
    return { code: command ? 0 : 2, output: SYSTEM_LOOK_USAGE };
  }

  const client = deps.client;
  const needsClient = () =>
    fail(
      "Kein lesender Zugang zum Überwachungsdienst eingerichtet (SYSTEM_INSPECT_URL fehlt).",
    );

  try {
    switch (command) {
      case "dienste": {
        if (!client) return needsClient();
        return { code: 0, output: formatServices(await client.list()) };
      }
      case "meldungen": {
        const service = args[1];
        if (!service) return { code: 2, output: `Welcher Dienst? ${SYSTEM_LOOK_COMMAND} meldungen <dienst> [n]` };
        const asked = args[2] === undefined ? DEFAULT_LOG_LINES : Number(args[2]);
        if (!Number.isInteger(asked) || asked < 1) {
          return { code: 2, output: `Anzahl muss eine ganze Zahl ab 1 sein: ${args[2]}` };
        }
        if (!client) return needsClient();
        const lines = (await client.logs(service, Math.min(asked, MAX_LOG_LINES))).trimEnd();
        return { code: 0, output: lines || `${service} hat keine Meldungen geschrieben` };
      }
      case "erreichbar": {
        // Braucht den Überwachungsdienst nicht: abgerufen wird von hier aus,
        // über die öffentliche Adresse.
        if (!args[1]) return { code: 2, output: `Welche Adresse? ${SYSTEM_LOOK_COMMAND} erreichbar <adresse>` };
        return checkResponds(args[1], deps);
      }
      case "konfiguration": {
        const service = args[1];
        if (!service) return { code: 2, output: `Welcher Dienst? ${SYSTEM_LOOK_COMMAND} konfiguration <dienst>` };
        if (!client) return needsClient();
        // Der Agent hat schon maskiert; maskConfig hier noch einmal kostet
        // nichts und hält, falls ein älterer Agent unmaskiert antwortet.
        return { code: 0, output: formatContainerConfig(maskConfig(await client.config(service))) };
      }
      case "speicher": {
        if (!client) return needsClient();
        const only = args[1];
        const names = only
          ? [only]
          : (await client.list()).filter((c) => c.state === "running").map((c) => c.name);
        const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
        const sample = (name: string) => client.stats(name).catch(() => null);
        const first = await Promise.all(names.map(sample));
        await sleep(CPU_SAMPLE_GAP_MS);
        const second = await Promise.all(names.map(sample));
        const rows: ServiceUsage[] = [];
        const failed: string[] = [];
        names.forEach((name, i) => {
          const a = first[i];
          const b = second[i];
          const latest = b ?? a;
          if (!latest) {
            failed.push(name);
            return;
          }
          rows.push({
            name,
            memoryBytes: latest.memoryBytes,
            cpuPercent: a && b ? cpuPercentFromSamples(a, b) : null,
          });
        });
        if (only && rows.length === 0) return fail(`${only}: nicht messbar (läuft der Dienst?)`);
        return { code: 0, output: formatUsage(rows, failed) };
      }
      case "tabellen":
      case "abfrage": {
        const { rest, database } = takeOption(args.slice(1), "--datenbank");
        const service = rest[0];
        const sql = command === "tabellen" ? TABLES_SQL : rest.slice(1).join(" ");
        if (!service || !sql.trim()) {
          return {
            code: 2,
            output:
              command === "tabellen"
                ? `Welcher Datenbank-Dienst? ${SYSTEM_LOOK_COMMAND} tabellen <db-dienst>`
                : `Aufruf: ${SYSTEM_LOOK_COMMAND} abfrage <db-dienst> "<SELECT …>"`,
          };
        }
        // Vorab, damit die Meldung früh und verständlich kommt. Entschieden
        // wird trotzdem im health-agent — dieses Werkzeug ist nicht die Grenze.
        const check = checkReadOnlySql(sql);
        if (!check.ok) return fail(`Abfrage abgewiesen: ${check.reason}`);
        if (!client) return needsClient();
        const res = await client.query(service, check.sql, database);
        const out = res.output.replace(/^\s*\n/, "").trimEnd() || "(keine Ausgabe)";
        return { code: 0, output: `${service} / ${res.database}:\n${out}` };
      }
      default:
        return { code: 2, output: `Unbekannte Auskunft: ${command}\n\n${SYSTEM_LOOK_USAGE}` };
    }
  } catch (err) {
    return fail(`Überwachungsdienst: ${messageOf(err)}`);
  }
}

/**
 * Was Claude über das Werkzeug erfährt (req-055). Hängt an jedem Claude-Lauf
 * — Worker wie Chat —, sobald ein lesender Zugang eingerichtet ist; ohne ihn
 * gäbe es nichts, worauf der Hinweis zeigen könnte.
 */
export const SYSTEM_LOOK_HINT = [
  `Auf diesem Rechner gibt es das Kommando \`${SYSTEM_LOOK_COMMAND}\`. Damit siehst du nach,`,
  `wie es dem laufenden System geht, wenn du einen Fehler untersuchst oder danach`,
  `gefragt wirst. \`${SYSTEM_LOOK_COMMAND} hilfe\` zeigt alle Auskünfte. Es ist rein`,
  `lesend: Dienste neu starten, Datenbanken ändern oder Dateien außerhalb deiner`,
  `Arbeitskopie schreiben gehört nicht dazu und geht darüber auch nicht.`,
  `Nenne, was du darüber erfahren hast, in deiner Antwort.`,
].join(" ");

/** Ist ein lesender Zugang eingerichtet? Dann bekommt Claude den Hinweis. */
export function systemLookUrl(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const url = (env.SYSTEM_INSPECT_URL ?? "").trim();
  return url || null;
}
