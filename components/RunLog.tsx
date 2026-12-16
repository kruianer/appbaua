"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ERROR_KIND_LABELS } from "@/lib/error-kind";
import { type RunLogEntry, concurrentRepos, mdLabel } from "@/lib/run-log";
import { type RepoColorMap, repoColorCss } from "@/lib/repo-color";

const muted = (pct: number) =>
  `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`;

const STATUS_META: Record<
  RunLogEntry["status"],
  { label: string; color: string }
> = {
  success: { label: "Erfolg", color: "var(--color-accent-300)" },
  error: { label: "Fehler", color: "#f0a3a3" },
  idle: { label: "Leerlauf", color: "var(--color-text)" },
};

function fmt(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}. ${p(d.getHours())}:${p(
    d.getMinutes(),
  )}:${p(d.getSeconds())}`;
}

export function RunLog({
  repoColors,
}: {
  /** req-078: Repo-Name → Ton; fehlt ein Repo, gilt der aus dem Namen. */
  repoColors?: RepoColorMap;
} = {}) {
  const [entries, setEntries] = useState<RunLogEntry[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (p: number) => {
    setLoading(true);
    const res = await fetch(`/api/run-log?page=${p}`);
    const data = await res.json();
    setEntries((prev) =>
      p === 0 ? data.entries : [...prev, ...data.entries],
    );
    setHasMore(data.hasMore);
    setPage(p);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(0);
  }, [load]);

  const concurrent = useMemo(() => concurrentRepos(entries), [entries]);

  // bug-021: Der Verlauf soll sich nach oben und unten scrollen lassen, aber
  // nicht seitlich verschieben. `clip` statt `hidden`, weil hidden einen
  // scrollbaren Bereich anlegt (nur ohne Balken) und das Verschieben per
  // Wischgeste erlaubt bliebe. Damit dabei nichts abgeschnitten wird, brechen
  // die langen Texte weiter unten um, statt über den Rand zu wachsen.
  return (
    <div
      data-runlog-scroll
      style={{
        flex: 1,
        overflowY: "auto",
        overflowX: "clip",
        padding: "0 20px 14px",
      }}
    >
      <div
        style={{
          fontSize: 10,
          letterSpacing: ".12em",
          textTransform: "uppercase",
          color: muted(45),
          margin: "2px 0 var(--space-2)",
        }}
      >
        Verlauf · neueste zuerst
      </div>

      {entries.length === 0 && !loading ? (
        <div
          style={{
            textAlign: "center",
            padding: "var(--space-8) var(--space-4)",
            color: muted(60),
            fontSize: 14,
          }}
        >
          Noch keine Läufe protokolliert.
        </div>
      ) : (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--space-2)",
          }}
        >
          {entries.map((e) => {
            const s = STATUS_META[e.status];
            // req-061: the repos whose runs overlapped this one in time.
            const alongside = concurrent.get(e.id);
            // Second line: the .md this run worked off (req-015). Absent on
            // entries that never recorded one — they get no line at all.
            const md = mdLabel(e);
            // req-078: a stripe in the repo's tone at the left edge — the
            // same for success and failure; only the status badge judges.
            // An entry without a repo (idle summary) gets no stripe.
            const stripe = e.repo ? repoColorCss(e.repo, repoColors) : null;
            return (
              <div
                key={e.id}
                className="card elev-sm"
                data-repo-stripe={stripe ?? undefined}
                style={{
                  gap: 4,
                  padding: "var(--space-3)",
                  ...(stripe ? { borderLeft: `3px solid ${stripe}` } : {}),
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "var(--space-2)",
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: 15, minWidth: 0 }}>
                    {e.repo && e.taskType
                      ? `${e.taskType} × ${e.repo}`
                      // req-044: a budget-skip note names its repo but no
                      // single task type (it covers Bugs+Requirements
                      // together) — show the repo alone rather than falling
                      // back to the idle-summary's "—".
                      : e.repo ?? "—"}
                  </span>
                  <span
                    style={{
                      flex: "none",
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    {/* req-037: Die Fehlerart neben dem Status — damit auf
                        einen Blick erkennbar ist, WORAN es lag, ohne die
                        Meldung lesen zu muessen. Nur bei Fehlern. */}
                    {e.errorKind && (
                      <span
                        style={{
                          fontSize: 11,
                          color: muted(60),
                          border: `1px solid ${muted(25)}`,
                          borderRadius: 999,
                          padding: "2px 9px",
                        }}
                      >
                        {ERROR_KIND_LABELS[e.errorKind]}
                      </span>
                    )}
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: s.color,
                        border: `1px solid ${s.color}`,
                        borderRadius: 999,
                        padding: "2px 9px",
                      }}
                    >
                      {s.label}
                    </span>
                  </span>
                </div>
                {md && (
                  <div
                    style={{
                      fontSize: 13,
                      lineHeight: 1.3,
                      color: muted(60),
                      // overflowWrap statt wordBreak: bricht auch dort, wo es
                      // keine Leerzeichen gibt — bei .md-Namen mit vielen
                      // Bindestrichen genau der Fall (bug-021).
                      overflowWrap: "anywhere",
                    }}
                  >
                    {md}
                  </div>
                )}
                <div style={{ fontSize: 12, color: muted(55) }}>
                  {fmt(e.startedAt)} – {fmt(e.endedAt)}
                </div>
                {alongside && (
                  <div
                    data-concurrent
                    style={{
                      display: "flex",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 6,
                      fontSize: 12,
                    }}
                  >
                    <span style={{ color: muted(45) }}>gleichzeitig mit</span>
                    {/* req-078: each neighbour as its own badge in its
                        repo's tone — dot and name together, never the
                        colour alone. */}
                    {alongside.map((name) => {
                      const c = repoColorCss(name, repoColors);
                      return (
                        <span
                          key={name}
                          data-concurrent-repo={name}
                          data-repo-color={c}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            maxWidth: "100%",
                            fontSize: 11,
                            padding: "2px 8px 2px 6px",
                            borderRadius: 999,
                            overflowWrap: "anywhere",
                            background: `color-mix(in srgb, ${c} 15%, transparent)`,
                            color: `color-mix(in srgb, ${c} 78%, var(--color-text))`,
                            border: `1px solid color-mix(in srgb, ${c} 28%, transparent)`,
                          }}
                        >
                          <i
                            aria-hidden
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: 999,
                              flex: "none",
                              background: c,
                            }}
                          />
                          {name}
                        </span>
                      );
                    })}
                  </div>
                )}
                {e.message && (
                  <div
                    style={{
                      fontSize: 12,
                      color: muted(70),
                      // Der Hauptverursacher von bug-021: Fehlermeldungen
                      // tragen Pfade, JSON und Sitzungs-IDs am Stück, ohne ein
                      // Leerzeichen zum Umbrechen.
                      overflowWrap: "anywhere",
                    }}
                  >
                    {e.message}
                  </div>
                )}
                {/* req-037: Was unmittelbar nach dem Fehler gemessen wurde —
                    und seit req-055, was Claude per `systemblick` am laufenden
                    System nachgesehen hat. Steht bewusst unter der Meldung und
                    in schwaecherem Grau — es ist Beleg, nicht Aussage. */}
                {e.diagnostics && e.diagnostics.length > 0 && (
                  <div
                    style={{
                      fontSize: 11,
                      color: muted(50),
                      fontFamily: "var(--font-mono, ui-monospace, monospace)",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {e.diagnostics.map((d, i) => (
                      <div key={i}>{d}</div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {hasMore && (
        <button
          className="btn btn-secondary btn-block"
          disabled={loading}
          onClick={() => load(page + 1)}
          style={{ marginTop: "var(--space-3)" }}
        >
          {loading ? "lädt…" : "mehr laden"}
        </button>
      )}
    </div>
  );
}
