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

/**
 * "ohne Zugang" (bug-045): alles, was der Lauf prüfen konnte, stimmte — der
 * Rest scheiterte NUR am fehlenden Zugang (Anmeldung). Das Requirement ist
 * dann nicht fehlgeschlagen; der Verlauf nennt, was ungeprüft blieb.
 */
export type DevProofVerdict = "gelungen" | "misslungen" | "unerreichbar" | "ohne Zugang";

/** Wie der Verlauf einen gelungenen Nachweis einleitet. */
export const DEV_PROOF_OK_LABEL = "Nachweis in dev";

/** Wie der Verlauf einen Nachweis einleitet, dem nur der Zugang fehlte (bug-045). */
export const DEV_PROOF_NO_ACCESS_LABEL = "Nachweis in dev ohne Zugang zu Teilen";

/** Wie der Verlauf einen misslungenen Nachweis einleitet. */
export const DEV_PROOF_FAILED_MESSAGE = "Nachweis in dev misslungen";

/** Wie der Verlauf eine nicht erreichbare dev-Umgebung einleitet (AC5). */
export const DEV_UNREACHABLE_MESSAGE = "dev-Umgebung nicht erreichbar";

/**
 * Wie der Verlauf ein Requirement über das Verhalten des Workers selbst
 * abschließt (bug-054). Dafür gibt es keinen Nachweis in dev: Dort läuft kein
 * Worker — und liefe einer, arbeitete er auf denselben Warteschlangen wie der
 * prod-Worker. Der Lauf, der das Requirement baut, kann es auch nicht an sich
 * selbst zeigen, denn er läuft noch mit der Fassung von VOR der Änderung. Der
 * Beleg ist erst der nächste echte Lauf mit der neuen Fassung; der Verlauf
 * sagt das, damit es bei der Abnahme nicht als nachgewiesen gilt.
 */
export const WORKER_PROOF_DEFERRED_MESSAGE =
  "kein Nachweis in dev (beschreibt den Worker selbst) — nachzuweisen am nächsten echten Lauf";

/** Grund, wenn das Repo gar keine dev-URL nennt — dann gibt es nichts zu erreichen. */
export const NO_DEV_URL_REASON = "keine dev-URL in delivery/devops.md hinterlegt";

/** Grund, wenn der Nachweis-Lauf kein Ergebnis meldet. */
export const NO_VERDICT_REASON = "der Nachweis-Lauf hat kein Ergebnis gemeldet";

/**
 * Die Einstufung des Arbeitslaufs: "ja", "nein", "worker" (beschreibt das
 * Verhalten des Workers selbst, bug-054) oder null, wenn er keine abgegeben hat. Gelesen wird nur der Teil VOR dem Release-Info-Marker — der
 * Rest ist Text für den Betreiber — und dort die letzte Nennung.
 */
export function runtimeBehaviour(report: string): "ja" | "nein" | "worker" | null {
  const idx = report.lastIndexOf(RELEASE_INFO_MARKER);
  const head = idx === -1 ? report : report.slice(0, idx);
  const matches = [
    ...head.matchAll(/^\s*\**\s*LAUFZEITVERHALTEN:\**\s*(ja|nein|worker)\b/gim),
  ];
  if (matches.length === 0) return null;
  return matches[matches.length - 1][1].toLowerCase() as "ja" | "nein" | "worker";
}

/**
 * Braucht dieses abgeschlossene Requirement einen Nachweis aus dev?
 *
 * "ja" verlangt ihn, "nein" nicht (AC4), "worker" auch nicht (bug-054: in dev
 * läuft kein Worker, an dem er sich zeigen ließe). Fehlt die Einstufung, obwohl der Lauf
 * sich mit einer Release-Info für fertig erklärt, wird er trotzdem verlangt:
 * "fertig" ohne Angabe, worauf es sich stützt, ist genau die Lücke, die
 * req-059 schließt. Ohne Release-Info und ohne Einstufung bleibt es beim
 * bisherigen Verhalten.
 */
