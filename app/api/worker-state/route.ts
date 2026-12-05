import { NextResponse } from "next/server";
import {
  getWorkerState,
  setMaxParallel,
  setRunTimeout,
  setWorkerEnabled,
} from "@/lib/worker-state";

export async function GET() {
  const state = await getWorkerState();
  return NextResponse.json({ state });
}

/**
 * Changes the main switch, the parallel-runs limit (req-061) and/or the time
 * limit of a run (req-063). Only the fields the body names are touched:
 * setting a limit must not flip the switch. A body naming none of them keeps
 * the old meaning of switching off.
 *
 * A senseless time limit is rejected with 400: nothing is stored, and `error`
 * says why and which value still applies.
 */
export async function PUT(request: Request) {
  const body = await request.json().catch(() => ({}));
  const has = (key: string) => !!body && typeof body === "object" && key in body;
  const hasLimit = has("maxParallel");
  const hasTimeout = has("runTimeoutMinutes");
  if (hasTimeout) {
    const res = await setRunTimeout(body.runTimeoutMinutes);
    if (res.error) {
      return NextResponse.json({ state: res.state, error: res.error }, { status: 400 });
    }
  }
  let state = await getWorkerState();
  if (hasLimit) state = await setMaxParallel(body.maxParallel);
  if ((!hasLimit && !hasTimeout) || has("enabled")) {
    state = await setWorkerEnabled(!!body.enabled);
  }
  return NextResponse.json({ state });
}
