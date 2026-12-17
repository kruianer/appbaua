import { NextResponse } from "next/server";
import { getWorkerState } from "@/lib/worker-state";
import { getWorkerStatusStore } from "@/lib/worker-status";
import { getPreviewStore } from "@/lib/preview-store";
import { buildDashboard } from "@/lib/dashboard";

export const dynamic = "force-dynamic";

export async function GET() {
  const now = new Date();
  const [state, status, preview] = await Promise.all([
    getWorkerState(),
    getWorkerStatusStore().get(),
    // req-022: read-only here — the worker loop is what rebuilds this,
    // never a page load (cloning every repo on every poll would be absurd).
    getPreviewStore().get(),
  ]);

  const data = buildDashboard({ enabled: state.enabled, status, now });
  return NextResponse.json({ ...data, preview });
}
