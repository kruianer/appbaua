import http from "node:http";
import type { DockerContainer } from "./health";
import { AGENT_KEY_HEADER, readAgentKey } from "./agent-key";
import { type ContainerConfig, type RawContainerJson, mapContainerConfig } from "./container-config";
import type { SecretSource } from "./secret-inventory";

// Zugriff auf die Docker-Engine für die Zustandsübersicht (req-032): auflisten,
// eine Umgebungsvariable lesen, einen Befehl ausführen, einen Container neu
// starten.
//
// Gesprochen wird die HTTP-API der Engine über ihren Unix-Socket. Es gibt dafür
// keine Abhängigkeit im Projekt und braucht auch keine: die vier Aufrufe sind
// vier GET/POST auf einen lokalen Socket.
//
// WER den Socket haben darf, ist die eigentliche Entscheidung hier. Nicht die
// App: bug-005 hat den Lesebereich des einzigen internetzugewandten Prozesses
// klein gemacht, und der Socket wäre das genaue Gegenteil davon. Stattdessen
// hält ihn ein eigener, winziger Dienst (agent/index.ts, Compose-Dienst
// `health-agent`), der keinen Port veröffentlicht; die App spricht über das
// Compose-Netz mit ihm. Beide Seiten benutzen dieselbe Schnittstelle unten —
// createSocketDocker im Agenten, createRemoteDocker in der App.
//
// appbaua startet NIE von sich aus etwas neu (req-032): `restart` wird
// ausschließlich aus der Restart-Route heraus aufgerufen, also auf Klick.

/** Wo der Socket liegt; überschreibbar für abweichende Installationen. */
export const DEFAULT_SOCKET_PATH = "/var/run/docker.sock";

/** Kein Aufruf an die Engine darf die Seite aufhalten. */
export const DOCKER_TIMEOUT_MS = 5_000;

/**
 * Was `exec` überhaupt starten darf. Die Prüfungen brauchen genau diese zwei
 * Programme (req-032: Datenbank und Datenfluss); alles andere wäre eine
 * beliebige Befehlsausführung als root auf dem Host, und dafür gibt es hier
 * keinen Grund. Der Agent weist einen nicht gelisteten Befehl ab.
 */
export const ALLOWED_EXEC_COMMANDS = ["pg_isready", "psql"] as const;

export function isAllowedCommand(cmd: unknown): cmd is string[] {
  return (
    Array.isArray(cmd) &&
    cmd.length > 0 &&
    cmd.every((part) => typeof part === "string") &&
    (ALLOWED_EXEC_COMMANDS as readonly string[]).includes(cmd[0])
  );
}

export type ExecResult = { exitCode: number | null; output: string };

/**
 * Eine Momentaufnahme von Speicher und CPU (req-042). CPU ist dabei ROH —
 * total genutzte CPU-Zeit und verfügbare System-Zeit seit Containerstart —
 * weil sich eine Last in Prozent erst aus der Differenz ZWEIER solcher
 * Aufnahmen im Abstand ergibt, nicht aus einer einzelnen (siehe die
 * Constraints von req-042 und cpuPercentFromSamples in lib/container-overview).
 */
export type ContainerStatsSample = {
  memoryBytes: number;
  cpuTotalUsage: number;
  cpuSystemUsage: number;
  onlineCpus: number;
};

export interface DockerClient {
  /** Alle Container des Rechners, auch gestoppte. */
  list(): Promise<DockerContainer[]>;
  /**
   * EINE Umgebungsvariable eines Containers, oder null. Bewusst nicht die
   * ganze Umgebung: die KI-Prüfung braucht genau einen benannten Schlüssel,
   * und alles andere wäre ein Auszug aller Geheimnisse aller Apps.
   */
  env(id: string, name: string): Promise<string | null>;
  /** Einen erlaubten Befehl IM Container ausführen und die Ausgabe einsammeln. */
  exec(id: string, cmd: string[]): Promise<ExecResult>;
  /**
   * Die letzten `tail` Zeilen des Logs eines Containers (req-035). Nur lesend,
   * und immer begrenzt: ein Tageslog einer großen App will niemand durch den
   * Agenten schieben.
   */
  logs(id: string, tail: number): Promise<string>;
  /** Genau diesen einen Container neu starten — nur auf Klick (req-032). */
  restart(id: string): Promise<void>;
  /**
   * Genau diesen einen Container anhalten — nur auf Klick (req-068). Der
   * Container bleibt bestehen, seine Volumes auch: Angehalten ist nicht
   * entfernt, und `start` bringt ihn unverändert zurück.
   */
  stop(id: string): Promise<void>;
  /** Einen angehaltenen Container wieder starten (req-068). */
  start(id: string): Promise<void>;
  /** Speicher- und CPU-Momentaufnahme eines laufenden Containers (req-042). */
  stats(id: string): Promise<ContainerStatsSample>;
}

