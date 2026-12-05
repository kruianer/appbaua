"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_BR_DAILY_RUNS,
  DEFAULT_BR_WEEKLY_RUNS,
  MAX_BR_DAILY_RUNS,
  MAX_BR_WEEKLY_RUNS,
  MIN_BR_DAILY_RUNS,
  MIN_BR_WEEKLY_RUNS,
  normalizeBrDailyRuns,
  normalizeBrWeeklyRuns,
  type BrPace,
} from "@/lib/business-requirements-pace";

// Abschnitt "Tempo der Business Requirements" der Einstellungsseite (req-065):
// wie viele Läufe der Task je Repo und Woche bekommt und wie viele davon am
// selben Tag stattfinden dürfen — für alle Repos gemeinsam. Lädt und speichert
// über /api/worker-state und fasst dabei nur diese beiden Werte an.

const muted = (pct: number) =>
  `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`;

const DEFAULT_PACE: BrPace = {
  weeklyRuns: DEFAULT_BR_WEEKLY_RUNS,
  dailyRuns: DEFAULT_BR_DAILY_RUNS,
};

function paceOf(state: { brWeeklyRuns?: unknown; brDailyRuns?: unknown }): BrPace {
  return {
    weeklyRuns: normalizeBrWeeklyRuns(state.brWeeklyRuns),
    dailyRuns: normalizeBrDailyRuns(state.brDailyRuns),
  };
}

export function BusinessRequirementsPace() {
  const [current, setCurrent] = useState<BrPace>(DEFAULT_PACE);
  const [weekly, setWeekly] = useState(String(DEFAULT_BR_WEEKLY_RUNS));
  const [daily, setDaily] = useState(String(DEFAULT_BR_DAILY_RUNS));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const show = useCallback((pace: BrPace) => {
    setCurrent(pace);
    setWeekly(String(pace.weeklyRuns));
    setDaily(String(pace.dailyRuns));
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/worker-state", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (alive && data?.state) show(paceOf(data.state));
      } catch {
        /* Standard stehen lassen */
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
    const notSaved = `Das Tempo wurde nicht gespeichert. Es bleibt bei ${current.weeklyRuns} pro Woche und ${current.dailyRuns} pro Tag.`;
    try {
      // Die Felder gehen als Text an den Server — ein leeres Feld ist dort
      // genauso unsinnig wie eine 0 und wird mit Hinweis abgelehnt.
      const res = await fetch("/api/worker-state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brWeeklyRuns: weekly.trim(), brDailyRuns: daily.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? notSaved);
        return;
      }
      if (data?.state) show(paceOf(data.state));
      setSaved(true);
    } catch {
      setError(notSaved);
    } finally {
      setSaving(false);
    }
  }, [saving, weekly, daily, current, show]);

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
        Tempo der Business Requirements
      </div>

      <div className="card elev-sm" style={{ gap: "var(--space-3)" }}>
        <p style={{ margin: 0, fontSize: 13, color: muted(70) }}>
          So oft darf der Worker je Repo aus einem Business-Requirements-Dokument
          Entwürfe schreiben — zehn je Lauf, für alle Repos gleich. Erlaubt sind{" "}
          {MIN_BR_WEEKLY_RUNS} bis {MAX_BR_WEEKLY_RUNS} Läufe pro Woche und{" "}
          {MIN_BR_DAILY_RUNS} bis {MAX_BR_DAILY_RUNS} pro Tag. Bugs und
          Requirements haben ihr eigenes Budget.
        </p>
        <p style={{ margin: 0, fontSize: 13 }} aria-label="Geltendes Tempo">
          Es gilt: <strong>{current.weeklyRuns} pro Woche</strong>,{" "}
          <strong>{current.dailyRuns} pro Tag</strong>
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}
        >
          <div className="field" style={{ flex: "1 1 120px", minWidth: 0 }}>
            <label htmlFor="br-weekly-runs">Läufe pro Woche</label>
            <input
              id="br-weekly-runs"
              className="input"
              type="text"
              inputMode="numeric"
              value={weekly}
              onChange={(e) => {
                setWeekly(e.target.value);
                setSaved(false);
              }}
            />
          </div>
          <div className="field" style={{ flex: "1 1 120px", minWidth: 0 }}>
            <label htmlFor="br-daily-runs">Läufe pro Tag</label>
            <input
              id="br-daily-runs"
              className="input"
              type="text"
              inputMode="numeric"
              value={daily}
              onChange={(e) => {
                setDaily(e.target.value);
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
            Gespeichert — gilt ab dem nächsten Durchgang.
          </p>
        )}
      </div>
    </>
  );
}
