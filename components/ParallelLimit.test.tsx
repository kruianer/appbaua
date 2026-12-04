import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ParallelLimit } from "./ParallelLimit";

// req-061: die Obergrenze gleichzeitiger Läufe lege ich in der App fest.

let saved: unknown[];

function stubApi(initial: { enabled: boolean; maxParallel: number }) {
  saved = [];
  let current = initial;
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      saved.push(body);
      current = { ...current, ...body };
    }
    return { ok: true, json: async () => ({ state: current }) };
  });
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("ParallelLimit", () => {
  it("zeigt die gespeicherte Obergrenze", async () => {
    stubApi({ enabled: true, maxParallel: 3 });
    render(<ParallelLimit />);
    await waitFor(() => expect(screen.getByLabelText("Gleichzeitige Läufe")).toHaveTextContent("3"));
  });

  it("von 3 auf 1 — speichert nur die Obergrenze, nie den Hauptschalter", async () => {
    stubApi({ enabled: true, maxParallel: 3 });
    render(<ParallelLimit />);
    const value = screen.getByLabelText("Gleichzeitige Läufe");
    await waitFor(() => expect(value).toHaveTextContent("3"));

    const less = screen.getByRole("button", { name: "Weniger gleichzeitige Läufe" });
    await userEvent.click(less);
    await waitFor(() => expect(value).toHaveTextContent("2"));
    await userEvent.click(less);
    await waitFor(() => expect(value).toHaveTextContent("1"));

    expect(saved).toEqual([{ maxParallel: 2 }, { maxParallel: 1 }]);
    expect(less).toBeDisabled(); // weniger als einer geht nicht
  });

  it("mehr erhöht um eins", async () => {
    stubApi({ enabled: true, maxParallel: 1 });
    render(<ParallelLimit />);
    await userEvent.click(screen.getByRole("button", { name: "Mehr gleichzeitige Läufe" }));
    await waitFor(() => expect(saved).toEqual([{ maxParallel: 2 }]));
  });
});