type RawContainer = {
  Id: string;
  Names?: string[];
  State?: string;
  Status?: string;
  Labels?: Record<string, string>;
};

/** Docker liefert Namen mit führendem Schrägstrich; der gehört nicht dazu. */
export function mapContainers(raw: RawContainer[]): DockerContainer[] {
  return raw
    .map((c) => ({
      id: c.Id,
      name: (c.Names?.[0] ?? "").replace(/^\//, ""),
      state: c.State ?? "",
      status: c.Status ?? "",
      project: c.Labels?.["com.docker.compose.project"] ?? "",
    }))
    .filter((c) => c.name !== "")
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** "KEY=value" aus `Config.Env` in eine Map. */
export function parseEnvList(list: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of list) {
    const idx = line.indexOf("=");
    if (idx > 0) out[line.slice(0, idx)] = line.slice(idx + 1);
  }
  return out;
}

type Response = { status: number; body: string; raw: Buffer };

/**
 * Docker rahmt die Ausgabe eines Logs in 8-Byte-Köpfe (Strom, Länge), sofern
 * der Container kein TTY hat. Ohne Entrahmen stehen diese Bytes mitten im Text.
 *
 * Sieht der Anfang nicht nach einem Rahmen aus, wird der Text unverändert
 * zurückgegeben — genau das liefert ein Container MIT TTY.
 */
export function demuxDockerLogs(raw: Buffer): string {
  const parts: string[] = [];
  let offset = 0;
  while (offset + 8 <= raw.length) {
    const stream = raw[offset];
    const framed =
      stream <= 2 && raw[offset + 1] === 0 && raw[offset + 2] === 0 && raw[offset + 3] === 0;
    if (!framed) return raw.toString("utf8");
    const size = raw.readUInt32BE(offset + 4);
    parts.push(raw.subarray(offset + 8, offset + 8 + size).toString("utf8"));
    offset += 8 + size;
  }
  return parts.length > 0 ? parts.join("") : raw.toString("utf8");
}

function request(
  socketPath: string,
  method: string,
  requestPath: string,
  payload?: unknown,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const body = payload === undefined ? null : JSON.stringify(payload);
    const req = http.request(
      {
        socketPath,
        method,
        path: requestPath,
        headers: body
          ? {
              "Content-Type": "application/json",
              "Content-Length": Buffer.byteLength(body),
            }
          : {},
        timeout: DOCKER_TIMEOUT_MS,
      },
      (res) => {
        // Roh eingesammelt: das Log kommt gerahmt und in Zeichen umgewandelt
        // wären seine Kopfbytes nicht mehr zu finden (req-035).
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
        });
        res.on("end", () => {
          const raw = Buffer.concat(chunks);
          resolve({ status: res.statusCode ?? 0, body: raw.toString("utf8"), raw });
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("Docker antwortet nicht")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

function expectOk(res: Response, what: string): Response {
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`${what}: HTTP ${res.status}`);
  }
  return res;
}

/**
 * Der Client für den laufenden Server. Jeder Aufruf wirft, wenn die Engine
 * nicht erreichbar ist — die Prüfungen fangen das ab und melden "unbekannt"
 * statt Rot: eine Prüfung, die nicht laufen konnte, hat nichts gefunden.
 */
export function createSocketDocker(
  socketPath: string = process.env.DOCKER_SOCKET || DEFAULT_SOCKET_PATH,
): DockerClient {
  return {
    async list() {
      const res = expectOk(
        await request(socketPath, "GET", "/containers/json?all=true"),
        "Container auflisten",
      );
      return mapContainers(JSON.parse(res.body) as RawContainer[]);
    },

    async env(id, name) {
      const res = expectOk(
        await request(socketPath, "GET", `/containers/${encodeURIComponent(id)}/json`),
        "Container lesen",
      );
      const parsed = JSON.parse(res.body) as { Config?: { Env?: string[] } };
      return parseEnvList(parsed.Config?.Env ?? [])[name] ?? null;
    },

    async exec(id, cmd) {
      if (!isAllowedCommand(cmd)) throw new Error(`Befehl nicht erlaubt: ${cmd[0]}`);
      // Tty: true lässt die Engine die Ausgabe roh liefern statt in Stdout/
      // Stderr-Rahmen gemultiplext — für einen einzeiligen Befehl ist das
      // genau das, was gebraucht wird.
      const created = expectOk(
        await request(socketPath, "POST", `/containers/${encodeURIComponent(id)}/exec`, {
          AttachStdout: true,
          AttachStderr: true,
          Tty: true,
          Cmd: cmd,
        }),
        "Befehl anlegen",
      );
      const execId = (JSON.parse(created.body) as { Id: string }).Id;
      const started = expectOk(
        await request(socketPath, "POST", `/exec/${execId}/start`, {
          Detach: false,
          Tty: true,
        }),
        "Befehl starten",
      );
      const inspect = expectOk(
        await request(socketPath, "GET", `/exec/${execId}/json`),
        "Befehl auswerten",
      );
      const info = JSON.parse(inspect.body) as { ExitCode: number | null };
      return { exitCode: info.ExitCode, output: started.body.trim() };
    },

    async logs(id, tail) {
      const res = expectOk(
        await request(
          socketPath,
          "GET",
          `/containers/${encodeURIComponent(id)}/logs?stdout=1&stderr=1&tail=${encodeURIComponent(
            String(Math.max(1, Math.floor(tail))),
          )}`,
        ),
        "Log lesen",
      );
      return demuxDockerLogs(res.raw);
    },

    async restart(id) {
      expectOk(
        await request(
          socketPath,
          "POST",
          `/containers/${encodeURIComponent(id)}/restart`,
        ),
        "Neustart",
      );
    },

    async stop(id) {
      expectOk(
        await request(
          socketPath,
          "POST",
          `/containers/${encodeURIComponent(id)}/stop`,
        ),
        "Anhalten",
      );
    },

    async start(id) {
      expectOk(
        await request(
          socketPath,
          "POST",
          `/containers/${encodeURIComponent(id)}/start`,
        ),
        "Starten",
      );
    },

    async stats(id) {
      // stream=false: EINE Antwort statt eines Dauerstroms. Die Prozentrechnung
      // selbst passiert erst mit der zweiten Aufnahme, in cpuPercentFromSamples.
      const res = expectOk(
        await request(
          socketPath,
          "GET",
          `/containers/${encodeURIComponent(id)}/stats?stream=false`,
        ),
        "Messwerte lesen",
      );
      const parsed = JSON.parse(res.body) as {
        memory_stats?: { usage?: number };
        cpu_stats?: {
          cpu_usage?: { total_usage?: number; percpu_usage?: number[] };
          system_cpu_usage?: number;
          online_cpus?: number;
        };
      };
      const cpu = parsed.cpu_stats ?? {};
      return {
        memoryBytes: parsed.memory_stats?.usage ?? 0,
        cpuTotalUsage: cpu.cpu_usage?.total_usage ?? 0,
        cpuSystemUsage: cpu.system_cpu_usage ?? 0,
        onlineCpus: cpu.online_cpus ?? cpu.cpu_usage?.percpu_usage?.length ?? 1,
      };
    },
  };
}

/**
 * Die Konfiguration eines Containers (req-055 AC9) — UNMASKIERT, so wie Docker
 * sie liefert. Bewusst nicht Teil von DockerClient: nur der lesende Zugang des
 * health-agent ruft das auf, und der maskiert, bevor etwas hinausgeht
 * (agent/inspect.ts). Die App braucht es nicht.
 */
export async function socketContainerConfig(
  id: string,
  socketPath: string = process.env.DOCKER_SOCKET || DEFAULT_SOCKET_PATH,
): Promise<ContainerConfig> {
  const res = expectOk(
    await request(socketPath, "GET", `/containers/${encodeURIComponent(id)}/json`),
    "Container lesen",
  );
  return mapContainerConfig(JSON.parse(res.body) as RawContainerJson);
}

/**
 * Die Umgebungen aller Container — für die Übersicht der Geheimnisse
 * (req-056). UNMASKIERT und deshalb, wie socketContainerConfig, nicht Teil von
 * DockerClient: nur der health-agent ruft das auf, und hinaus geht danach
 * ausschließlich Name, App, Umgebung und Datum (agent/secrets.ts).
 */
export async function socketSecretSources(
  socketPath: string = process.env.DOCKER_SOCKET || DEFAULT_SOCKET_PATH,
): Promise<SecretSource[]> {
  const listed = expectOk(
    await request(socketPath, "GET", "/containers/json?all=true"),
    "Container auflisten",
  );
  const raw = JSON.parse(listed.body) as RawContainer[];
  const sources: SecretSource[] = [];
  for (const c of raw) {
    const project = c.Labels?.["com.docker.compose.project"] ?? "";
    if (!project) continue;
    const res = expectOk(
      await request(socketPath, "GET", `/containers/${encodeURIComponent(c.Id)}/json`),
      "Container lesen",
    );
    const parsed = JSON.parse(res.body) as { Created?: string; Config?: { Env?: string[] } };
    // Compose vermerkt die env-Datei(en) des Aufrufs am Container; bei
    // mehreren durch Komma getrennt — das Datum der ersten genügt.
    const envFiles = c.Labels?.["com.docker.compose.project.environment_file"] ?? "";
    sources.push({
      project,
      container: (c.Names?.[0] ?? c.Id).replace(/^\//, ""),
      env: parseEnvList(parsed.Config?.Env ?? []),
      createdAt: parsed.Created ?? null,
      envFile: envFiles.split(",")[0]?.trim() || null,
    });
  }
  return sources;
}

/**
 * Der Client der App: dieselbe Schnittstelle, aber über das Compose-Netz zum
 * health-agent statt zum Socket. Die App selbst kommt damit nie an die Engine.
 */
export function createRemoteDocker(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
  /** Der Schlüssel zum Steuerungs-Port (req-055), je Aufruf neu gelesen. */
  agentKey: () => string | null = () => null,
): DockerClient {
  const call = async (path: string, init?: RequestInit): Promise<unknown> => {
    const key = agentKey();
    const res = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}${path}`, {
      ...init,
      headers: { ...(init?.headers as Record<string, string> | undefined), ...(key ? { [AGENT_KEY_HEADER]: key } : {}) },
      signal: AbortSignal.timeout(DOCKER_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`health-agent: HTTP ${res.status}`);
    return res.json();
  };
  const post = (path: string, payload?: unknown) =>
    call(path, {
      method: "POST",
      ...(payload === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }),
    });

  return {
    async list() {
      const data = (await call("/containers")) as { containers?: DockerContainer[] };
      return data.containers ?? [];
    },
    async env(id, name) {
      const data = (await call(
        `/containers/${encodeURIComponent(id)}/env?name=${encodeURIComponent(name)}`,
      )) as { value?: string | null };
      return data.value ?? null;
    },
    async exec(id, cmd) {
      const data = (await post(`/containers/${encodeURIComponent(id)}/exec`, {
        cmd,
      })) as ExecResult;
      return { exitCode: data.exitCode ?? null, output: data.output ?? "" };
    },
    async logs(id, tail) {
      const data = (await call(
        `/containers/${encodeURIComponent(id)}/logs?tail=${encodeURIComponent(
          String(Math.max(1, Math.floor(tail))),
        )}`,
      )) as { logs?: string };
      return data.logs ?? "";
    },
    async restart(id) {
      await post(`/containers/${encodeURIComponent(id)}/restart`);
    },
    async stop(id) {
      await post(`/containers/${encodeURIComponent(id)}/stop`);
    },
    async start(id) {
      await post(`/containers/${encodeURIComponent(id)}/start`);
    },
    async stats(id) {
      const data = (await call(
        `/containers/${encodeURIComponent(id)}/stats`,
      )) as Partial<ContainerStatsSample>;
      return {
        memoryBytes: data.memoryBytes ?? 0,
        cpuTotalUsage: data.cpuTotalUsage ?? 0,
        cpuSystemUsage: data.cpuSystemUsage ?? 0,
        onlineCpus: data.onlineCpus ?? 1,
      };
    },
  };
}

/**
 * Der Client für diesen Prozess: über den health-agent, sobald seine Adresse
 * gesetzt ist (so läuft es im Deploy), sonst direkt über den Socket — das ist
 * der Fall lokaler Entwicklung auf dem eigenen Rechner.
 */
export function createDockerClient(): DockerClient {
  const agent = (process.env.HEALTH_AGENT_URL ?? "").trim();
  if (!agent) return createSocketDocker();
  const keyFile = (process.env.HEALTH_AGENT_KEY_FILE ?? "").trim() || undefined;
  return createRemoteDocker(agent, fetch, () => readAgentKey(keyFile));
}
