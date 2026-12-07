import { NextResponse } from "next/server";
import { startEnvironment, stopEnvironment } from "@/lib/container-overview-service";

// Eine ganze Umgebung anhalten oder wieder starten (req-068) — "wellarita-dev"
// als Einheit, nicht einzelne Container. Dasselbe Muster wie der Neustart
// (restart/route.ts): POST, weil es ein Eingriff ist, und der Name wird im
// Dienst gegen die echte Container-Liste geprüft, bevor etwas passiert.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    project?: unknown;
    action?: unknown;
  };
  if (typeof body.project !== "string" || body.project === "") {
    return NextResponse.json({ error: "project nötig." }, { status: 400 });
  }
  if (body.action !== "stop" && body.action !== "start") {
    return NextResponse.json({ error: "action muss stop oder start sein." }, { status: 400 });
  }
  const result =
    body.action === "stop"
      ? await stopEnvironment(body.project)
      : await startEnvironment(body.project);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ project: result.project, containers: result.containers });
}
