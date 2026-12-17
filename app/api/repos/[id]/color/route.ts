import { NextResponse } from "next/server";
import { setRepoColor } from "@/lib/repo-service";
import { isRepoColor } from "@/lib/repo-color";

// req-078: set the tone this repo carries in Aktivität and Verlauf. Only one
// of the twelve tones is accepted — no colour values outside the palette.
// Another repo with the same tone is fine and not reported.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { color?: unknown };
  if (!isRepoColor(body.color)) {
    return NextResponse.json({ error: "invalid-color" }, { status: 400 });
  }
  const repos = await setRepoColor(id, body.color);
  return NextResponse.json({ repos });
}