export function needsDevProof(report: string): boolean {
  const said = runtimeBehaviour(report);
  if (said === "ja") return true;
  if (said === "nein" || said === "worker") return false;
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
  const m = rest.match(
    /^\s*\**\s*\**(gelungen|misslungen|unerreichbar|ohne[ \t]+zugang)\b\**[ \t]*[:—-]?/i,
  );
  if (!m) return { verdict: "misslungen", findings: NO_VERDICT_REASON };
  const word = m[1].toLowerCase().replace(/\s+/g, " ");
  const verdict = (word === "ohne zugang" ? "ohne Zugang" : word) as DevProofVerdict;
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

/**
 * Zählt dieses Ergebnis als erbracht? "gelungen" ja, und "ohne Zugang" auch
 * (bug-045): ein Nachweis, der nur am fehlenden Zugang scheitert, macht das
 * Requirement nicht zum Fehlschlag.
 */
export function proofCounts(proof: DevProof): boolean {
  return proof.verdict === "gelungen" || proof.verdict === "ohne Zugang";
}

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
      : proof.verdict === "ohne Zugang"
        ? DEV_PROOF_NO_ACCESS_LABEL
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

// ---------------------------------------------------------------------------
// Welcher Stand läuft in dev (bug-045)?
//
// Bei req-064 und req-065 lief der Nachweis, bevor der Deploy fertig war —
// "erreichbar" hieß nur, dass die ALTE Fassung antwortete. Seit bug-045 meldet
// die App unter VERSION_PATH ihre Commit-Kennung; der Worker wartet, bis dort
// sein eben gepushter Stand steht. Apps, die das (noch) nicht anbieten, melden
// "unbekannt" — dann muss der Nachweis-Lauf es selbst feststellen.

/** Wo eine App ihren laufenden Stand meldet: JSON `{ "commit": "<sha>" }`. */
export const VERSION_PATH = "/api/version";

/**
 * Wo nach dem Stand gefragt wird, der Reihe nach (bug-060). Mitdenka verlangt
 * für /api/version eine Anmeldung (401) und meldet seinen Commit offen unter
 * /api/health — der Worker hielt das für "meldet keinen Stand" und wies sofort
 * gegen den alten Stand nach.
 */
export const STATE_PATHS = [VERSION_PATH, "/api/health"] as const;

/**
 * Die Commit-Kennung aus der Antwort von VERSION_PATH, oder null. Gelesen wird
 * `commit`, daneben auch `version` und `sha`: LivingGardenTwin meldet
 * `{ "version": "07b3e9a" }`, und weil der Worker nur `commit` las, hielt er
 * das für "meldet keinen Stand", wartete nicht auf den Deploy und wies gegen
 * den alten Stand nach — jedes Requirement landete in failed/ (bug-059).
 * Unter `version`/`sha` zählt nur, was wie eine Commit-Kennung aussieht
 * (7–40 Hex-Zeichen): eine Versionsnummer wie "1.4.2" ist kein Stand, auf
 * den sich warten ließe.
 */
export function reportedCommit(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.commit === "string" && b.commit.trim()) return b.commit.trim();
  for (const key of ["version", "sha"]) {
    const v = b[key];
    if (typeof v === "string" && /^[0-9a-f]{7,40}$/i.test(v.trim())) return v.trim();
  }
  return null;
}

export type DevCommitState =
  /** `path`: wo der Stand gelesen wurde, wenn nicht unter VERSION_PATH. */
  | { state: "läuft"; running: string; path?: string }
  | { state: "alt"; running: string }
  | { state: "unbekannt" };

/** Wie der Verlauf einen dev meldet, der den neuen Stand nicht ausliefert. */
export const DEV_OLD_STATE_MESSAGE = "dev liefert den neuen Stand nicht aus";

/** Gleiche Kennung, auch wenn eine davon gekürzt ist (mind. 7 Zeichen). */
export function sameCommit(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (x.length < 7 || y.length < 7) return false;
  return x.startsWith(y) || y.startsWith(x);
}

/**
 * Wie lange der Worker auf den neuen Stand wartet: der Deploy baut und testet.
 * 90 × 30 s = 45 Minuten (bug-060): Ischenka braucht bis zum neuen Stand 13 bis
 * 36 Minuten, mit 15 Minuten Geduld scheiterte der Nachweis an der Uhr.
 */
export const COMMIT_ATTEMPTS = 90;
export const COMMIT_WAIT_MS = 30_000;

/**
 * Wartet, bis dev den Stand `commit` ausliefert. "läuft", sobald er dort
 * steht; "alt", wenn dev nach allen Versuchen eine andere Kennung meldet;
 * "unbekannt", wenn dev keine Kennung meldet (unter keinem der STATE_PATHS, keine
 * Kennung im Abbild) — dann ist nicht zu entscheiden, und es wird nicht
 * länger gewartet als nötig. Wirft nie.
 */
