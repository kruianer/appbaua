import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PlannerLimit } from "./PlannerLimit";
import { checkPlannerLimit } from "@/lib/planner-limit";

// req-073: das Vorzugslimit des Planers lege ich in den Einstellungen fest —
// für alle Repos gemeinsam, Startwert 5.

let saved: unknown[];

/** Spielt die echte Route nach: unsinnige Werte → 400, der Stand bleibt. */
function stubApi(initial: { plannerLimit?: number }) {
  saved = [];
  let state: Record<string, unknown> = { enabled: true, maxParallel: 1, ...initial };
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      saved.push(body);
      const c = checkPlannerLimit(body.plannerLimit);
      if (!c.ok) {
        return {
          ok: false,
          status: 400,
          json: async () => ({ state, error: `${c.error} Es bleibt bei ${state.plannerLimit}.` }),
        };
      }
      state = { ...state, plannerLimit: c.limit };
    }
    return { ok: true, status: 200, json: async () => ({ state }) };
  });
}

const input = () => screen.getByLabelText("Vorzugslimit") as HTMLInputElement;
const current = () => screen.getByLabelText("Geltendes Vorzugslimit");

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("PlannerLimit (req-073)", () => {
  it("zeigt den geltenden Wert", async () => {
    stubApi({ plannerLimit: 7 });
    render(<PlannerLimit />);
    await waitFor(() => expect(current()).toHaveTextContent("höchstens 7"));
    expect(input().value).toBe("7");
  });

  it("ohne gespeicherten Wert gilt der Startwert 5", async () => {
    stubApi({});
    render(<PlannerLimit />);
    await waitFor(() => expect(current()).toHaveTextContent("höchstens 5"));
  });

  it("speichert einen neuen Wert und fasst nur ihn an", async () => {
    stubApi({ plannerLimit: 5 });
    render(<PlannerLimit />);
    await waitFor(() => expect(input().value).toBe("5"));
    await userEvent.clear(input());
    await userEvent.type(input(), "10");
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(current()).toHaveTextContent("höchstens 10"));
    expect(saved).toEqual([{ plannerLimit: "10" }]);
    expect(screen.getByRole("status")).toHaveTextContent("Gespeichert");
  });

  it("ein unsinniger Wert wird mit Hinweis abgelehnt, der alte bleibt", async () => {
    stubApi({ plannerLimit: 5 });
    render(<PlannerLimit />);
    await waitFor(() => expect(input().value).toBe("5"));
    await userEvent.clear(input());
    await userEvent.type(input(), "0");
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Es bleibt bei 5."));
    expect(current()).toHaveTextContent("höchstens 5");
  });
});
