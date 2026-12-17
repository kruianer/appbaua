"use client";

import type { ReactNode } from "react";
import { Icon } from "./Icon";
import type { Repo, RepoModel } from "@/lib/repos";
import { REPO_MODELS, REPO_MODEL_LABELS } from "@/lib/repos";
import {
  type RepoColor,
  REPO_TONES,
  defaultRepoColor,
  toneCss,
} from "@/lib/repo-color";

// req-066: die Einstellungen eines aufgeklappten Repos. Früher eine einzige
// umbrechende Flex-Reihe (req-030); jetzt beschriftete Zeilen — links, worum
// es geht, rechts der Schalter oder das Feld — in einem Raster, das am
// Telefon eine, ab Tablet-Breite zwei Spalten hat. Das Umstellen auf den
// appbaua-Standard ist eine Handlung, keine Einstellung, und steht darum
// abgesetzt darunter, mit seiner Meldung als eigenem Block.

function muted(pct: number) {
  return `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`;
}

const fieldStyle = {
  flex: "none",
  fontSize: 12,
  padding: "5px 8px",
  borderRadius: "var(--radius-sm, 6px)",
  background: "var(--color-surface)",
  color: "var(--color-text)",
  border: "1px solid color-mix(in srgb, var(--color-text) 20%, transparent)",
} as const;

/** Eine beschriftete Einstellung: links die Beschriftung, rechts das Bedienelement. */
function SettingRow({
  label,
  control,
  children,
}: {
  label: string;
  control: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div data-setting={label} style={{ minWidth: 0 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "var(--space-3)",
          minHeight: 32,
        }}
      >
        <span
          data-setting-label
          style={{
            // AC2: nie abschneiden — lieber umbrechen.
            minWidth: 0,
            overflowWrap: "anywhere",
            fontSize: 13,
            color: muted(80),
          }}
        >
          {label}
        </span>
        {control}
      </div>
      {children}
    </div>
  );
}

function Switch({
  checked,
  label,
  onClick,
}: {
  checked: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onClick}
      style={{
        flex: "none",
        width: 40,
        height: 24,
        borderRadius: 999,
        border: "none",
        padding: 3,
        display: "flex",
        cursor: "pointer",
        justifyContent: checked ? "flex-end" : "flex-start",
        background: checked
          ? "var(--color-accent)"
          : "color-mix(in srgb, var(--color-text) 22%, transparent)",
        transition: "background .15s ease",
      }}
    >
      <span
        style={{
          width: 18,
          height: 18,
          borderRadius: 999,
          background: "var(--color-bg)",
          boxShadow: "0 1px 2px rgba(0,0,0,.4)",
        }}
      />
    </button>
  );
}

