import { RELEASE_INFO_MARKER, extractReleaseInfo } from "./release-info";
import { REDACTED, redact } from "./redact";

// Nachweis des Laufzeitverhaltens in der dev-Umgebung (req-059). Pure Logik
// bis auf `probeDev`, das mit injizierbarem fetch/sleep arbeitet.
//
// Grüne Tests allein machen ein Requirement nicht fertig, wenn seine
// Abnahmekriterien beschreiben, wie sich etwas im laufenden Betrieb verhält:
// 22 von 43 Fehlern stammten aus genau solchen Requirements. Der Ablauf in
// execute-step.ts:
//
//  1. Der Arbeitslauf (fileTaskPrompt) stuft am Ende ein, ob die Kriterien
//     laufendes Verhalten beschreiben — Zeile RUNTIME_MARKER ja/nein. Die
//     Einstufung trifft der Worker an den Kriterien; der Betreiber pflegt
//     keine Kennzeichnung.
//  2. Ist ein Nachweis nötig, wird der Stand nach dev gepusht (das löst den
//     dev-Deploy aus), die dev-Umgebung muss antworten, und ein zweiter
//     Claude-Lauf (devProofPrompt) prüft die Kriterien dort — nur gegen dev,
//     nie gegen prod.
//  3. Was er festgestellt hat, landet im Verlauf — ohne Zugangsschlüssel und
//     Passwörter (devProofText). Gelingt der Nachweis nicht, ist das
//     Requirement nicht fertig und wird wie ein Paket mit roter Prüfung nach
//     failed/ geparkt.

/** Zeile, mit der der Arbeitslauf einstuft, ob die Kriterien laufendes Verhalten beschreiben. */
export const RUNTIME_MARKER = "LAUFZEITVERHALTEN:";

/** Marker, mit dem der Nachweis-Lauf sein Ergebnis meldet. */
export const DEV_PROOF_MARKER = "DEV-NACHWEIS:";

export type DevProofVerdict = "gelungen" | "misslungen" | "unerreichbar";

/** Wie der Verlauf einen gelungenen Nachweis einleitet. */
export const DEV_PROOF_OK_LABEL = "Nachweis in dev";

/** Wie der Verlauf einen misslungenen Nachweis einleitet. */
export const DEV_PROOF_FAILED_MESSAGE = "Nachweis in dev misslungen";

/** Wie der Verlauf eine nicht erreichbare dev-Umgebung einleitet (AC5). */
export const DEV_UNREACHABLE_MESSAGE = "dev-Umgebung nicht erreichbar";

/** Grund, wenn das Repo gar keine dev-URL nennt — dann gibt es nichts zu erreichen. */
export const NO_DEV_URL_REASON = "keine dev-URL in delivery/devops.md hinterlegt";

/** Grund, wenn der Nachweis-Lauf kein Ergebnis meldet. */
export const NO_VERDICT_REASON = "der Nachweis-Lauf hat kein Ergebnis gemeldet";

/**
 * Die Einstufung des Arbeitslaufs: "ja", "nein" oder null, wenn er keine
 * abgegeben hat. Gelesen wird nur der Teil VOR dem Release-Info-Marker — der
 * Rest ist Text für den Betreiber — und dort die letzte Nennung.
 */
export function runtimeBehaviour(report: string): "ja" | "nein" | null {
  const idx = report.lastIndexOf(RELEASE_INFO_MARKER);
  const head = idx === -1 ? report : report.slice(0, idx);
  const matches = [
    ...head.matchAll(/^\s*\**\s*LAUFZEITVERHALTEN:\**\s*(ja|nein)\b/gim),
  ];
  if (matches.length === 0) return null;
  return matches[matches.length - 1][1].toLowerCase() as "ja" | "nein";
}

/**
 * Braucht dieses abgeschlossene Requirement einen Nachweis aus dev?
 *
 * "ja" verlangt ihn, "nein" nicht (AC4). Fehlt die Einstufung, obwohl der Lauf
 * sich mit einer Release-Info für fertig erklärt, wird er trotzdem verlangt:
 * "fertig" ohne Angabe, worauf es sich stützt, ist genau die Lücke, die
 * req-059 schließt. Ohne Release-Info und ohne Einstufung bleibt es beim
 * bisherigen Verhalten.
 */
export function needsDevProof(report: string): boolean {
  const said = runtimeBehaviour(report);
  if (said === "ja") return true;
  if (said === "nein") return false;
  return extractReleaseInfo(report) !== null;
}

export type DevProof = { verdict: DevProofVerdict; findings: string };

/**
 * Das Ergebnis des Nachweis-Laufs aus seiner letzten Antwort. Fehlt der
 * Marker, ist der Nachweis misslungen — ein Lauf, der nichts meldet, hat
 * nichts nachgewiesen.
 */
