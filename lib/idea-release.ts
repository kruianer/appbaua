import { criteriaOf } from "./acceptance-criteria";

// req-058: aus einer freigegebenen Idee wird ein Requirement.
//
// Der Betreiber gibt eine Idee frei, indem er sie nach delivery/idea/ready/
// schiebt — dieselbe Geste wie draft/ → ready/ bei einem Requirement. Der
// Worker lässt Claude daraus ein Requirement schreiben, das in
// delivery/requirements/draft/ landet und dort auf die Freigabe wartet; es
// geht nie direkt in Arbeit.
//
// Ob ein Requirement entstanden ist, entscheidet — wie beim Ideen-Task und
// beim Selbstauftrag — der Ordner, nicht Claudes Formulierung.

/** Was der Verlauf sagt, wenn aus einer Idee ein Requirement entstanden ist. */
export const REQUIREMENT_FROM_IDEA_LABEL = "Requirement aus Idee";

/** Wovon der Verlauf spricht, wenn ein Entwurf keine Abnahmekriterien hat. */
export const NO_CRITERIA_MESSAGE = "Requirement ohne Abnahmekriterien verworfen";

/**
 * Hat der Entwurf Abnahmekriterien (AC2)? Ein Requirement ohne sie ist genau
 * das, was eine Idee schon war — ein Gedanke, kein prüfbares Verhalten.
 */
export function hasCriteria(md: string): boolean {
  return criteriaOf(md).length > 0;
}

/**
 * Der Entwurf mit seiner Herkunft (AC3): Wo die Idee liegt, wenn der Lauf
 * fertig ist (`origin`, in done/), steht darin. Nennt Claude die Idee unter
 * ihrem Zwischenstand-Pfad (`claimed`, in in-progress/), wird der ersetzt —
 * den gibt es nach dem Lauf nicht mehr. Fehlt sie ganz, hängt der Worker
 * einen Abschnitt "# Herkunft" an, statt sich auf die Formulierung zu
 * verlassen.
 */
export function withOrigin(md: string, claimed: string, origin: string): string {
  const fixed = md.split(claimed).join(origin);
  if (fixed.includes(origin)) return fixed;
  return `${fixed.replace(/\s*$/, "")}\n\n# Herkunft\n\nIdee \`${origin}\`.\n`;
}

/** Kennzeile in Claudes Antwort: die Idee widerspricht der Vision (AC6). */
export const AGAINST_VISION_MARKER = "VERWORFEN:";
/** Kennzeile in Claudes Antwort: das beschreibt Gebautes (AC7). */
export const ALREADY_BUILT_MARKER = "SCHON GEBAUT:";

/** Wohin eine Idee geht, die der Vision widerspricht — nicht zu den umgesetzten. */
export const REJECTED_IDEA_DIR = "delivery/idea/verworfen";

export type IdeaVerdict = {
  kind: "against-vision" | "already-built";
  reason: string;
};

/**
 * Warum aus der Idee KEIN Requirement wurde, gelesen aus Claudes Antwort —
 * oder null, wenn darin keine der beiden Kennzeilen steht. Dann hat Claude
 * weder geliefert noch begründet abgelehnt, und das ist ein Fehlschlag.
 */
export function ideaVerdict(answer: string): IdeaVerdict | null {
  for (const line of answer.split("\n")) {
    const text = line.trim().replace(/^[*_`]+|[*_`]+$/g, "");
    for (const [marker, kind] of [
      [AGAINST_VISION_MARKER, "against-vision"],
      [ALREADY_BUILT_MARKER, "already-built"],
    ] as const) {
      if (text.toUpperCase().startsWith(marker)) {
        const reason = text.slice(marker.length).replace(/^[*_`\s]+/, "").trim();
        return { kind, reason: reason || "ohne Begründung" };
      }
    }
  }
  return null;
}

/** Die Verlaufszeile zu einer abgelehnten Idee (AC6, AC7). */
export function verdictText(idea: string, verdict: IdeaVerdict): string {
  const why =
    verdict.kind === "against-vision"
      ? "widerspricht der Vision"
      : "ist bereits gebaut";
  return `Kein Requirement aus Idee ${idea}: ${why} — ${verdict.reason}`;
}
