import {
  DEV_PROOF_MARKER,
  proofSkippedText,
  NO_VERDICT_REASON,
  type DevCommitState,
  type DevProof,
  type DevProofVerdict,
  STATE_PATHS,
  VERSION_PATH,
} from "./dev-proof";
import { PAGE_SECTIONS, pageItems } from "./guide";
import { requirementLabel } from "./page-deploy";
import { PROOF_KEY_HEADER, PROOF_SESSION_PATH } from "./proof-access";
import { DEV_PROOF_KEY_ENV, noProofKeyLines } from "./claude-runner";

// req-075: Ein Nachweis in dev je Handbuchseite statt je Requirement.
//
// Ein Requirement einer Seite mit `LAUFZEITVERHALTEN: ja` löst keinen eigenen
// Deploy mehr aus. Es wartet — mit seiner .md in in-progress/ — auf seine
// Seite wie jedes andere. Ist die Seite ausgeliefert und liefert dev ihren
// Stand aus, weist EIN Lauf alle Requirements der Seite nach, die einen
// Nachweis brauchen, und spielt dabei die Beispiele der Handbuchseite durch.
// Das Ergebnis meldet er je Requirement; scheitert eines, betrifft das nur
// dieses.
//
// Hier steht nur Logik ohne Seiteneffekte; den Ablauf macht page-step.ts.

/** Die Beispiele einer Handbuchseite (`## Beispiele`), leer ohne Abschnitt. */
export function pageExamples(pageMd: string | null): string[] {
  return pageMd ? pageItems(pageMd, PAGE_SECTIONS.examples) : [];
}

/** Ein Requirement, das der Seiten-Nachweis prüft. */
export type ProofItem = { md: string; rel: string };

/**
 * Der Prompt für den EINEN Nachweis-Lauf einer Seite. Er nennt alle
 * Requirements, die einen Nachweis brauchen, und die Beispiele der Seite als
 * Ablauf, und verlangt das Urteil je Requirement auf einer eigenen Zeile.
 */
export function pageProofPrompt(args: {
  chapter: string;
  pagePath: string;
  items: ProofItem[];
  examples: string[];
  devUrl: string;
  commit: string | null;
  deployed?: DevCommitState;
  hasAccessKey?: boolean;
}): string {
  const deployed = args.deployed ?? { state: "unbekannt" as const };
  const stateLines =
    deployed.state === "läuft"
      ? [
          `- Die Seite ist mit dem Stand ${args.commit} nach dev ausgeliefert worden, und dev liefert ihn`,
          `  nachweislich aus: ${args.devUrl}${deployed.path ?? VERSION_PATH} meldet ${deployed.running}. Belege das im Ergebnis.`,
        ]
      : [
          args.commit
            ? `- Die Seite ist eben mit dem Stand ${args.commit} nach dev ausgeliefert worden.`
            : `- Die Seite ist eben nach dev ausgeliefert worden.`,
          `  dev meldet unter ${STATE_PATHS.join(" und ")} keinen Stand, er ist also nicht bestätigt. Warte NICHT auf`,
          `  einen Deploy — prüfe, was dort gerade läuft, und schreibe, ob und woran du den Stand erkannt`,
          `  hast. Läuft dort nachweislich noch der alte Stand, ist der Nachweis für alle Requirements`,
          `  misslungen.`,
        ];
  const accessLines = args.hasAccessKey
    ? [
        `- Seiten hinter der Anmeldung: Der Nachweis-Schlüssel steht in der Umgebungsvariable`,
        `  $${DEV_PROOF_KEY_ENV}. Benutze ihn NUR über diese Variable, gib ihn nie aus und schreibe ihn`,
        `  in keine Datei. Wie die App ihn annimmt, steht — falls vorhanden — im Abschnitt`,
        `  "Nachweis-Zugang" der delivery/devops.md dieses Repos; bei appbaua ist es`,
        `  POST ${args.devUrl}${PROOF_SESSION_PATH} mit dem Kopf "${PROOF_KEY_HEADER}: $${DEV_PROOF_KEY_ENV}",`,
        `  danach gilt das gesetzte Sitzungs-Cookie.`,
      ]
    : noProofKeyLines();
  const exampleLines =
    args.examples.length > 0
      ? [
          `Die Beispiele unter "## Beispiele" in ${args.pagePath} beschreiben die Seite aus Sicht des`,
          `Nutzers. Spiele JEDES davon in dev als Ablauf durch — mach aus dem Satz die Schritte, die ein`,
          `Nutzer dort tun würde, und prüfe, ob herauskommt, was das Beispiel sagt:`,
          ``,
          ...args.examples.map((e, i) => `${i + 1}. ${e}`),
          ``,
        ]
      : [
          `${args.pagePath} nennt keine Beispiele — prüfe die Akzeptanzkriterien der Requirements direkt.`,
          ``,
        ];
  const labels = args.items.map((i) => requirementLabel(i.md));
  return [
    `Weise in der dev-Umgebung nach, dass die Handbuchseite "${args.chapter}" dort wirklich so`,
    `funktioniert, wie ihre Requirements es beschreiben — grüne Tests genügen hier nicht.`,
    `Es ist EIN Nachweis-Lauf für die ganze Seite. Nachzuweisen sind:`,
    ``,
    ...args.items.map((i) => `- ${requirementLabel(i.md)}: ${i.rel}`),
    ``,
    ...exampleLines,
    `- dev-Umgebung: ${args.devUrl}. Prüfe AUSSCHLIESSLICH dagegen, NIE gegen prod.`,
    ...stateLines,
    `- Prüfe je Requirement jedes Kriterium, das laufendes Verhalten beschreibt, in dev selbst —`,
    `  mit HTTP-Aufrufen, einem Browser, den Logs der Umgebung. Ordne jedes durchgespielte Beispiel`,
    `  den Requirements zu, deren Kriterien es berührt.`,
    ...accessLines,
    `- Was du geprüft hast, belegst du (was aufgerufen, was gesehen). Was du NICHT prüfen konntest,`,
    `  nennst du beim Namen — mit dem Grund.`,
    `- Ändere KEINEN Code, committe und pushe NICHTS. Du prüfst, du reparierst nicht.`,
    `- Schreibe in deine Antwort KEINEN Zugangsschlüssel, kein Passwort, keinen Token und kein Cookie —`,
    `  auch nicht gekürzt. Nenne stattdessen, DASS du dich angemeldet hast.`,
    ``,
    `Beende deine letzte Antwort mit GENAU einer Zeile je Requirement, in dieser Form:`,
    ``,
    ...labels.map((l) => `${DEV_PROOF_MARKER} ${l}: <Urteil> — <was du festgestellt hast>`),
    ``,
    `<Urteil> ist "gelungen", "misslungen", "ohne Zugang" (alles, was du prüfen konntest, stimmte,`,
    `und der Rest scheiterte NUR daran, dass du nicht hinter die Anmeldung kamst) oder`,
    `"unerreichbar" (wenn dev nicht antwortet). Danach auf derselben Zeile in einem bis wenigen`,
    `Sätzen, was du für DIESES Requirement aufgerufen und gesehen hast und welche Beispiele dazu`,
    `gehörten. Der Betreiber liest das vor der Abnahme.`,
    `Arbeite vollständig autonom; frage nichts.`,
  ].join("\n");
}

