import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getAuthStore } from "@/lib/auth-store";
import { createSession, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "@/lib/auth-session";
import {
  decideProofAccess,
  PROOF_KEY_HEADER,
  PROOF_SESSION_TTL_MS,
} from "@/lib/proof-access";

// bug-045: der Weg des Workers hinter die Anmeldung — nur in dev, nur mit dem
// Nachweis-Schlüssel, nur für eine Stunde. Alle Riegel stehen in
// lib/proof-access.ts. Die Antwort setzt das übliche Sitzungs-Cookie; ein
// Browser (Playwright) oder curl -c nimmt es von dort mit.
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const decision = decideProofAccess({
    expectedKey: process.env.PROOF_ACCESS_KEY,
    origin: process.env.APP_ORIGIN,
    givenKey: request.headers.get(PROOF_KEY_HEADER),
  });
  if (!decision.ok) {
    return NextResponse.json({ error: decision.error }, { status: decision.status });
  }
  const operator = await getAuthStore().getOperator();
  if (!operator) {
    // dev ist noch nicht eingerichtet — als wen sollte man sich anmelden?
    return NextResponse.json({ error: "no-operator" }, { status: 409 });
  }
  const expiresAt = new Date(Date.now() + PROOF_SESSION_TTL_MS);
  const sessionId = await createSession(operator.id, () => new Date(), PROOF_SESSION_TTL_MS);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, sessionId, { ...SESSION_COOKIE_OPTIONS, expires: expiresAt });
  return NextResponse.json({ ok: true, expiresAt: expiresAt.toISOString() });
}
