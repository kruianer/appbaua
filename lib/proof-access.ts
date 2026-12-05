import { timingSafeEqual } from "node:crypto";

// Zugang für den Nachweis in dev (bug-045).
//
// Seit req-059 weist der Worker Laufzeitverhalten in dev nach. Fast alles in
// dieser App liegt hinter der Anmeldung, und die geht nur mit einem Passkey
// (req-023) — der an ein Gerät gebunden ist, das der Worker nicht hat. Jeder
// Nachweis einer Seite scheiterte deshalb an `/login`.
//
// Der Weg hinein: ein Schlüssel, den NUR die dev-Umgebung kennt
// (PROOF_ACCESS_KEY in ~/appbaua-env/dev.env) und den der Worker als
// DEV_PROOF_KEY mitbekommt. Wer ihn im Kopf PROOF_KEY_HEADER schickt, bekommt
// eine kurze Sitzung als Betreiber — eine Stunde, nicht dreißig Tage.
//
// Drei Riegel, damit das nie zur Tür in prod oder für andere wird:
//  1. Ohne gesetzten Schlüssel gibt es den Zugang nicht (404, wie nie gebaut).
//  2. Ein zu kurzer Schlüssel zählt als nicht gesetzt — kein Raten.
//  3. Die App öffnet ihn nur, wenn ihre eigene Adresse (APP_ORIGIN) eine
//     dev-Adresse ist. Stünde der Schlüssel aus Versehen in prod.env, bliebe
//     prod trotzdem zu.

/** Der Kopf, in dem der Worker den Schlüssel schickt. */
export const PROOF_KEY_HEADER = "x-proof-key";

/** Wo man den Zugang bekommt — unter /api/auth, also ohne Sitzung erreichbar. */
export const PROOF_SESSION_PATH = "/api/auth/proof-session";

/** Kürzer ist kein Schlüssel, sondern ein Passwort zum Raten. */
export const MIN_PROOF_KEY_LENGTH = 32;

/** Eine Nachweis-Sitzung reicht für einen Lauf, nicht länger. */
export const PROOF_SESSION_TTL_MS = 60 * 60_000;

/**
 * Ist das die Adresse einer dev-Umgebung? Nur `dev.…` und die lokale
 * Entwicklung — alles andere (app.appbaua.com, eine leere oder kaputte
 * Adresse) gilt als nicht-dev und bleibt zu.
 */
export function isDevOrigin(origin: string | null | undefined): boolean {
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  return host.startsWith("dev.") || host === "localhost" || host === "127.0.0.1";
}

export type ProofAccessDecision =
  | { ok: true }
  | { ok: false; status: 404 | 401; error: "not-available" | "wrong-key" };

/**
 * Darf dieser Aufruf eine Nachweis-Sitzung bekommen? Fehlt der Schlüssel, ist
 * er zu kurz oder ist das hier nicht dev, gibt es den Zugang schlicht nicht
 * (404) — ein Besucher erfährt nicht einmal, dass es ihn anderswo gibt.
 */
export function decideProofAccess(args: {
  expectedKey: string | null | undefined;
  origin: string | null | undefined;
  givenKey: string | null | undefined;
}): ProofAccessDecision {
  const expected = (args.expectedKey ?? "").trim();
  if (expected.length < MIN_PROOF_KEY_LENGTH || !isDevOrigin(args.origin)) {
    return { ok: false, status: 404, error: "not-available" };
  }
  const given = (args.givenKey ?? "").trim();
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "wrong-key" };
  }
  return { ok: true };
}
