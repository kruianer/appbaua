import { NextResponse } from "next/server";
import { runningCommit } from "@/lib/running-commit";

// bug-045: welcher Stand läuft hier? Der Worker fragt das nach dem Push nach
// dev, bevor er nachweist — sonst prüft er womöglich noch die alte Fassung.
// Ohne Anmeldung erreichbar (middleware.ts): eine Commit-Kennung verrät nichts
// über Daten oder Zugänge.
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ commit: runningCommit(process.env.APP_COMMIT) });
}
