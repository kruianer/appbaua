"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_MAX_PARALLEL,
  MAX_PARALLEL,
  MIN_PARALLEL,
  normalizeMaxParallel,
} from "@/lib/parallel-limit";

const muted = (pct: number) =>
  `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`;

const stepButton = {
  flex: "none",
  width: 34,
  height: 34,
  borderRadius: 999,
  border: "1px solid var(--color-accent)",
  background: "transparent",
  color: "var(--color-accent-300)",
  fontSize: 18,
  lineHeight: 1,
  cursor: "pointer",
} as const;

/**
 * How many repos the worker may work on at the same time (req-061). Loads and
 * saves on its own through /api/worker-state, touching only the limit — never
 * the main switch next to it.
 */
export function ParallelLimit() {
  const [value, setValue] = useState(DEFAULT_MAX_PARALLEL);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/worker-state", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (alive && data?.state) setValue(normalizeMaxParallel(data.state.maxParallel));
      } catch {
        /* keep the default */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const change = useCallback(async (next: number) => {
    const clamped = normalizeMaxParallel(next);
    setValue(clamped); // optimistic
    const res = await fetch("/api/worker-state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxParallel: clamped }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.state) setValue(normalizeMaxParallel(data.state.maxParallel));
    }
  }, []);

  return (
    <div
      className="card elev-sm"
      style={{
        margin: "0 0 12px",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "var(--space-3)",
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>Gleichzeitige Läufe</div>
        <div style={{ fontSize: 12, color: muted(60) }}>
          So viele Repos bearbeitet der Worker höchstens gleichzeitig — je Repo
          einer, in der Reihenfolge der Repos.
        </div>
      </div>
      <div
        style={{ flex: "none", display: "flex", alignItems: "center", gap: 8 }}
      >
        <button
          aria-label="Weniger gleichzeitige Läufe"
          disabled={value <= MIN_PARALLEL}
          onClick={() => change(value - 1)}
          style={{ ...stepButton, opacity: value <= MIN_PARALLEL ? 0.4 : 1 }}
        >
          −
        </button>
        <span
          aria-label="Gleichzeitige Läufe"
          aria-live="polite"
          style={{ minWidth: 18, textAlign: "center", fontWeight: 600, fontSize: 16 }}
        >
          {value}
        </span>
        <button
          aria-label="Mehr gleichzeitige Läufe"
          disabled={value >= MAX_PARALLEL}
          onClick={() => change(value + 1)}
          style={{ ...stepButton, opacity: value >= MAX_PARALLEL ? 0.4 : 1 }}
        >
          +
        </button>
      </div>
    </div>
  );
}
