"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_PLANNER_LIMIT,
  MAX_PLANNER_LIMIT,
  MIN_PLANNER_LIMIT,
  normalizePlannerLimit,
} from "@/lib/planner-limit";

// Abschnitt "Vorzugslimit des Planers" der Einstellungsseite (req-073): wie
// viele unbearbeitete Requirements in ready/ eines Repos liegen dürfen, bevor
// der Planer nichts mehr übergibt — für alle Repos gemeinsam. Lädt und
// speichert über /api/worker-state und fasst dabei nur diesen Wert an.

const muted = (pct: number) =>
  `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`;

export function PlannerLimit() {
  const [current, setCurrent] = useState(DEFAULT_PLANNER_LIMIT);
  const [value, setValue] = useState(String(DEFAULT_PLANNER_LIMIT));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const show = useCallback((limit: number) => {
    setCurrent(limit);
    setValue(String(limit));
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/worker-state", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (alive && data?.state) show(normalizePlannerLimit(data.state.plannerLimit));
      } catch {
        /* Startwert stehen lassen */
      }
    })();
    return () => {
      alive = false;
    };
  }, [show]);

  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    const notSaved = `Das Vorzugslimit wurde nicht gespeichert. Es bleibt bei ${current}.`;
    try {
      const res = await fetch("/api/worker-state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plannerLimit: value.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? notSaved);
        return;
      }
      if (data?.state) show(normalizePlannerLimit(data.state.plannerLimit));
      setSaved(true);
    } catch {
      setError(notSaved);
    } finally {
      setSaving(false);
    }
  }, [saving, value, current, show]);

  return (
    <>
      <div
        style={{
          fontSize: 10,
          letterSpacing: ".12em",
          textTransform: "uppercase",
          color: muted(45),
          margin: "var(--space-4) 0 var(--space-2)",
        }}
      >
        Vorzugslimit des Planers
      </div>

      <div className="card elev-sm" style={{ gap: "var(--space-3)" }}>
        <p style={{ margin: 0, fontSize: 13, color: muted(70) }}>
          Der Planer gibt Business Requirements ohne Rückfrage an die Umsetzung —
          aber nur, solange in einem Repo weniger als so viele Requirements
          unbearbeitet warten. Sonst wartet er, bis der Worker aufgeholt hat.
          Für alle Repos gleich; erlaubt sind {MIN_PLANNER_LIMIT} bis {MAX_PLANNER_LIMIT}.
        </p>
        <p style={{ margin: 0, fontSize: 13 }} aria-label="Geltendes Vorzugslimit">
          Es gilt: <strong>höchstens {current} unbearbeitete Requirements</strong>
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}
        >
          <div className="field" style={{ flex: "1 1 120px", minWidth: 0 }}>
            <label htmlFor="planner-limit">Vorzugslimit</label>
            <input
              id="planner-limit"
              className="input"
              type="text"
              inputMode="numeric"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setSaved(false);
              }}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            Speichern
          </button>
        </form>

        {error && (
          <p role="alert" style={{ margin: 0, fontSize: 13, color: "var(--color-bad)" }}>
            {error}
          </p>
        )}
        {saved && !error && (
          <p role="status" style={{ margin: 0, fontSize: 13, color: muted(70) }}>
            Gespeichert — gilt ab dem nächsten Lauf des Planers.
          </p>
        )}
      </div>
    </>
  );
}
