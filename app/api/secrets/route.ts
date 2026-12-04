import { NextResponse } from "next/server";
import { readSecretOverview } from "@/lib/secret-overview-service";

// Übersicht der Geheimnisse (req-056): Name, App, Umgebung — nie ein Wert.
// Bei jedem Öffnen frisch vom health-agent gelesen, damit ein gerade
// gewechseltes Geheimnis sofort mit neuem Stand erscheint.
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await readSecretOverview());
}
