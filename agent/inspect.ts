// Was der lesende Zugang des Health-Agents auf einen Aufruf antwortet
// (req-055). Eigene Datei ohne Nebenwirkungen — wie routes.ts —, damit die
// Antworten ohne Server und ohne Docker prüfbar sind; index.ts reicht nur
// durch.
//
// Alles, was hier hinausgeht, ist bereinigt: der Aufrufer ist Claude, und was
// Claude sieht, steht danach im Verlauf oder im Gespräch.

import type { DockerClient } from "../lib/docker";
import { type ContainerConfig, maskConfig } from "../lib/container-config";
import { redact } from "../lib/redact";
import { checkReadOnlySql, cleanQueryOutput, readOnlyPsql } from "../lib/read-only-sql";
import type { InspectRoute } from "./routes";

/** Obergrenze der Logzeilen je Aufruf — dieselbe wie am Steuerungs-Port. */
export const MAX_INSPECT_LOG_LINES = 500;

/** Wie viele Logzeilen gelten, wenn der Aufrufer nichts oder Unsinn schickt. */
export function clampTail(raw: string | null): number {
  const asked = Number(raw ?? MAX_INSPECT_LOG_LINES);
  return Number.isFinite(asked)
    ? Math.min(MAX_INSPECT_LOG_LINES, Math.max(1, Math.floor(asked)))
    : MAX_INSPECT_LOG_LINES;
}

export type InspectRequest = {
  /** ?tail= der Anfrage, sofern angegeben. */
  tail: string | null;
  /** Der Rumpf der Anfrage (nur bei einer Abfrage). */
  body?: string;
};

/** Ein Datenbankname — und nicht etwa eine Verbindungsangabe zu einem anderen Rechner. */
const DATABASE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** Was der lesende Zugang von Docker braucht — samt der rohen Konfiguration. */
export type InspectDocker = DockerClient & { config(id: string): Promise<ContainerConfig> };

export async function handleInspect(
  docker: InspectDocker,
  target: InspectRoute,
  req: InspectRequest,
): Promise<unknown> {
  switch (target.kind) {
    case "list":
      return { containers: await docker.list() };
    case "logs":
      // Bereinigt, BEVOR es den Agenten verlässt: ein Zugangsschlüssel, den
      // ein fremder Dienst in sein Log schreibt, soll weder im Verlauf noch im
      // Gespräch landen.
      return { logs: redact(await docker.logs(target.id, clampTail(req.tail))) };
    case "stats":
      return docker.stats(target.id);
    case "config":
      // AC9: KEIN Passwort, KEIN Zugangsschlüssel — maskiert hier, bevor die
      // Antwort den Agenten verlässt, nicht erst beim Anzeigen.
      return maskConfig(await docker.config(target.id));
    case "query": {
      const parsed = JSON.parse(req.body || "{}") as { sql?: unknown; database?: unknown };
      if (typeof parsed.sql !== "string") throw new Error("sql fehlt");
      // Entschieden wird HIER, an der Grenze — das Werkzeug prüft vorab nur,
      // um eine verständliche Meldung früher zu geben.
      const check = checkReadOnlySql(parsed.sql);
      if (!check.ok) throw new Error(`Abfrage abgewiesen: ${check.reason}`);
      // Benutzer und Datenbank aus der Umgebung des DB-Containers, so wie das
      // postgres-Abbild sie anlegt. Sie verlassen den Agenten nicht als Wert
      // einer Umgebungsvariablen, nur als Name der befragten Datenbank.
      const user = (await docker.env(target.id, "POSTGRES_USER")) || "postgres";
      const asked = typeof parsed.database === "string" ? parsed.database.trim() : "";
      const database = asked || (await docker.env(target.id, "POSTGRES_DB")) || user;
      if (!DATABASE_NAME.test(database)) throw new Error(`ungültiger Datenbankname: ${database}`);
      const res = await docker.exec(target.id, readOnlyPsql(user, database, check.sql));
      const output = redact(cleanQueryOutput(res.output));
      if (res.exitCode !== 0) throw new Error(output || "Abfrage fehlgeschlagen");
      return { database, output };
    }
  }
}
