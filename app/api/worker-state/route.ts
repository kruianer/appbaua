import { NextResponse } from "next/server";
import {
  getWorkerState,
  setBusinessRequirementsPace,
  setMaxParallel,
  setPlannerLimit,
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
 *
 * req-065: `brWeeklyRuns` / `brDailyRuns` set the pace of the Business
 * Requirements task. A senseless value (empty, 0, out of bounds) is rejected
 * the same way — 400, nothing stored, `error` names the values that still apply.
 *
 * req-073: `plannerLimit` sets the Planer's Vorzugslimit — same rules.
 */
export async function PUT(request: Request) {
  const body = await request.json().catch(() => ({}));
  const has = (key: string) => !!body && typeof body === "object" && key in body;
  const hasLimit = has("maxParallel");
  const hasTimeout = has("runTimeoutMinutes");
  const hasBrWeekly = has("brWeeklyRuns");
  const hasBrDaily = has("brDailyRuns");
  const hasPlannerLimit = has("plannerLimit");
  if (hasPlannerLimit) {
    const res = await setPlannerLimit(body.plannerLimit);
    if (res.error) {
      return NextResponse.json({ state: res.state, error: res.error }, { status: 400 });
    }
  }
  if (hasBrWeekly || hasBrDaily) {
    const pace: { weeklyRuns?: unknown; dailyRuns?: unknown } = {};
    if (hasBrWeekly) pace.weeklyRuns = body.brWeeklyRuns;
    if (hasBrDaily) pace.dailyRuns = body.brDailyRuns;
    const res = await setBusinessRequirementsPace(pace);
    if (res.error) {
      return NextResponse.json({ state: res.state, error: res.error }, { status: 400 });
    }
  }
  if (hasTimeout) {
    const res = await setRunTimeout(body.runTimeoutMinutes);
    if (res.error) {
      return NextResponse.json({ state: res.state, error: res.error }, { status: 400 });
    }
  }
  let state = await getWorkerState();
  if (hasLimit) state = await setMaxParallel(body.maxParallel);
  if ((!hasLimit && !hasTimeout && !hasBrWeekly && !hasBrDaily && !hasPlannerLimit) || has("enabled")) {
    state = await setWorkerEnabled(!!body.enabled);
  }
  return NextResponse.json({ state });
}
