// Welcher Stand läuft (bug-045)? Der Deploy-Workflow baut die Commit-Kennung
// als APP_COMMIT in das App-Abbild (Dockerfile, docker-compose.yml). Ohne sie —
// lokale Entwicklung, ein von Hand gebautes Abbild — weiß die App es nicht und
// sagt das auch (null), statt zu raten.

/** Die laufende Commit-Kennung aus APP_COMMIT, oder null. */
export function runningCommit(raw: string | undefined): string | null {
  const v = (raw ?? "").trim().toLowerCase();
  return /^[0-9a-f]{7,40}$/.test(v) ? v : null;
}
