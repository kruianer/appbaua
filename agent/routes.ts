// Die Aufrufe, die der Health-Agent überhaupt kennt (req-032). Eigene Datei
// ohne Nebenwirkungen: index.ts startet beim Laden einen Server, und diese
// Entscheidung soll ohne Server prüfbar sein.
//
// Sieben Formen, sonst nichts. Insbesondere gibt es keinen Weg, einen
// beliebigen Pfad an die Docker-Engine durchzureichen.

export type AgentRoute =
  | { kind: "list" }
  | { kind: "env"; id: string }
  | { kind: "exec"; id: string }
  | { kind: "logs"; id: string }
  | { kind: "restart"; id: string }
  // req-068: Eine Umgebung anhalten und wieder starten. Wie "restart" nur
  // auf Klick, deshalb POST und nur am Steuerungs-Port.
  | { kind: "stop"; id: string }
  | { kind: "start"; id: string }
  | { kind: "stats"; id: string }
  | { kind: "secrets" };

export function route(method: string, pathname: string): AgentRoute | null {
  if (method === "GET" && pathname === "/containers") return { kind: "list" };
  // Die Übersicht der Geheimnisse (req-056): Namen und Daten, nie ein Wert.
  // Am Steuerungs-Port, weil nur die App sie zeigt — der Worker braucht sie nicht.
  if (method === "GET" && pathname === "/secrets") return { kind: "secrets" };
  const m = pathname.match(
    /^\/containers\/([^/]+)\/(env|exec|logs|restart|stop|start|stats)$/,
  );
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  if (m[2] === "env" && method === "GET") return { kind: "env", id };
  if (m[2] === "exec" && method === "POST") return { kind: "exec", id };
  // Nur lesend, deshalb GET (req-035).
  if (m[2] === "logs" && method === "GET") return { kind: "logs", id };
  if (m[2] === "restart" && method === "POST") return { kind: "restart", id };
  // req-068: dasselbe Muster, ebenfalls nur auf ausdrücklichen Klick.
  if (m[2] === "stop" && method === "POST") return { kind: "stop", id };
  if (m[2] === "start" && method === "POST") return { kind: "start", id };
  // Speicher und CPU (req-042) — folgt demselben Muster, ebenfalls nur lesend.
  if (m[2] === "stats" && method === "GET") return { kind: "stats", id };
  return null;
}

// Der zweite, rein lesende Zugang (req-055). Über ihn sieht Claude — im
// nächtlichen Worker wie im Chat — nach, wie es dem laufenden System geht.
// Er hört auf einem EIGENEN Port und kennt nur Auskünfte: keinen Neustart,
// keinen Befehl, keine Umgebungsvariable im Klartext. Was hier fehlt, gibt es
// auf diesem Weg nicht, egal was Claude schickt.

export type InspectRoute =
  | { kind: "list" }
  | { kind: "logs"; id: string }
  | { kind: "query"; id: string }
  | { kind: "stats"; id: string }
  | { kind: "config"; id: string };

export function inspectRoute(method: string, pathname: string): InspectRoute | null {
  if (method === "GET" && pathname === "/containers") return { kind: "list" };
  const m = pathname.match(/^\/containers\/([^/]+)\/(logs|query|stats|config)$/);
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  if (m[2] === "logs" && method === "GET") return { kind: "logs", id };
  if (m[2] === "stats" && method === "GET") return { kind: "stats", id };
  // Die Konfiguration — maskiert, siehe agent/inspect.ts (req-055 AC9).
  if (m[2] === "config" && method === "GET") return { kind: "config", id };
  // POST nur, weil die Abfrage im Rumpf steht — ändern kann sie nichts
  // (lib/read-only-sql.ts, agent/inspect.ts).
  if (m[2] === "query" && method === "POST") return { kind: "query", id };
  return null;
}
