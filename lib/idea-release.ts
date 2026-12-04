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
