import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

// Der Schlüssel zum Steuerungs-Port des health-agent (req-055).
//
// Der Agent hört seit req-055 auf zwei Ports: dem lesenden (Systemblick, für
// Worker und Chat) und dem steuernden (Neustart, Befehl, Umgebungsvariable —
// für die App). Beide sind im Compose-Netz für JEDEN Dienst erreichbar, also
// auch für den Worker, in dem Claude mit Bash und node arbeitet. Ohne Schlüssel
// könnte ein Claude-Lauf dort am lesenden Werkzeug vorbei einen Container neu
// starten — genau das, was req-055 ausschließt.
//
// Darum erzeugt der Agent bei jedem Start einen Zufallsschlüssel und legt ihn
// in ein Volume, das NUR er und die App eingehängt haben (docker-compose.yml).
// Die App schickt ihn mit jedem Aufruf mit; wer ihn nicht hat, bekommt 403.
//
// Grenze, offen benannt: Der Chat läuft im App-Container unter demselben
// Benutzer wie die App und kommt deshalb technisch an dieselbe Datei. Das
// trennt erst ein eigener Container für den Chat; für den Worker ist der
// Steuerungs-Port hiermit zu.

/** Der Kopf, in dem die App den Schlüssel mitschickt. */
export const AGENT_KEY_HEADER = "x-agent-key";

export function createAgentKey(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Den Schlüssel aus der Datei lesen, oder null. Bei JEDEM Aufruf neu: nach
 * einem Neustart des Agenten gilt ein neuer, und die App soll ihn ohne eigenen
 * Neustart finden.
 */
export function readAgentKey(file: string | undefined, read = readFileSync): string | null {
  if (!file) return null;
  try {
    const key = read(file, "utf8").trim();
    return key || null;
  } catch {
    return null;
  }
}

/**
 * Darf dieser Aufruf an den Steuerungs-Port? Ohne eingerichteten Schlüssel
 * (lokale Entwicklung) ja; mit Schlüssel nur bei exakter Übereinstimmung.
 */
export function controlAllowed(expected: string | null, given: string | string[] | undefined): boolean {
  if (expected === null) return true;
  if (typeof given !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