export function parseDevProof(report: string): DevProof {
  const idx = report.lastIndexOf(DEV_PROOF_MARKER);
  if (idx === -1) return { verdict: "misslungen", findings: NO_VERDICT_REASON };
  const rest = report.slice(idx + DEV_PROOF_MARKER.length);
  const m = rest.match(/^\s*\**\s*(gelungen|misslungen|unerreichbar)\b\**[ \t]*[:—-]?/i);
  if (!m) return { verdict: "misslungen", findings: NO_VERDICT_REASON };
  const verdict = m[1].toLowerCase() as DevProofVerdict;
  const findings = rest.slice(m[0].length).trim();
  return { verdict, findings };
}

/**
 * Zugangsdaten-Formen, die über redact() hinaus in einem Nachweis auftauchen
 * können (AC6): wer gegen eine laufende App prüft, hantiert mit Logins,
 * Sitzungs-Cookies und API-Schlüsseln.
 */
const PROOF_RULES: [RegExp, string][] = [
  // passwort=…, password: …, api_key=…, token: …, secret=…, Kennwort …
  [
    /\b((?:pass(?:wor[dt])?|kennwort|pwd|secret|api[_-]?key|access[_-]?key|token|client[_-]?secret)\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi,
    `$1${REDACTED}`,
  ],
  // Cookie-/Set-Cookie-Header tragen die Sitzung — und damit den Zugang.
  [/\b((?:set-)?cookie:\s*)[^\n]+/gi, `$1${REDACTED}`],
  // -u user:pass bei curl
  [/(\s-u\s+)("[^"]*"|'[^']*'|\S+)/g, `$1${REDACTED}`],
  // Anthropic-/OpenAI-artige Schlüssel und JWTs
  [/\bsk-[A-Za-z0-9_-]{16,}/g, REDACTED],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g, REDACTED],
];

/** Den Nachweis von Zugangsschlüsseln und Passwörtern befreien (AC6). */
export function scrubProof(text: string, extraSecrets: string[] = []): string {
  let out = redact(text, extraSecrets);
  for (const [pattern, replacement] of PROOF_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Was der Verlauf über den Nachweis sagt: das Urteil und, was in dev
 * festgestellt wurde — auf eine Zeile gefaltet, damit der Eintrag lesbar
 * bleibt, und ohne Zugangsdaten.
 */
export function devProofText(proof: DevProof, extraSecrets: string[] = []): string {
  const findings = scrubProof(proof.findings, extraSecrets)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ");
  const label =
    proof.verdict === "gelungen"
      ? DEV_PROOF_OK_LABEL
      : proof.verdict === "unerreichbar"
        ? DEV_UNREACHABLE_MESSAGE
        : DEV_PROOF_FAILED_MESSAGE;
  return findings ? `${label}: ${findings}` : label;
}

export type ProbeResult = { ok: true } | { ok: false; reason: string };

/**
 * Antworten, die zwar vom Netz kommen, aber heißen, dass die App dahinter
 * nicht läuft: Gateway-Fehler des Proxys bzw. Cloudflare-Tunnels (530).
 */
const DOWN_STATUSES = new Set([502, 503, 504, 520, 521, 522, 523, 524, 530]);

export type ProbeDeps = {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Versuche insgesamt — der Deploy startet die App direkt nach dem Push neu. */
  attempts?: number;
  waitMs?: number;
  timeoutMs?: number;
};

/** Wie oft und wie lange die dev-Umgebung nach dem Push Zeit bekommt. */
export const PROBE_ATTEMPTS = 10;
export const PROBE_WAIT_MS = 30_000;
export const PROBE_TIMEOUT_MS = 15_000;

/**
 * Ist die dev-Umgebung erreichbar? Jede echte Antwort der App zählt — auch
 * eine Anmeldeseite oder ein 401 —, nur ein Netzfehler oder ein
 * Gateway-Fehler nicht. Wird mehrfach versucht, weil der Push den Deploy
 * gerade erst ausgelöst hat. Wirft nie.
 */
export async function probeDev(
  url: string | null,
  deps: ProbeDeps = {},
): Promise<ProbeResult> {
  if (!url) return { ok: false, reason: NO_DEV_URL_REASON };
  const doFetch = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = Math.max(1, deps.attempts ?? PROBE_ATTEMPTS);
  let reason = "";
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(deps.waitMs ?? PROBE_WAIT_MS);
    try {
      const res = await doFetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(deps.timeoutMs ?? PROBE_TIMEOUT_MS),
      });
      if (!DOWN_STATUSES.has(res.status)) return { ok: true };
      reason = `${url} antwortet mit HTTP ${res.status}`;
    } catch (err) {
      reason = `${url} antwortet nicht (${err instanceof Error ? err.message : String(err)})`;
    }
  }
  return { ok: false, reason: `${reason} — ${attempts} Versuch(e)` };
}