const VERDICT_WORD = /^(gelungen|misslungen|unerreichbar|ohne[ \t]+zugang)\b/i;

/**
 * Die Urteile des Seiten-Nachweises je Requirement. Ein Requirement, für das
 * der Lauf keine Zeile meldet, ist nicht nachgewiesen — ein Lauf, der nichts
 * sagt, hat nichts gezeigt.
 */
export function parsePageProof(report: string, mds: string[]): Map<string, DevProof> {
  const found = new Map<string, DevProof>();
  const marker = DEV_PROOF_MARKER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const line = new RegExp(`^[\\s*]*${marker}[\\s*]*((?:req|bug)-\\d+)[\\s*]*[:—-]?[\\s*]*(.*)$`, "gim");
  for (const m of report.matchAll(line)) {
    const label = m[1].toLowerCase();
    const rest = m[2].replace(/^\**/, "").trim();
    const w = rest.match(VERDICT_WORD);
    if (!w) {
      found.set(label, { verdict: "misslungen", findings: NO_VERDICT_REASON });
      continue;
    }
    const word = w[1].toLowerCase().replace(/\s+/g, " ");
    const verdict = (word === "ohne zugang" ? "ohne Zugang" : word) as DevProofVerdict;
    const findings = rest
      .slice(w[0].length)
      .replace(/^\**[ \t]*[:—-]?[ \t]*/, "")
      .trim();
    found.set(label, { verdict, findings });
  }
  const out = new Map<string, DevProof>();
  for (const md of mds) {
    const label = requirementLabel(md).toLowerCase();
    out.set(md, found.get(label) ?? { verdict: "misslungen", findings: NO_VERDICT_REASON });
  }
  return out;
}

/** Was der Verlauf über ein Requirement im Seiten-Nachweis sagt. */
export function pageProofLine(md: string, text: string): string {
  return `${requirementLabel(md)}: ${text}`;
}

/** Was der Verlauf über ein fertiges Requirement sagt, das auf den Nachweis seiner Seite wartet. */
export function pageProofPendingText(chapter: string): string {
  return `Nachweis in dev folgt mit der Seite ${chapter}`;
}

/** Was der Verlauf sagt, wenn der Seiten-Nachweis für alle Requirements an dev scheitert. */
export function pageDevDownText(chapter: string, mds: string[], reason: string): string {
  return `Nachweis der Seite ${chapter} nicht möglich — ${reason}; ${mds.map(requirementLabel).join(", ")} nach failed/`;
}

/**
 * req-080: Was der Verlauf sagt, wenn der Seiten-Nachweis mangels
 * Voraussetzungen gar nicht begonnen wurde — jede fehlende einzeln, und dass
 * die Requirements trotzdem fertig sind ("ohne Zugang" zählt als erbracht).
 */
export function pageProofSkippedText(chapter: string, mds: string[], missing: string[]): string {
  return `Seite ${chapter}: ${proofSkippedText(missing)}; ${mds.map(requirementLabel).join(", ")} nach done/`;
}
