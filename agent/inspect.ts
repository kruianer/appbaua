// Was der lesende Zugang des Health-Agents auf einen Aufruf antwortet
// (req-055). Eigene Datei ohne Nebenwirkungen — wie routes.ts —, damit die
// Antworten ohne Server und ohne Docker prüfbar sind; index.ts reicht nur
// durch.
//
// Alles, was hier hinausgeht, ist bereinigt: der Aufrufer ist Claude, und was
// Claude sieht, steht danach im Verlauf oder im Gespräch.

import type { DockerClient } from "../lib/docker";
import { redact } from "../lib/redact";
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
};

export async function handleInspect(
  docker: DockerClient,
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
  }
}
