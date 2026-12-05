"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { type SecretEntry, describeSetAt, isOlderThanAYear, secretLabel } from "@/lib/secret-inventory";

// Übersicht der Geheimnisse (req-056): dritte Ansicht des Zustands-Moduls.
// Welche Geheimnisse es gibt, zu welcher App und Umgebung sie gehören. Ein
// Wert steht hier nie — die Antwort des Servers enthält keinen. Neu gelesen
// bei jedem Öffnen der Ansicht: ein gerade gewechseltes Geheimnis steht dann
// mit seinem neuen Datum da.
//
// Am iPhone wird nur senkrecht gerollt: eine Spalte statt einer Tabelle, und
// jeder Text darf überall umbrechen — Namen wie CLOUDFLARE_TUNNEL_TOKEN haben
// keine Leerzeichen.

type Overview = { available: true; secrets: SecretEntry[] } | { available: false; reason: string };

const muted = (pct: number) => `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`;

/** Je App und Umgebung eine Karte, in der Reihenfolge der Antwort. */
function groupByAppEnv(secrets: SecretEntry[]): { label: string; secrets: SecretEntry[] }[] {
  const groups = new Map<string, SecretEntry[]>();
  for (const s of secrets) {
    const label = `${s.app} · ${s.env}`;
    groups.set(label, [...(groups.get(label) ?? []), s]);
  }
  return [...groups.entries()].map(([label, list]) => ({ label, secrets: list }));
}

/** Ein Hinweis an einem Geheimnis — farbig und mit Wort, nicht nur mit Farbe. */
function Finding({ kind, children }: { kind: string; children: ReactNode }) {
  return (
    <span
      data-secret-finding={kind}
      style={{
        alignSelf: "flex-start",
        maxWidth: "100%",
        fontSize: 12,
        fontWeight: 600,
        padding: "2px 8px",
        borderRadius: "var(--radius-sm)",
        color: "var(--color-bad)",
        background: "color-mix(in srgb, var(--color-bad) 14%, transparent)",
        overflowWrap: "anywhere",
      }}
    >
      {children}
    </span>
  );
}

export function SecretOverview({ now }: { now?: Date } = {}) {
  const [overview, setOverview] = useState<Overview | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/secrets", { cache: "no-store" });
      if (!res.ok) {
        setOverview({ available: false, reason: `Server antwortet mit HTTP ${res.status}.` });
        return;
      }
      setOverview((await res.json()) as Overview);
    } catch {
      setOverview({ available: false, reason: "Server nicht erreichbar." });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (overview === null) {
    return <div style={{ fontSize: 13, color: muted(55) }}>Geheimnisse werden gelesen …</div>;
  }
  if (!overview.available) {
    return (
      <div className="card elev-sm" style={{ fontSize: 13, color: muted(70) }}>
        Übersicht nicht verfügbar. {overview.reason}
      </div>
    );
  }
  if (overview.secrets.length === 0) {
    return <div style={{ fontSize: 13, color: muted(55) }}>Keine Geheimnisse gefunden.</div>;
  }

  const today = now ?? new Date();
  const old = overview.secrets.filter((s) => isOlderThanAYear(s.setAt, today)).length;
  const shared = overview.secrets.filter((s) => s.sharedWith.length > 0).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
      <div style={{ fontSize: 13, color: muted(55) }}>
        {overview.secrets.length} Geheimnisse. Gezeigt wird nur der Name — der Wert bleibt in der
        env-Datei.
        {old > 0 && (
          <>
            {" "}
            <strong data-secret-summary="alt" style={{ color: "var(--color-bad)" }}>
              {old} älter als ein Jahr.
            </strong>
          </>
        )}
        {shared > 0 && (
          <>
            {" "}
            <strong data-secret-summary="geteilt" style={{ color: "var(--color-bad)" }}>
              {shared} mit gleichem Wert in dev und prod.
            </strong>
          </>
        )}
      </div>
      {groupByAppEnv(overview.secrets).map((g) => (
        <div key={g.label} className="card elev-sm" data-secret-group={g.label} style={{ gap: 8 }}>
          <div style={{ fontWeight: 600, fontSize: 16, overflowWrap: "anywhere" }}>{g.label}</div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {g.secrets.map((s) => (
              <li
                key={s.name}
                data-secret={`${s.app}|${s.env}|${s.name}`}
                style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}
              >
                <span data-secret-name style={{ fontWeight: 600, fontFamily: "var(--font-mono, monospace)", fontSize: 13, overflowWrap: "anywhere" }}>
                  {s.name}
                </span>
                <span data-secret-origin style={{ fontSize: 12, color: muted(60), overflowWrap: "anywhere" }}>
                  App {s.app} · Umgebung {s.env}
                </span>
                <span data-secret-set-at style={{ fontSize: 12, color: muted(75) }}>
                  {describeSetAt(s)}
                </span>
                {isOlderThanAYear(s.setAt, today) && <Finding kind="alt">älter als ein Jahr</Finding>}
                {s.sharedWith.length > 0 && (
                  <Finding kind="geteilt">
                    gleicher Wert wie {s.sharedWith.map(secretLabel).join(", ")}
                  </Finding>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