export async function awaitDevCommit(
  url: string,
  commit: string | null,
  deps: ProbeDeps = {},
): Promise<DevCommitState> {
  if (!commit) return { state: "unbekannt" };
  const doFetch = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = Math.max(1, deps.attempts ?? COMMIT_ATTEMPTS);
  const base = url.replace(/\/+$/, "");
  let running: string | null = null;
  let path: string = VERSION_PATH;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(deps.waitMs ?? COMMIT_WAIT_MS);
    let reported: string | null = null;
    // Bietet KEINE der Adressen eine Kennung an? Ein Netz- oder Gateway-Fehler
    // sagt das nicht — dann startet die App womöglich gerade neu.
    let unsupported = true;
    for (const candidate of STATE_PATHS) {
      try {
        const res = await doFetch(`${base}${candidate}`, {
          redirect: "manual",
          signal: AbortSignal.timeout(deps.timeoutMs ?? PROBE_TIMEOUT_MS),
        });
        if (DOWN_STATUSES.has(res.status)) {
          unsupported = false;
          break; // mitten im Neustart — weiter warten
        }
        if (res.ok) reported = reportedCommit(await res.json().catch(() => null));
      } catch {
        unsupported = false;
        break; // Netzfehler während des Neustarts — weiter warten
      }
      if (reported) {
        path = candidate;
        break;
      }
    }
    if (reported) {
      if (sameCommit(reported, commit)) {
        return path === VERSION_PATH
          ? { state: "läuft", running: reported }
          : { state: "läuft", running: reported, path };
      }
      running = reported;
    } else if (unsupported && running === null) {
      // Die App meldet keinen Stand. War vorher auch keiner zu sehen, bietet
      // sie es nicht an — darauf zu warten, hieße eine Dreiviertelstunde umsonst.
      return { state: "unbekannt" };
    }
  }
  return running ? { state: "alt", running } : { state: "unbekannt" };
}

/** Was der Verlauf sagt, wenn dev nach dem Warten noch einen anderen Stand ausliefert. */
export function oldStateText(commit: string, running: string): string {
  return `${DEV_OLD_STATE_MESSAGE}: dort läuft ${running.slice(0, 12)} statt ${commit}`;
}

/**
 * Wie der Verlauf sagt, dass der gepushte Branch die Arbeit des Laufs gar nicht
 * trägt (bug-051) — dann prüft dev einen Stand ohne sie. Das zählt wie eine
 * nicht erreichbare dev-Umgebung, nicht wie ein inhaltliches Scheitern.
 */
export const OWN_STATE_NOT_DELIVERED_MESSAGE = "der eigene Stand wird in dev nicht ausgeliefert";

// ---------------------------------------------------------------------------
// Voraussetzungen des Nachweises (req-080).
//
// Bei Ischenka wartete ein Lauf 48 Minuten auf eine Auslieferung, die nie
// kommen konnte, und am Ende lagen fertig gebaute Requirements in failed/.
// Deshalb sieht der Worker VOR dem Nachweis nach, ob er überhaupt möglich ist:
// eine lesbare dev-Adresse, eine antwortende dev-Umgebung und — hat die App
// eine Anmeldung — ein Weg dahinter. Fehlt etwas, beginnt er gar nicht erst:
// Urteil "ohne Zugang" (zählt als erbracht), der Verlauf nennt jede fehlende
// Voraussetzung einzeln. Antwortet dev gar nicht, bleibt es beim Fehlschlag —
// das ist ein echtes Problem und soll auffallen.

/** Wo der Worker fragt, ob die App eine Anmeldung hat. */
export const LOGIN_PROBE_PATH = "/api/health";

/** Fehlende Voraussetzung: der Worker hat keinen Nachweis-Schlüssel. */
export const NO_PROOF_KEY_REASON =
  "kein Nachweis-Schlüssel beim Worker hinterlegt (DEV_PROOF_KEY), die App verlangt eine Anmeldung";

/** Fehlende Voraussetzung: das Repo beschreibt keinen Weg hinter seine Anmeldung. */
export const NO_ACCESS_SECTION_REASON =
  "kein Abschnitt „Nachweis-Zugang“ in delivery/devops.md hinterlegt, die App verlangt eine Anmeldung";

/** Wie der Verlauf einen Nachweis einleitet, der mangels Voraussetzungen nicht begonnen wurde. */
export const DEV_PROOF_SKIPPED_LABEL = "Nachweis in dev nicht begonnen (ohne Zugang)";

