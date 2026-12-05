"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_RUN_TIMEOUT_MINUTES,
  formatRunTimeout,
  normalizeRunTimeout,
} from "@/lib/run-timeout";

// Abschnitt "Zeitlimit eines Laufs" der Einstellungsseite (req-063): wie lange
// ein Lauf höchstens dauern darf — für alle Repos und den Chat. Lädt und
// speichert über /api/worker-state und fasst dabei nur das Zeitlimit an.

const muted = (pct: number) =>
  `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`;

type Unit = "min" | "h";

/** Ganze Stunden zeigt das Feld in Stunden, alles andere in Minuten. */
function toField(minutes: number): { value: string; unit: Unit } {
  return minutes % 60 === 0
    ? { value: String(minutes / 60), unit: "h" }
    : { value: String(minutes), unit: "min" };
}

/** Was das Feld ergibt, in Minuten — null, wenn dort keine Zahl steht. */
function toMinutes(value: string, unit: Unit): number | null {
  const text = value.trim().replace(",", ".");
  if (text === "") return null;
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return unit === "h" ? n * 60 : n;
}

export function RunTimeout() {
  const [current, setCurrent] = useState(DEFAULT_RUN_TIMEOUT_MINUTES);
  const [value, setValue] = useState(toField(DEFAULT_RUN_TIMEOUT_MINUTES).value);
  const [unit, setUnit] = useState<Unit>(toField(DEFAULT_RUN_TIMEOUT_MINUTES).unit);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const show = useCallback((minutes: number) => {
    setCurrent(minutes);
    const field = toField(minutes);
    setValue(field.value);
    setUnit(field.unit);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/worker-state", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (alive && data?.state) show(normalizeRunTimeout(data.state.runTimeoutMinutes));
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
    try {
      const res = await fetch("/api/worker-state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runTimeoutMinutes: toMinutes(value, unit) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(
          data?.error ??
            `Das Zeitlimit wurde nicht gespeichert. Es bleibt bei ${formatRunTimeout(current)}.`,
        );
        return;
      }
      if (data?.state) show(normalizeRunTimeout(data.state.runTimeoutMinutes));
      setSaved(true);
    } catch {
      setError(
        `Das Zeitlimit wurde nicht gespeichert. Es bleibt bei ${formatRunTimeout(current)}.`,
      );
    } finally {
      setSaving(false);
    }
  }, [saving, value, unit, current, show]);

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
        Zeitlimit eines Laufs
      </div>

      <div className="card elev-sm" style={{ gap: "var(--space-3)" }}>
        <p style={{ margin: 0, fontSize: 13, color: muted(70) }}>
          So lange darf ein Lauf höchstens dauern — für alle Repos und den
          Chat. Erlaubt sind 10 Minuten bis 12 Stunden. Ein Lauf, der schon
          läuft, behält seine bisherige Grenze.
        </p>
        <p style={{ margin: 0, fontSize: 13 }} aria-label="Geltendes Zeitlimit">
          Es gilt: <strong>{formatRunTimeout(current)}</strong>
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}
        >
          <div className="field" style={{ flex: "1 1 120px", minWidth: 0 }}>
            <label htmlFor="run-timeout-value">Zeitlimit</label>
            <input
              id="run-timeout-value"
              className="input"
              type="text"
              inputMode="decimal"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setSaved(false);
              }}
            />
          </div>
          <div className="field" style={{ flex: "none" }}>
            <label htmlFor="run-timeout-unit">Einheit</label>
            <select
              id="run-timeout-unit"
              className="input"
              value={unit}
              onChange={(e) => {
                setUnit(e.target.value as Unit);
                setSaved(false);
              }}
            >
              <option value="h">Stunden</option>
              <option value="min">Minuten</option>
            </select>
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
            Gespeichert — gilt ab dem nächsten Lauf.
          </p>
        )}
      </div>
    </>
  );
}
