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
