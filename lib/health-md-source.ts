import type { Repo } from "./repos";
import { githubOwnerRepo } from "./reachability";

// Woher die `delivery/health.md` eines überwachten Repos kommt (req-032).
//
// Der App-Container hat keine Arbeitskopien der fremden Repos — die liegen im
// Worker-Container. Statt dafür ein Volume zu teilen, wird die eine Datei über
// die Contents-API von GitHub gelesen, mit demselben Token, das die App schon
// für die Erreichbarkeitsprüfung hat.
//
// Zuerst auf `dev`: dort landet die Datei, wenn der Nutzer sie über den Skill
// `setup-health` anlegen lässt. Erst wenn das Repo keinen dev-Branch hat, wird
// der Standard-Branch gefragt.

export const HEALTH_MD_PATH = "delivery/health.md";

/** So lange gilt eine einmal gelesene health.md als aktuell. */
export const HEALTH_MD_TTL_MS = 10 * 60 * 1000;

type CacheEntry = { at: number; text: string | null };

const cache = new Map<string, CacheEntry>();

/** Nur für Tests: den Zwischenspeicher leeren. */
export function clearHealthMdCache(): void {
  cache.clear();
}

async function fetchRef(
  ownerRepo: string,
  filePath: string,
  ref: string | null,
  token: string,
  doFetch: typeof fetch,
): Promise<string | null> {
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const res = await doFetch(
    `https://api.github.com/repos/${ownerRepo}/contents/${filePath}${query}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        // .raw liefert den Dateiinhalt direkt statt base64-verpackt in JSON.
        Accept: "application/vnd.github.raw",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  );
  // 404 heisst: Die Datei gibt es wirklich nicht — eine belastbare Antwort, die
  // zwischengespeichert werden darf. Alles andere (403, 500, 502, ein
  // abgebrochener Aufruf) heisst nur: Wir konnten nicht nachsehen. Das als
  // "keine Datei" zu speichern hiesse, die Ueberwachung fuer zehn Minuten blind
  // zu machen und dabei "nicht konfiguriert" zu melden — was wie ein Fehler des
  // Betreibers aussieht, obwohl nur die Leitung stockte.
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${filePath} nicht lesbar: HTTP ${res.status}`);
  return res.text();
}

/**
 * Die health.md des Repos, oder null wenn es keine gibt (oder sie nicht
 * gelesen werden kann). Beides führt zum selben Ergebnis: es laufen nur die
 * Prüfungen, die ohne Wissen über die App möglich sind.
 */
export async function fetchHealthMd(
  repo: Repo,
  opts?: { token?: string; fetchImpl?: typeof fetch; nowMs?: number },
): Promise<string | null> {
  const token = opts?.token ?? process.env.GITHUB_TOKEN;
  const doFetch = opts?.fetchImpl ?? fetch;
  const nowMs = opts?.nowMs ?? Date.now();

  const cached = cache.get(repo.url);
  if (cached && nowMs - cached.at < HEALTH_MD_TTL_MS) return cached.text;

  const ownerRepo = githubOwnerRepo(repo.url);
  if (!ownerRepo || !token) return null;

  let text: string | null = null;
  try {
    // Erst dev — dort legt der setup-health-Skill die Datei ab. Nur wenn sie
    // dort nachweislich fehlt (404), wird der Standard-Branch gefragt.
    text =
      (await fetchRef(ownerRepo, HEALTH_MD_PATH, "dev", token, doFetch)) ??
      (await fetchRef(ownerRepo, HEALTH_MD_PATH, null, token, doFetch));
  } catch {
    // Netz weg: nicht zwischenspeichern, damit der nächste Lauf es erneut
    // versucht, statt zehn Minuten lang eine erfundene Antwort zu geben.
    return null;
  }

  cache.set(repo.url, { at: nowMs, text });
  return text;
}

/**
 * Eine beliebige Datei eines Repos, wie sie der Worker nach dem Klonen sähe:
 * erst `dev`, nur bei 404 der Standard-Branch. Null, wenn es sie nicht gibt.
 * Anders als {@link fetchHealthMd} ohne Zwischenspeicher und ohne
 * verschluckten Fehler — wer fragt, entscheidet selbst, was "nicht lesbar"
 * heisst (die Abbild-Prüfung, req-054, nennt es beim Namen).
 */
export async function fetchRepoFile(
  repo: Repo,
  filePath: string,
  opts?: { token?: string; fetchImpl?: typeof fetch },
): Promise<string | null> {
  const token = opts?.token ?? process.env.GITHUB_TOKEN;
  const doFetch = opts?.fetchImpl ?? fetch;
  const ownerRepo = githubOwnerRepo(repo.url);
  if (!ownerRepo) throw new Error(`${repo.url}: kein GitHub-Repo`);
  if (!token) throw new Error("GITHUB_TOKEN fehlt");
  return (
    (await fetchRef(ownerRepo, filePath, "dev", token, doFetch)) ??
    (await fetchRef(ownerRepo, filePath, null, token, doFetch))
  );
}