/** Wie der Verlauf jede fehlende Voraussetzung einleitet. */
export const MISSING_PREREQUISITE_LABEL = "fehlende Voraussetzung";

/** Was der Verlauf sagt, wenn dev seinen Stand nicht meldet (req-080). */
export const DEV_STATE_UNCONFIRMED_MESSAGE =
  `Stand in dev nicht bestätigt — dev meldet unter ${STATE_PATHS.join(" und ")} keinen Stand; geprüft wurde, was dort gerade läuft`;

/** Beschreibt die delivery/devops.md des Repos einen Nachweis-Zugang? */
export function hasProofAccessSection(devops: string | null | undefined): boolean {
  return !!devops && /^#{1,6}[ \t]*Nachweis-Zugang\b/im.test(devops);
}

const LOGIN_LOCATION = /login|anmeld|signin|sign-in|auth/i;
const LOGIN_BODY = /nicht angemeldet|unauthenticated|unauthori[sz]ed|not authenticated|login required|anmeldung erforderlich/i;

/**
 * Verlangt die App in dev eine Anmeldung? Fragt LOGIN_PROBE_PATH einmal ab:
 * 401/403, eine Weiterleitung zur Anmeldung oder eine Antwort, die "nicht
 * angemeldet" sagt, heißen ja. Alles andere — auch ein Fehler — heißt, dass
 * es keine Anmeldung zu überwinden gibt; der Nachweis läuft dann normal.
 * Wirft nie.
 */
export async function devNeedsLogin(url: string, deps: ProbeDeps = {}): Promise<boolean> {
  const doFetch = deps.fetchImpl ?? fetch;
  try {
    const res = await doFetch(`${url.replace(/\/+$/, "")}${LOGIN_PROBE_PATH}`, {
      redirect: "manual",
      signal: AbortSignal.timeout(deps.timeoutMs ?? PROBE_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) return true;
    if (res.status >= 300 && res.status < 400) {
      return LOGIN_LOCATION.test(res.headers?.get?.("location") ?? "");
    }
    const body = await res.text().catch(() => "");
    return LOGIN_BODY.test(body);
  } catch {
    return false;
  }
}

export type ProofPrerequisites =
  | { state: "bereit"; devUrl: string }
  | { state: "fehlt"; missing: string[] }
  | { state: "unerreichbar"; reason: string };

/**
 * Sind die Voraussetzungen des Nachweises erfüllt? Ohne dev-Adresse gibt es
 * nichts zu erreichen ("fehlt"); antwortet dev nicht, ist das ein echtes
 * Problem ("unerreichbar"); verlangt die App eine Anmeldung, braucht der
 * Worker einen Schlüssel UND das Repo eine Beschreibung des Wegs hinein —
 * fehlt eines davon, "fehlt" mit jedem einzeln. Wirft nie.
 */
export async function checkProofPrerequisites(args: {
  devUrl: string | null;
  devops: string | null;
  hasKey: boolean;
  probeDev: (url: string | null) => Promise<ProbeResult>;
  needsLogin: (url: string) => Promise<boolean>;
}): Promise<ProofPrerequisites> {
  if (!args.devUrl) return { state: "fehlt", missing: [NO_DEV_URL_REASON] };
  const probe = await args
    .probeDev(args.devUrl)
    .catch((err: unknown): ProbeResult => ({ ok: false, reason: String(err) }));
  if (!probe.ok) return { state: "unerreichbar", reason: probe.reason };
  const login = await args.needsLogin(args.devUrl).catch(() => false);
  if (login) {
    const missing: string[] = [];
    if (!args.hasKey) missing.push(NO_PROOF_KEY_REASON);
    if (!hasProofAccessSection(args.devops)) missing.push(NO_ACCESS_SECTION_REASON);
    if (missing.length > 0) return { state: "fehlt", missing };
  }
  return { state: "bereit", devUrl: args.devUrl };
}

/** Was der Verlauf über einen nicht begonnenen Nachweis sagt: jede fehlende Voraussetzung einzeln. */
export function proofSkippedText(missing: string[]): string {
  return `${DEV_PROOF_SKIPPED_LABEL}: ${missing.map((m) => `${MISSING_PREREQUISITE_LABEL}: ${m}`).join("; ")}`;
}

/** Was der Verlauf sagt, wenn dev nachweislich einen älteren Stand ausliefert: Urteil "misslungen". */
export function oldStateFailedText(commit: string, running: string): string {
  return `${DEV_PROOF_FAILED_MESSAGE}: ${oldStateText(commit, running)}`;
}
