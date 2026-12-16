"use client";

import {
  type CSSProperties,
  type TouchEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import type { DashboardData } from "@/lib/dashboard";
import type { PreviewRow } from "@/lib/preview";
import { RECURRING_MD_LABEL } from "@/lib/run-log";
import type { RunningStep } from "@/lib/worker-status";
import { type RepoColorMap, repoColorCss } from "@/lib/repo-color";
import { Tile } from "./Tile";

/** DashboardData plus the "Nächste Aktivitäten" preview (req-022). */
type StatusResponse = DashboardData & { preview: PreviewRow[] };

const muted = (pct: number) =>
  `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`;

const POLL_MS = 5000;

/**
 * Shown instead of a filename for types that are not file-driven (req-008).
 * Shared with the Verlauf, which says the same thing about a finished run
 * (req-015) — the two must not drift apart.
 */
const RECURRING_LABEL = RECURRING_MD_LABEL;

function hhmm(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * The "wann" text of one preview row (req-022): a queue position never
 * invents a clock time — "als nächstes" for the very next thing the worker
 * will do, "danach" for the following queued entry, "in der Warteschlange"
 * for everything further back. A scheduled type instead gets its real next
 * window start, with the date spelled out once it is not today.
 */
function dueText(row: PreviewRow, now: Date): string {
  if (row.due.kind === "queue") {
    if (row.due.position === 0) return "als nächstes";
    if (row.due.position === 1) return "danach";
    return "in der Warteschlange";
  }
  const at = new Date(row.due.at);
  const sameDay =
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate();
  if (sameDay) return `ab ${hhmm(row.due.at)}`;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(at.getDate())}.${p(at.getMonth() + 1)}. ${hhmm(row.due.at)}`;
}

/** Elapsed since an ISO start, as M:SS, updated by the ticking `nowMs`. */
function elapsed(startIso: string, nowMs: number): string {
  const secs = Math.max(0, Math.floor((nowMs - new Date(startIso).getTime()) / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const PHASE_META: Record<
  DashboardData["phase"],
  { label: string; live: boolean }
> = {
  running: { label: "läuft", live: true },
  pause: { label: "Pause", live: false },
  idle: { label: "Leerlauf", live: false },
  stopped: { label: "gestoppt", live: false },
};

/**
 * One run in progress (req-061): "Typ × Repo · seit M:SS", the .md it works
 * on (or the placeholder for recurring types, req-008), the model actually in
 * use (req-027) and the live Claude output — the latter only while it runs;
 * afterwards the result is in the Verlauf (req-004).
 */
function RunDetails({
  run,
  nowMs,
  repoColors,
}: {
  run: RunningStep;
  nowMs: number;
  repoColors?: RepoColorMap;
}) {
  // req-078: a stripe in the repo's tone at the left edge — the name stands
  // right beside it in the first line, so the colour never stands alone.
  const color = repoColorCss(run.repo, repoColors);
  return (
    <div
      data-run={run.repo}
      data-repo-stripe={color}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
        borderLeft: `3px solid ${color}`,
        paddingLeft: "var(--space-3)",
      }}
    >
      <div style={{ fontSize: 15, lineHeight: 1.3 }}>
        {`${run.taskType} × ${run.repo} · seit ${elapsed(run.startedAt, nowMs)}`}
      </div>
      <div
        style={{
          fontSize: 13,
          lineHeight: 1.3,
          color: muted(60),
          wordBreak: "break-word",
        }}
      >
        {run.md ?? RECURRING_LABEL}
      </div>
      {run.model && (
        <div
          style={{
            display: "inline-flex",
            alignSelf: "flex-start",
            fontSize: 11,
            fontWeight: 600,
            color: `color-mix(in srgb, ${color} 80%, var(--color-text))`,
            border: `1px solid color-mix(in srgb, ${color} 55%, transparent)`,
            padding: "1px 8px",
            borderRadius: 999,
          }}
        >
          {`Modell: ${run.model}`}
        </div>
      )}
      {run.output && (
        <pre
          aria-label="Live-Ausgabe"
          style={{
            margin: "var(--space-2) 0 0",
            // req-022: half as tall as before — the user wants to see THAT
            // something is happening, not read it in detail.
            maxHeight: 110,
            overflow: "auto",
            padding: "var(--space-2)",
            borderRadius: "var(--radius-md)",
            background: "color-mix(in srgb, var(--color-text) 8%, transparent)",
            color: muted(72),
            fontFamily: "var(--font-mono, ui-monospace, monospace)",
            fontSize: 11,
            lineHeight: 1.4,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {run.output}
        </pre>
      )}
    </div>
  );
}

/**
 * The runs in progress as tabs (req-062) — only when more than one runs; a
 * single run is shown as before. The tab row wraps instead of scrolling, so
 * every running repo is visible at a glance and no name gets cut off, even
 * with five runs on a phone. Click a tab (laptop) or swipe the panel
 * (phone): left shows the next repo, right the previous one.
 *
 * The selection follows the repo, not the position: when another run ends,
 * the chosen repo stays chosen. When the chosen run itself ends, the tab now
 * at its place (or the last one) takes over, so the panel never goes blank.
 */
function RunTabs({
  runs,
  nowMs,
  repoColors,
}: {
  runs: RunningStep[];
  nowMs: number;
  repoColors?: RepoColorMap;
}) {
  // The chosen repo and where its tab stood, so that a run that ends can hand
  // over to the tab now at its place.
  const [chosen, setChosen] = useState<{ repo: string; at: number } | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  let index = runs.findIndex((r) => r.repo === chosen?.repo);
  if (index < 0) index = Math.min(chosen?.at ?? 0, runs.length - 1);
  const current = runs[index];

  // Pin the selection to the repo now shown — also the first one nobody chose
  // and the stand-in for a run that just ended — so it neither jumps when
  // other runs come and go nor snaps back once an ended repo runs again.
  // Derived from the latest choice, not from this render's: a click that
  // lands while this is still pending must win.
  useEffect(() => {
    setChosen((prev) => {
      const found = runs.findIndex((r) => r.repo === prev?.repo);
      const at = found >= 0 ? found : Math.min(prev?.at ?? 0, runs.length - 1);
      return prev?.repo === runs[at].repo && prev.at === at
        ? prev
        : { repo: runs[at].repo, at };
    });
  }, [runs]);

  const select = (i: number) => {
    const at = Math.max(0, Math.min(runs.length - 1, i));
    setChosen({ repo: runs[at].repo, at });
  };

  const SWIPE_PX = 40;
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    touch.current = t ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // Only a clearly sideways gesture switches — scrolling the page stays a scroll.
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) <= Math.abs(dy)) return;
    select(dx < 0 ? index + 1 : index - 1);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
      <div
        role="tablist"
        aria-label="Laufende Repos"
        style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
      >
        {runs.map((run, i) => {
          const selected = i === index;
          // req-078: each tab carries a dot in its repo's tone, which pulses
          // while the run works (still under "Bewegung reduzieren").
          const color = repoColorCss(run.repo, repoColors);
          return (
            <button
              key={run.repo}
              type="button"
              role="tab"
              id={`run-tab-${run.repo}`}
              aria-selected={selected}
              aria-controls="run-tab-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => select(i)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") select(i + 1);
                if (e.key === "ArrowLeft") select(i - 1);
              }}
              style={{
                ["--repo" as string]: color,
                flex: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                maxWidth: "100%",
                minHeight: 32,
                padding: "4px 12px 4px 10px",
                borderRadius: 999,
                fontSize: 13,
                fontWeight: selected ? 600 : 400,
                cursor: "pointer",
                // Long names break rather than being cut off (req-062).
                whiteSpace: "normal",
                overflowWrap: "anywhere",
                textAlign: "left",
                color: selected ? "var(--color-text)" : muted(70),
                background: selected
                  ? `color-mix(in srgb, ${color} 26%, transparent)`
                  : "transparent",
                border: `1px solid ${selected ? color : muted(20)}`,
              } as CSSProperties}
            >
              <span className="repo-dot" data-repo-dot={color} aria-hidden />
              {run.repo}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id="run-tab-panel"
        aria-labelledby={`run-tab-${current.repo}`}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        // Vertical scrolling stays with the browser; sideways is the swipe.
        style={{ touchAction: "pan-y" }}
      >
        <RunDetails run={current} nowMs={nowMs} repoColors={repoColors} />
      </div>
    </div>
  );
}

export function WorkerDashboard({
  repoColors,
}: {
  /** req-078: Repo-Name → Ton; fehlt ein Repo, gilt der aus dem Namen. */
  repoColors?: RepoColorMap;
} = {}) {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [nowMs, setNowMs] = useState(() => 0);

  // Poll the status every 5s. The preview field inside this same response is
  // NOT rebuilt by this poll — the worker loop rebuilds it after every pass
  // (req-022); this just reads whatever it last wrote.
  useEffect(() => {
    let alive = true;
    const fetchStatus = async () => {
      try {
        const res = await fetch("/api/worker-status", { cache: "no-store" });
        if (!res.ok) return;
        const d = (await res.json()) as StatusResponse;
        if (alive) setData(d);
      } catch {
        /* keep last known state */
      }
    };
    void fetchStatus();
    const id = setInterval(fetchStatus, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // Tick every second so the running timer counts up smoothly between polls.
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const phase = data?.phase ?? "idle";
  const meta = PHASE_META[phase];

  // req-061: every run in progress — as tabs once there is more than one
  // (req-062). A status from before
  // req-061 carries only the single step; it then reads as one run.
  // During a pause (a rate limit hit by one run), the runs still finishing
  // their step stay listed.
  const runs: RunningStep[] =
    (phase === "running" || phase === "pause") && data
      ? data.runs && data.runs.length > 0
        ? data.runs
        : phase === "running" && data.currentRepo && data.currentType
          ? [
              {
                repo: data.currentRepo,
                taskType: data.currentType,
                md: data.currentMd,
                output: data.currentOutput,
                model: data.currentModel,
                startedAt: data.stepStartedAt ?? new Date(nowMs).toISOString(),
              },
            ]
          : []
      : [];

  let statusLine = "…";
  if (data) {
    if (phase === "running" && runs.length > 1) {
      statusLine = `${runs.length} Läufe gleichzeitig`;
    } else if (phase === "pause" && data.pauseUntil) {
      // A rate-limit pause carries its own reason (req-029); the empty pause
      // shows the plain wait.
      statusLine = data.pauseReason
        ? `${data.pauseReason} ${hhmm(data.pauseUntil)}`
        : `Pause bis ${hhmm(data.pauseUntil)}`;
    } else if (phase === "stopped") {
      statusLine = "Worker gestoppt";
    } else if (phase !== "running") {
      statusLine = "Leerlauf — nichts zu tun";
    }
  }

  return (
    <div
            style={{
              flex: 1,
              overflowY: "auto",
              // bug-021: vertikal scrollen ja, seitlich verschieben nein.
              overflowX: "clip",
              padding: "0 20px 14px",
            }}
          >
      {/* Status card */}
      <div
        className="card elev-md"
        style={{
          gap: "var(--space-2)",
          background:
            "linear-gradient(180deg, color-mix(in srgb, var(--color-accent) 12%, var(--color-surface)), var(--color-surface))",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span
            style={{
              fontSize: 10,
              letterSpacing: ".14em",
              textTransform: "uppercase",
              color: "var(--color-accent-300)",
            }}
          >
            Worker
          </span>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 11,
              color: "var(--color-accent-300)",
              border: "1px solid var(--color-accent)",
              padding: "2px 9px",
              borderRadius: 999,
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: 999,
                flex: "none",
                background: meta.live ? "var(--color-accent)" : muted(35),
                animation: meta.live ? "wpulse 1.6s ease-in-out infinite" : "none",
              }}
            />
            {meta.label}
          </span>
        </div>
        {(phase !== "running" || runs.length > 1) && (
          <div style={{ fontSize: 15, lineHeight: 1.3 }}>{statusLine}</div>
        )}
        {/* req-062: with no run at all, say so — "Leerlauf" already does;
            a pause or a stopped worker gets it spelled out. */}
        {data && runs.length === 0 && (phase === "pause" || phase === "stopped") && (
          <div style={{ fontSize: 12, color: muted(60) }}>Gerade läuft nichts.</div>
        )}
        {phase === "pause" && runs.length > 0 && (
          <div style={{ fontSize: 12, color: muted(60) }}>
            Diese Läufe beenden noch ihren Schritt — ein neuer beginnt erst nach
            der Pause.
          </div>
        )}
        {runs.length > 1 ? (
          <RunTabs runs={runs} nowMs={nowMs} repoColors={repoColors} />
        ) : (
          runs.map((run) => (
            <RunDetails
              key={run.repo}
              run={run}
              nowMs={nowMs}
              repoColors={repoColors}
            />
          ))
        )}
      </div>

      {/* Dashboard tiles */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "var(--space-2)",
          marginTop: "var(--space-2)",
        }}
      >
        <Tile
          label="Heute"
          value={data ? `${data.today.done}` : "–"}
          sub={data ? `${data.today.errors} Fehler` : ""}
        />
        <Tile
          label="Aktive Repos"
          value={data ? `${data.activeRepos}` : "–"}
          sub={data ? `von ${data.totalRepos}` : ""}
        />
        <Tile
          label="Fällige Typen"
          value={data ? `${data.dueTypes}` : "–"}
          sub="jetzt"
        />
        <Tile
          label="Letzter Fehler"
          value={data?.lastError ? hhmm(data.lastError.at) : "—"}
          sub={data?.lastError ? "" : "Kein Fehler bisher"}
        />
      </div>

      {/* req-022: "Nächste Aktivitäten" — what the worker will do next. Since
          req-079 it is the worker's own queue, position for position
          (urgency first, repo priority second), rebuilt by the worker every
          time a run ends; the 5s poll picks it up without a reload. */}
      <div
        style={{
          fontSize: 10,
          letterSpacing: ".12em",
          textTransform: "uppercase",
          color: muted(45),
          margin: "var(--space-4) 0 var(--space-2)",
        }}
      >
        Nächste Aktivitäten
      </div>
      {data && (data.preview ?? []).length === 0 ? (
        <div
          style={{
            textAlign: "center",
            padding: "var(--space-4)",
            color: muted(55),
            fontSize: 13,
          }}
        >
          Nichts geplant
        </div>
      ) : (
        <div
          style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}
        >
          {(data?.preview ?? []).map((row, i) => (
            <div
              key={`${row.repo}-${row.taskType}-${i}`}
              className="card elev-sm"
              style={{ gap: 2, padding: "var(--space-3)" }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "var(--space-2)",
                }}
              >
                <span style={{ fontWeight: 600, fontSize: 14, minWidth: 0 }}>
                  {row.due.kind === "queue" && (
                    <span
                      aria-label={`Position ${row.due.position + 1}`}
                      style={{ color: muted(55), fontVariantNumeric: "tabular-nums" }}
                    >
                      {row.due.position + 1}.{" "}
                    </span>
                  )}
                  {row.taskType} × {row.repo}
                </span>
                <span
                  style={{
                    flex: "none",
                    fontSize: 11,
                    color: muted(60),
                  }}
                >
                  {dueText(row, new Date(nowMs || Date.now()))}
                </span>
              </div>
              <div style={{ fontSize: 12, color: muted(60), wordBreak: "break-word" }}>
                {row.mdName}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
