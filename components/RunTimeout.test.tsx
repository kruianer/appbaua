import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RunTimeout } from "./RunTimeout";
import { checkRunTimeout, formatRunTimeout } from "@/lib/run-timeout";

// req-063: das Zeitlimit eines Laufs lege ich in den Einstellungen fest.

let saved: unknown[];

/** Spielt die echte Route nach: unsinnige Werte → 400, der Stand bleibt. */
function stubApi(initialMinutes: number) {
  saved = [];
  let state = { enabled: true, maxParallel: 1, runTimeoutMinutes: initialMinutes };
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      saved.push(body);
      const check = checkRunTimeout(body.runTimeoutMinutes);
      if (!check.ok) {
        return {
          ok: false,
          status: 400,
          json: async () => ({
            state,
            error: `${check.error} Es bleibt bei ${formatRunTimeout(state.runTimeoutMinutes)}.`,
          }),
        };
      }
      state = { ...state, runTimeoutMinutes: check.minutes };
    }
    return { ok: true, status: 200, json: async () => ({ state }) };
  });
}

const field = () => screen.getByLabelText("Zeitlimit") as HTMLInputElement;
const unit = () => screen.getByLabelText("Einheit") as HTMLSelectElement;
const current = () => screen.getByLabelText("Geltendes Zeitlimit");

async function enter(value: string, u: "h" | "min") {
  await userEvent.clear(field());
  if (value) await userEvent.type(field(), value);
  await userEvent.selectOptions(unit(), u);
  await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("RunTimeout", () => {
  it("frisch aufgesetzt zeigt es 4 Stunden", async () => {
    stubApi(240);
    render(<RunTimeout />);
    await waitFor(() => expect(current()).toHaveTextContent("4 Std"));
    expect(field().value).toBe("4");
    expect(unit().value).toBe("h");
  });

  it("6 Stunden eingetragen → gespeichert in Minuten, nur das Zeitlimit", async () => {
    stubApi(240);
    render(<RunTimeout />);
    await waitFor(() => expect(field().value).toBe("4"));
    await enter("6", "h");
    await waitFor(() => expect(current()).toHaveTextContent("6 Std"));
    expect(saved).toEqual([{ runTimeoutMinutes: 360 }]);
    expect(screen.getByRole("status")).toHaveTextContent("Gespeichert");
  });

  it("10 Minuten werden übernommen", async () => {
    stubApi(240);
    render(<RunTimeout />);
    await waitFor(() => expect(field().value).toBe("4"));
    await enter("10", "min");
    await waitFor(() => expect(current()).toHaveTextContent("10 min"));
    expect(unit().value).toBe("min");
  });

  it("12 Stunden werden übernommen", async () => {
    stubApi(240);
    render(<RunTimeout />);
    await waitFor(() => expect(field().value).toBe("4"));
    await enter("12", "h");
    await waitFor(() => expect(current()).toHaveTextContent("12 Std"));
  });

  it("0 wird abgelehnt — der bisherige Wert bleibt, mit Hinweis", async () => {
    stubApi(360);
    render(<RunTimeout />);
    await waitFor(() => expect(current()).toHaveTextContent("6 Std"));
    await enter("0", "h");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Es bleibt bei 6 Std"));
    expect(current()).toHaveTextContent("6 Std");
  });

  it("500 Stunden werden abgelehnt — der bisherige Wert bleibt, mit Hinweis", async () => {
    stubApi(360);
    render(<RunTimeout />);
    await waitFor(() => expect(current()).toHaveTextContent("6 Std"));
    await enter("500", "h");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Höchstens 12 Std/));
    expect(current()).toHaveTextContent("6 Std");
  });

  it("ein leeres Feld wird abgelehnt — der bisherige Wert bleibt", async () => {
    stubApi(360);
    render(<RunTimeout />);
    await waitFor(() => expect(current()).toHaveTextContent("6 Std"));
    await enter("", "h");
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(saved).toEqual([{ runTimeoutMinutes: null }]);
    expect(current()).toHaveTextContent("6 Std");
  });
});