export function RepoSettings({
  repo,
  columns,
  usage,
  busy,
  convertDisabled,
  result,
  onConvert,
  onModel,
  onColor,
  onBudgetChange,
  onBudgetCommit,
  onToggleMonitored,
  onToggleSelfAssign,
}: {
  repo: Repo;
  /** 1 am Telefon, 2 ab Tablet-Breite. */
  columns: 1 | 2;
  /** Diese Woche verbrauchte Läufe (req-044). */
  usage: number;
  busy: boolean;
  convertDisabled: boolean;
  result?: { ok: boolean; text: string };
  onConvert: () => void;
  onModel: (model: RepoModel) => void;
  /** req-078: einen der zwölf Töne für Aktivität und Verlauf wählen. */
  onColor: (color: RepoColor) => void;
  onBudgetChange: (value: number | null) => void;
  onBudgetCommit: () => void;
  onToggleMonitored: () => void;
  onToggleSelfAssign: () => void;
}) {
  const r = repo;
  // req-078: die Farbe hat immer einen Wert — ohne gespeicherten Ton der
  // aus dem Namen vorbelegte.
  const color = r.color ?? defaultRepoColor(r.name);
  return (
    <div
      data-repo-settings
      style={{
        flexBasis: "100%",
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-4)",
      }}
    >
      <div
        data-settings-grid
        data-columns={columns}
        style={{
          display: "grid",
          // minmax(0, …): eine Spalte darf schmaler werden als ihr Inhalt
          // will — sonst schiebt ein langer Text die Seite seitlich (AC2).
          gridTemplateColumns:
            columns === 2 ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)",
          gap: "var(--space-2) var(--space-6)",
        }}
      >
        {/* req-028: welches Claude-Modell die Läufe dieses Repos nutzen. */}
        <SettingRow
          label="Modell"
          control={
            <select
              aria-label={`${r.name}: Modell`}
              value={r.model}
              onChange={(e) => onModel(e.target.value as RepoModel)}
              style={{ ...fieldStyle, maxWidth: "60%" }}
            >
              {REPO_MODELS.map((m) => (
                <option key={m} value={m}>
                  {REPO_MODEL_LABELS[m]}
                </option>
              ))}
            </select>
          }
        />
        {/* req-078: der Ton dieses Repos in Aktivität und Verlauf — einer
            aus zwölf. Mehrere Repos dürfen denselben haben, ohne Warnung. */}
        <SettingRow
          label="Farbe"
          control={
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "var(--space-2)",
                flex: "none",
              }}
            >
              <span
                data-color-swatch
                aria-hidden
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 999,
                  flex: "none",
                  background: toneCss(color),
                }}
              />
              <select
                aria-label={`${r.name}: Farbe`}
                value={color}
                onChange={(e) => onColor(e.target.value as RepoColor)}
                style={fieldStyle}
              >
                {REPO_TONES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </span>
          }
        />
        {/* req-044: wie viele Bugs+Requirements der Worker hier pro Woche
            höchstens abarbeitet; leer = kein Budget. req-066: was die Zahl
            bedeutet und was ein leeres Feld bedeutet, steht dabei; der
            Verbrauch ist eine eigene Angabe darunter. */}
        <SettingRow
          label="Wochenbudget"
          control={
            <input
              type="number"
              min={1}
              inputMode="numeric"
              aria-label={`${r.name}: Wochenbudget`}
              aria-describedby={`budget-hint-${r.id}`}
              value={r.weeklyBudget ?? ""}
              onChange={(e) => {
                const raw = e.target.value;
                onBudgetChange(raw === "" ? null : Number(raw));
              }}
              onBlur={onBudgetCommit}
              placeholder="kein Budget"
              style={{ ...fieldStyle, width: 110 }}
            />
          }
        >
          <div
            id={`budget-hint-${r.id}`}
            data-budget-hint
            style={{ fontSize: 12, lineHeight: 1.35, color: muted(55) }}
          >
            Höchstens so viele Bugs und Requirements pro Woche. Leer = kein
            Budget, der Worker arbeitet ohne Grenze.
          </div>
          {r.weeklyBudget != null && (
            <div
              data-budget-usage
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "var(--space-3)",
                marginTop: "var(--space-2)",
                fontSize: 13,
                color: muted(80),
              }}
            >
              <span>Diese Woche verbraucht</span>
              <span>
                {usage} von {r.weeklyBudget}
              </span>
            </div>
          )}
        </SettingRow>
        {/* req-032: überwachen — eigene Bedeutung, unabhängig vom Aktiv-Schalter. */}
        <SettingRow
          label="überwachen"
          control={
            <Switch
              checked={r.monitored}
              label={`${r.name} überwachen`}
              onClick={onToggleMonitored}
            />
          }
        />
        {/* req-047: Selbstauftrag — gehört dem Repo, nicht der Task-Art. */}
        <SettingRow
          label="Selbstauftrag"
          control={
            <Switch
              checked={Boolean(r.selfAssign)}
              label={`${r.name} Selbstauftrag`}
              onClick={onToggleSelfAssign}
            />
          }
        />
      </div>
      {/* req-012: eine Handlung, keine Einstellung — abgesetzt durch eine
          Trennlinie, die Meldung darunter als eigener Block. */}
      <div
        data-convert-section
        style={{
          borderTop: "1px solid var(--color-divider)",
          paddingTop: "var(--space-4)",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: "var(--space-3)",
          minWidth: 0,
        }}
      >
        <button
          className="btn btn-secondary"
          aria-label={`${r.name} auf appbaua umstellen`}
          onClick={onConvert}
          disabled={convertDisabled}
          style={{ flex: "none", fontSize: 12, padding: "6px 10px" }}
        >
          <Icon name="sync" size={15} />
          {busy ? "Wird umgestellt …" : "Auf appbaua umstellen"}
        </button>
        {result && (
          <div
            data-convert-result={result.ok ? "ok" : "error"}
            role={result.ok ? "status" : "alert"}
            style={{
              alignSelf: "stretch",
              minWidth: 0,
              fontSize: 12,
              lineHeight: 1.35,
              // AC10: mehrzeilige Meldungen behalten ihre Zeilen und brechen
              // um, statt seitlich über den Rand zu laufen.
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              padding: "var(--space-2) var(--space-3)",
              borderRadius: "var(--radius-sm)",
              borderLeft: `3px solid ${
                result.ok ? "var(--color-divider)" : "var(--color-bad)"
              }`,
              color: result.ok ? muted(70) : "var(--color-bad)",
            }}
          >
            {!result.ok && (
              <strong style={{ display: "block", fontWeight: 600 }}>Fehler</strong>
            )}
            <span>{result.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}
