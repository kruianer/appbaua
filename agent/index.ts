// Health-Agent (req-032): der einzige Prozess mit Zugriff auf den
// Docker-Socket. Er läuft als eigener Compose-Dienst ohne veröffentlichten
// Port und ist damit nur aus dem Compose-Netz erreichbar — also aus der App.
//
// Warum es ihn gibt: bug-005 hat den Lesebereich des internetzugewandten
// App-Containers klein gemacht. Der Docker-Socket dort wäre das genaue
// Gegenteil (wer mit der Engine reden darf, ist auf dem Host praktisch root).
// Also bekommt ihn ein Dienst, der sonst nichts kann und nichts sieht.
//
// Er nimmt genau sieben Aufrufe entgegen:
//   GET  /containers                 alle Container (auch gestoppte)
//   GET  /containers/:id/env?name=X  EINE Umgebungsvariable
//   POST /containers/:id/exec        ein Befehl aus der Erlaubnisliste
//   GET  /containers/:id/logs?tail=N die letzten N Logzeilen (req-035)
//   POST /containers/:id/restart     Neustart genau dieses Containers
//   POST /containers/:id/stop        Diesen Container anhalten (req-068)
//   POST /containers/:id/start       Ihn wieder starten (req-068)
//   GET  /containers/:id/stats       Speicher/CPU-Momentaufnahme (req-042)
//   GET  /secrets                    Namen der Geheimnisse, nie ein Wert (req-056)
// Alles andere ist 404. Insbesondere gibt es keinen Durchgriff auf die
// Engine-API und keinen Weg, einen beliebigen Befehl zu starten.
//
// Auf einem ZWEITEN Port (HEALTH_AGENT_INSPECT_PORT, req-055) hört er nur auf
// die lesenden Auskünfte, mit denen Claude im Worker und im Chat nachsieht,
// wie es dem System geht (siehe inspectRoute in routes.ts).

import { mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { AGENT_KEY_HEADER, controlAllowed, createAgentKey } from "../lib/agent-key";
import {
  createSocketDocker,
  isAllowedCommand,
  socketContainerConfig,
  socketSecretSources,
} from "../lib/docker";
import { clampTail, handleInspect } from "./inspect";
import { envFileChangedAt, fileLedgerStore, handleSecrets, memoryLedgerStore } from "./secrets";
import { inspectRoute, route } from "./routes";

const PORT = Number(process.env.HEALTH_AGENT_PORT || 3100);
const INSPECT_PORT = Number(process.env.HEALTH_AGENT_INSPECT_PORT || 3101);
const docker = createSocketDocker();

// Der Schlüssel zum Steuerungs-Port (req-055, lib/agent-key.ts): bei jedem
// Start neu, abgelegt im Volume, das nur die App mit eingehängt hat. Ohne
// HEALTH_AGENT_KEY_FILE (lokale Entwicklung) bleibt der Port offen wie bisher.
const KEY_FILE = (process.env.HEALTH_AGENT_KEY_FILE ?? "").trim();
let controlKey: string | null = null;
if (KEY_FILE) {
  controlKey = createAgentKey();
  mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  // Lesbar für den App-Benutzer (nicht root) — der Schutz liegt darin, wer
  // das Volume überhaupt eingehängt hat, nicht in den Dateirechten.
  writeFileSync(KEY_FILE, `${controlKey}\n`, { mode: 0o644 });
}

// Das Merkbuch der Geheimnisse (req-056): Abdruck und Datum je Geheimnis, im
// eigenen Volume. Ohne HEALTH_AGENT_DATA_DIR (lokale Entwicklung) nur im
// Speicher. HEALTH_AGENT_HOST_ROOT ist, wo der Agent die Host-Verzeichnisse
// der env-Dateien nur lesend sieht — für deren Änderungsdatum.
const DATA_DIR = (process.env.HEALTH_AGENT_DATA_DIR ?? "").trim();
const secretLedger = DATA_DIR ? fileLedgerStore(path.join(DATA_DIR, "secrets.json")) : memoryLedgerStore();
const HOST_ROOT = (process.env.HEALTH_AGENT_HOST_ROOT ?? "").trim();

type Handler = () => Promise<unknown>;


function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      text += chunk;
      // Ein Aufruf hier ist immer eine Handvoll Bytes; alles darüber ist ein
      // Fehler oder ein Angriff, und beides wird abgebrochen.
      if (text.length > 8192) reject(new Error("Anfrage zu groß"));
    });
    req.on("end", () => resolve(text));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://health-agent");
  const target = route(req.method ?? "GET", url.pathname);

  const send = (status: number, payload: unknown) => {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
  };

  if (!target) {
    send(404, { error: "unbekannter Aufruf" });
    return;
  }

  if (!controlAllowed(controlKey, req.headers[AGENT_KEY_HEADER])) {
    send(403, { error: "Steuerung nur für die App" });
    return;
  }

  const handlers: Record<string, Handler> = {
    list: async () => ({ containers: await docker.list() }),
    env: async () => {
      if (target.kind !== "env") return {};
      const name = url.searchParams.get("name") ?? "";
      if (!name) throw new Error("name fehlt");
      return { value: await docker.env(target.id, name) };
    },
    exec: async () => {
      if (target.kind !== "exec") return {};
      const body = JSON.parse((await readBody(req)) || "{}") as { cmd?: unknown };
      // Doppelt geprüft — auch der Socket-Client weist es ab. Hier steht die
      // Entscheidung aber an der Grenze, an der sie hingehört.
      if (!isAllowedCommand(body.cmd)) throw new Error("Befehl nicht erlaubt");
      return docker.exec(target.id, body.cmd);
    },
    logs: async () => {
      if (target.kind !== "logs") return {};
      // Immer begrenzt, auch wenn der Aufrufer nichts oder Unsinn schickt: der
      // Agent soll kein ganzes Tageslog durch das Compose-Netz schieben.
      return { logs: await docker.logs(target.id, clampTail(url.searchParams.get("tail"))) };
    },
    restart: async () => {
      if (target.kind !== "restart") return {};
      await docker.restart(target.id);
      return { restarted: target.id };
    },
    stop: async () => {
      if (target.kind !== "stop") return {};
      await docker.stop(target.id);
      return { stopped: target.id };
    },
    start: async () => {
      if (target.kind !== "start") return {};
      await docker.start(target.id);
      return { started: target.id };
    },
    stats: async () => {
      if (target.kind !== "stats") return {};
      return docker.stats(target.id);
    },
    secrets: () =>
      handleSecrets({
        scan: () => socketSecretSources(),
        store: secretLedger,
        now: () => new Date(),
        fileChangedAt: (envFile) => envFileChangedAt(HOST_ROOT, envFile),
      }),
  };

  try {
    send(200, await handlers[target.kind]());
  } catch (err) {
    send(400, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`[health-agent] hört auf ${PORT}`);
});

// Der lesende Zugang (req-055). Eigener Server, eigene Routentabelle: ein
// Aufruf, den inspectRoute nicht kennt, erreicht hier keinen Handler — auch
// dann nicht, wenn der Steuerungs-Port ihn kennt.
const inspectServer = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://health-agent");
  const target = inspectRoute(req.method ?? "GET", url.pathname);

  const send = (status: number, payload: unknown) => {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
  };

  if (!target) {
    send(404, { error: "unbekannter Aufruf — hier wird nur gelesen" });
    return;
  }

  try {
    send(
      200,
      await handleInspect({ ...docker, config: (id) => socketContainerConfig(id) }, target, {
        tail: url.searchParams.get("tail"),
        body: target.kind === "query" ? await readBody(req) : undefined,
      }),
    );
  } catch (err) {
    send(400, { error: err instanceof Error ? err.message : String(err) });
  }
});

inspectServer.listen(INSPECT_PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`[health-agent] lesender Zugang auf ${INSPECT_PORT}`);
});
