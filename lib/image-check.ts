import { gateCommandsFrom, hasTool, splitCommand } from "./test-gate";

// Die Prüfung des Worker-Abbilds vor dem Ausrollen (req-054).
//
// Siebenmal in neun Monaten bekam der Worker eine neue Fassung, im Betrieb
// fehlte ihm ein Werkzeug, und es fiel erst auf, als er nicht mehr arbeiten
// konnte. Die Tests vor dem Ausrollen sehen das nie: sie laufen auf dem
// Runner, nicht im Abbild. Deshalb läuft diese Prüfung IM neu gebauten
// Worker-Abbild selbst (`npm run image-check`, gestartet über
// `docker compose run worker`) — mit dessen PATH, dessen Benutzer und dessen
// Umgebung, also genau so, wie der Worker danach dort laufen wird.
//
// Welche Werkzeuge nötig sind, kommt aus derselben Quelle wie die Prüfung vor
// jedem Lauf (req-052): `gateCommandsFrom` auf die delivery/stack.md jedes
// Repos. Es gibt keine zweite Liste, die gepflegt werden müsste.

/** Ein Werkzeug, das mindestens ein Repo braucht, und ob das Abbild es hat. */
export type CheckedTool = {
  tool: string;
  /** Die Repos, deren Befehle es brauchen — damit klar ist, wen es trifft. */
  repos: string[];
  present: boolean;
};

export type ImageCheckResult = {
  /** Alle geprüften Werkzeuge, sortiert nach Name (AC: erkennbar, was geprüft wurde). */
  checked: CheckedTool[];
  /** Die fehlenden Werkzeuge — nicht leer heißt: nicht ausrollen. */
  missing: string[];
  /** Repos, deren stack.md nicht gelesen werden konnte, mit Grund. */
  unreadable: { repo: string; reason: string }[];
};

/** Was die Prüfung über ein Repo weiß: seine stack.md, oder warum es keine gibt. */
export type RepoStack =
  | { repo: string; stack: string | null }
  | { repo: string; error: string };

/**
 * Die Werkzeuge, die die Befehle der Repos brauchen, je Werkzeug mit den Repos,
 * die es brauchen.
 *
 * Bewusst NICHT dabei:
 *  - Programme mit Pfad (`./gradlew`): die bringt das Repo selbst mit, nicht
 *    das Abbild.
 *  - Befehle mit Shell-Syntax: die führt der Worker gar nicht erst aus
 *    (req-052 meldet sie vor dem Lauf) — daran ändert kein Abbild etwas, und
 *    ein Ausrollen anzuhalten würde nichts reparieren.
 */
export function toolsNeeded(stacks: RepoStack[]): Map<string, string[]> {
  const needs = new Map<string, string[]>();
  for (const entry of stacks) {
    if ("error" in entry) continue;
    for (const command of gateCommandsFrom(entry.stack)) {
      const parts = splitCommand(command);
      if (!parts || parts.cmd.includes("/")) continue;
      const repos = needs.get(parts.cmd) ?? [];
      if (!repos.includes(entry.repo)) repos.push(entry.repo);
      needs.set(parts.cmd, repos);
    }
  }
  return needs;
}

/**
 * Prüft, ob die Umgebung, in der diese Funktion läuft, jedes benötigte
 * Werkzeug hat. Das Nachschlagen ist dasselbe wie vor jedem Lauf (`hasTool`,
 * über PATH) — nur eben im neuen Abbild statt im laufenden Worker.
 */
export async function checkImage(
  stacks: RepoStack[],
  lookup: (program: string) => Promise<boolean> = (p) => hasTool(p, process.cwd()),
): Promise<ImageCheckResult> {
  const checked: CheckedTool[] = [];
  const needs = [...toolsNeeded(stacks)].sort(([a], [b]) => a.localeCompare(b));
  for (const [tool, repos] of needs) {
    const present = await lookup(tool).catch(() => false);
    checked.push({ tool, repos, present });
  }
  return {
    checked,
    missing: checked.filter((c) => !c.present).map((c) => c.tool),
    unreadable: stacks.flatMap((s) =>
      "error" in s ? [{ repo: s.repo, reason: s.error }] : [],
    ),
  };
}

/** Darf das Abbild ausgerollt werden? Nur, wenn kein Werkzeug fehlt. */
export function imageCheckPasses(result: ImageCheckResult): boolean {
  return result.missing.length === 0;
}

/** Die Überschrift des Ergebnisses — sagt in einer Zeile, wie es ausging. */
export function imageCheckHeadline(result: ImageCheckResult): string {
  if (imageCheckPasses(result)) {
    return "Worker-Abbild geprüft: alle Werkzeuge vorhanden — wird ausgerollt";
  }
  return `Worker-Abbild NICHT ausgerollt — Werkzeug fehlt: ${result.missing.join(", ")}`;
}

/**
 * Das Ergebnis als Markdown für die Zusammenfassung des Deploy-Laufs: oben,
 * wie es ausging und was fehlt, darunter JEDES geprüfte Werkzeug mit den
 * Repos, die es brauchen.
 */
export function formatImageCheck(result: ImageCheckResult): string {
  const lines = [`## ${imageCheckHeadline(result)}`, ""];
  if (result.checked.length === 0) {
    lines.push("Keines der aktiven Repos nennt einen Install- oder Test-Befehl — nichts zu prüfen.");
  } else {
    lines.push("| Werkzeug | gebraucht von | im Abbild |", "|---|---|---|");
    for (const c of result.checked) {
      lines.push(`| ${c.tool} | ${c.repos.join(", ")} | ${c.present ? "vorhanden" : "FEHLT"} |`);
    }
  }
  if (result.unreadable.length > 0) {
    lines.push("", "Nicht geprüft, weil die stack.md nicht lesbar war:");
    for (const u of result.unreadable) lines.push(`- ${u.repo}: ${u.reason}`);
  }
  return lines.join("\n") + "\n";
}

/**
 * Die Fehlerzeilen, die GitHub Actions als Anmerkung am Lauf anzeigt — eine je
 * fehlendem Werkzeug, mit den Repos, die es brauchen.
 */
export function imageCheckAnnotations(result: ImageCheckResult): string[] {
  return result.checked
    .filter((c) => !c.present)
    .map(
      (c) =>
        `::error title=Werkzeug fehlt im Worker-Abbild::${c.tool} fehlt (gebraucht von ${c.repos.join(", ")}) — der Worker wird nicht ausgerollt, die bisherige Fassung läuft weiter.`,
    );
}
