import { NextResponse } from "next/server";
import {
  getWorkerState,
  setMaxParallel,
  setWorkerEnabled,
} from "@/lib/worker-state";

export async function GET() {
  const state = await getWorkerState();
  return NextResponse.json({ state });
}

/**
 * Changes the main switch and/or the parallel-runs limit (req-061). Only the
 * fields the body names are touched: setting the limit must not flip the
 * switch. A body naming neither keeps the old meaning of switching off.
 */
export async function PUT(request: Request) {
  const body = await request.json().catch(() => ({}));
  const hasLimit = body && typeof body === "object" && "maxParallel" in body;
  let state = await getWorkerState();
  if (hasLimit) state = await setMaxParallel(body.maxParallel);
  if (!hasLimit || "enabled" in body) state = await setWorkerEnabled(!!body.enabled);
  return NextResponse.json({ state });
}
