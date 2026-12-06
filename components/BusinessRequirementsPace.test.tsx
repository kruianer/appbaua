import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BusinessRequirementsPace } from "./BusinessRequirementsPace";
import {
  checkBrDailyRuns,
  checkBrWeeklyRuns,
  MAX_BR_DAILY_RUNS,
  MAX_BR_WEEKLY_RUNS,
} from "@/lib/business-requirements-pace";

// req-065: das Tempo der Business Requirements lege ich in den Einstellungen fest.

let saved: unknown[];

/** Spielt die echte Route nach: unsinnige Werte → 400, der Stand bleibt. */
function stubApi(initial: { brWeeklyRuns?: number; brDailyRuns?: number }) {
  saved = [];
  let state: Record<string, unknown> = {
    enabled: true,
    maxParallel: 1,
    runTimeoutMinutes: 240,
    ...initial,
  };
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      saved.push(body);
      const w = checkBrWeeklyRuns(body.brWeeklyRuns);
      const d = checkBrDailyRuns(body.brDailyRuns);
      if (!w.ok || !d.ok) {
        const msg = [w, d].filter((c) => !c.ok).map((c) => (c as { error: string }).error).join(" ");
        return {
          ok: false,
          status: 400,
          json: async () => ({
            state,
            error: `${msg} Es bleibt bei ${state.brWeeklyRuns} pro Woche und ${state.brDailyRuns} pro Tag.`,
          }),
        };
      }
      state = { ...state, brWeeklyRuns: w.runs, brDailyRuns: d.runs };
    }
    return { ok: true, status: 200, json: async () => ({ state }) };
  });
}

const weekly = () => screen.getByLabelText("Läufe pro Woche") as HTMLInputElement;
const daily = () => screen.getByLabelText("Läufe pro Tag") as HTMLInputElement;
const current = () => screen.getByLabelText("Geltendes Tempo");

async function enter(w: string, d: string) {
  await userEvent.clear(weekly());
  if (w) await userEvent.type(weekly(), w);
  await userEvent.clear(daily());
  if (d) await userEvent.type(daily(), d);
  await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("BusinessRequirementsPace", () => {
  it("AC2/AC3: ohne gespeicherte Werte zeigt es 20 pro Woche und 4 pro Tag", async () => {
    stubApi({});
    render(<BusinessRequirementsPace />);
    await waitFor(() => expect(current()).toHaveTextContent("20 pro Woche"));
    expect(current()).toHaveTextContent("4 pro Tag");
    expect(weekly().value).toBe("20");
    expect(daily().value).toBe("4");
  });

  it("zeigt die gespeicherten Werte", async () => {
    stubApi({ brWeeklyRuns: 35, brDailyRuns: 6 });
    render(<BusinessRequirementsPace />);
    await waitFor(() => expect(weekly().value).toBe("35"));
    expect(daily().value).toBe("6");
  });

  it("AC1: beide Werte lassen sich ändern und werden gespeichert", async () => {
    stubApi({ brWeeklyRuns: 20, brDailyRuns: 4 });
    render(<BusinessRequirementsPace />);
    await waitFor(() => expect(weekly().value).toBe("20"));
    await enter("40", "8");
    await waitFor(() => expect(current()).toHaveTextContent("40 pro Woche"));
    expect(current()).toHaveTextContent("8 pro Tag");
    expect(saved).toEqual([{ brWeeklyRuns: "40", brDailyRuns: "8" }]);
    expect(screen.getByRole("status")).toHaveTextContent("Gespeichert");
  });

  it.each([
    ["0 pro Woche", "0", "4"],
    ["über der Woche-Grenze", String(MAX_BR_WEEKLY_RUNS + 1), "4"],
    ["0 pro Tag", "20", "0"],
    ["über der Tages-Grenze", "20", String(MAX_BR_DAILY_RUNS + 1)],
    ["leere Woche", "", "4"],
    ["leerer Tag", "20", ""],
  ])("AC7–AC9: %s wird abgelehnt, der bisherige Stand bleibt, mit Hinweis", async (_n, w, d) => {
    stubApi({ brWeeklyRuns: 20, brDailyRuns: 4 });
    render(<BusinessRequirementsPace />);
    await waitFor(() => expect(weekly().value).toBe("20"));
    await enter(w, d);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Es bleibt bei 20 pro Woche und 4 pro Tag");
    expect(current()).toHaveTextContent("20 pro Woche");
    expect(current()).toHaveTextContent("4 pro Tag");
    expect(screen.queryByRole("status")).toBeNull();
  });
});
