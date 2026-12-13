import { frontmatterValue } from "./frontmatter";
import { GUIDE_FIELD, isChapterName } from "./guide";

// req-074: Ein Deploy je Handbuchseite statt je Requirement.
//
// Requirements, die aus einer Handbuchseite entstanden sind, tragen
// `guide: <kapitel>` im Frontmatter (req-077). Alles mit demselben Kapitel
// gehört zu EINER Seite, und die Seite ist die Einheit der Auslieferung:
//
//  - Jedes fertige Requirement der Seite wird weiter sofort gepusht — nach
//    einem Abbruch ist nichts verloren. Geprüft wird es nur mit den Tests, die
//    seine Änderung betrifft. `[skip ci]` bekommt der Push nur, wenn er
//    ausschließlich Verwaltungsdateien trägt (bug-056): Code geht immer mit
//    einem dev-Deploy hinaus.
//  - Ist das letzte Requirement der Seite fertig, läuft einmal die volle
//    Suite, und danach EIN Deploy für die ganze Seite.
//  - Welche Requirements einer Seite fertig, aber noch nicht ausgeliefert
//    sind, steht in einer eigenen Datei des Workers IM Repo. Darum vermischt
//    sich nichts zwischen Repos, und ein Lauf, der zwischen Push und Deploy
//    abbricht, hinterlässt dem nächsten Lauf dieses Repos die Liste.
//
// Hier steht nur Logik ohne Seiteneffekte; den Ablauf macht execute-step.ts.

/** Die Datei, in der der Worker fertige, noch nicht ausgelieferte Requirements je Seite führt. */
export const PAGE_PENDING_FILE = "delivery/guide-pending.json";

/** Kapitel → Dateinamen der fertigen, noch nicht ausgelieferten Requirements. */
export type PagePending = Record<string, string[]>;

/**
 * Was GitHub Actions in der Commit-Nachricht des obersten Commits eines Pushs
 * liest, um für diesen Push KEINEN Workflow zu starten. Gilt für jedes Repo,
 * unabhängig von dessen `paths-ignore` — darauf darf sich der Push ohne Deploy
 * nicht verlassen (req-074, Constraints).
 */
export const SKIP_CI = "[skip ci]";

/** Wo die Workflows eines Repos liegen. */
export const WORKFLOWS_DIR = ".github/workflows";

/** Das Kapitel, zu dem ein Requirement gehört — oder null, wenn es zu keiner Seite gehört. */
export function guideOfRequirement(md: string | null): string | null {
  if (!md) return null;
  const value = frontmatterValue(md, GUIDE_FIELD);
  if (!value) return null;
  const chapter = value.trim();
  return isChapterName(chapter) ? chapter : null;
}

/** Die Liste aus der Datei. Kaputt oder fehlend heißt: nichts offen. */
export function parsePending(text: string | null): PagePending {
  if (!text) return {};
  try {
    const raw = JSON.parse(text) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: PagePending = {};
    for (const [chapter, mds] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(mds)) continue;
      const names = mds.filter((m): m is string => typeof m === "string" && m.length > 0);
      if (names.length > 0) out[chapter] = [...new Set(names)];
    }
    return out;
  } catch {
    return {};
  }
}

/** Die Liste als Dateiinhalt — sortiert, damit ein Diff nur die echte Änderung zeigt. */
export function serializePending(pending: PagePending): string {
  const sorted: PagePending = {};
  for (const chapter of Object.keys(pending).sort()) {
    const mds = pending[chapter];
    if (mds.length > 0) sorted[chapter] = [...mds].sort();
  }
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

/** Ein fertiges Requirement zur Seite hinzufügen (doppelt zählt einmal). */
export function withFinished(pending: PagePending, chapter: string, md: string): PagePending {
  const mds = pending[chapter] ?? [];
  return { ...pending, [chapter]: mds.includes(md) ? mds : [...mds, md] };
}

/** Die Seite ist ausgeliefert oder zurückgegeben — sie verschwindet aus der Liste. */
export function withoutPage(pending: PagePending, chapter: string): PagePending {
  const next = { ...pending };
  delete next[chapter];
  return next;
}

/** Ein Requirement im Verlauf: nur seine Kennung, ohne den langen Dateinamen. */
export function requirementLabel(md: string): string {
  const m = md.match(/^((?:req|bug)-\d+)/i);
  return m ? m[1] : md.replace(/\.md$/i, "");
}

/** "req-201, req-202 und req-203" */
export function listLabels(mds: string[]): string {
  const labels = [...new Set(mds)].sort().map(requirementLabel);
  if (labels.length <= 1) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} und ${labels[labels.length - 1]}`;
}

/** Was der Verlauf sagt, wenn ein Requirement fertig ist, seine Seite aber nicht. */
export function incompleteText(chapter: string, open: string[], deployed = false): string {
  // bug-056: Trug der Push Code, ging er ohne `[skip ci]` hinaus — dann läuft der dev-Deploy.
  const deploy = deployed ? "Deploy über den Push, weil Code dabei ist" : "kein Deploy";
  return `Seite ${chapter} unvollständig — es ${open.length === 1 ? "wartet" : "warten"} noch ${listLabels(open)}; ${deploy}`;
}

/** Was der Verlauf sagt, wenn die Seite vollständig ausgeliefert wird. */
export function completeText(chapter: string, mds: string[], deploy: string): string {
  return `Seite ${chapter} vollständig: ${listLabels(mds)} — ein Deploy für die ganze Seite (${deploy})`;
}

/** Was der Verlauf sagt, wenn die volle Suite am Ende der Seite rot ist. */
export function pageRedText(chapter: string, mds: string[]): string {
  return `Seite ${chapter}: ${listLabels(mds)} zurück nach ready/ — die Kriterien bleiben abgehakt, der nächste Lauf arbeitet nur das Rote nach`;
}

/** Der Abschnitt, den eine zurückgegebene .md bekommt, damit der nächste Lauf weiß, was rot war. */
export const RED_SUITE_HEADING = "# Volle Test-Suite rot (Worker, req-074)";

/**
 * Die .md mit dem Grund, warum sie zurück in ready/ liegt. Die Abnahmekriterien
 * bleiben, wie sie sind — abgehakt bleibt abgehakt. Ein älterer Hinweis wird
 * ersetzt, nicht angehäuft.
 */
export function withRedSuiteNote(md: string, chapter: string, reason: string): string {
  const idx = md.indexOf(`\n${RED_SUITE_HEADING}`);
  const base = (idx >= 0 ? md.slice(0, idx) : md).replace(/\s+$/, "");
  return [
    base,
    "",
    RED_SUITE_HEADING,
    "",
    `Alle Requirements der Seite \`${chapter}\` waren fertig, aber die volle`,
    "Test-Suite danach war rot. Die abgehakten Kriterien gelten weiter —",
    "mach die Suite grün, ohne Erledigtes neu zu bauen.",
    "",
    "```",
    reason.trim(),
    "```",
    "",
  ].join("\n");
}

/** Wie ein Repo seinen Deploy auslösen lässt (req-074, Constraints). */
export type DeployTrigger = {
  /** Dateiname unter .github/workflows/. */
  file: string;
  /** Hat der Workflow `workflow_dispatch` — kann der Worker ihn ohne Push starten? */
  dispatch: boolean;
  /** Filtert der Push-Auslöser nach Pfaden (`paths`/`paths-ignore`)? */
  pathFilters: boolean;
};

/** Der `on:`-Block eines Workflows als Text (oder die Inline-Angabe). */
function onBlock(content: string): string {
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex((l) => /^["']?on["']?\s*:/.test(l));
  if (start < 0) return "";
  const inline = lines[start].replace(/^["']?on["']?\s*:/, "").trim();
  if (inline) return inline;
  const body: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() && !/^\s/.test(line) && !line.trim().startsWith("#")) break;
    body.push(line);
  }
  return body.join("\n");
}

/** Die Zeilen eines Schlüssels im `on:`-Block (ohne den Schlüssel selbst). */
function keyBlock(block: string, key: string): string | null {
  const lines = block.split("\n");
  const start = lines.findIndex((l) => new RegExp(`^\\s*${key}\\s*:`).test(l));
  if (start < 0) return null;
  const indent = lines[start].match(/^\s*/)![0].length;
  const out = [lines[start].replace(new RegExp(`^\\s*${key}\\s*:`), "")];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() && line.match(/^\s*/)![0].length <= indent) break;
    out.push(line);
  }
  return out.join("\n");
}

/** Liste aus `[a, b]` oder `- a`-Zeilen. */
function listValue(text: string): string[] {
  const inline = text.match(/\[([^\]]*)\]/);
  if (inline) {
    return inline[1].split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  }
  return text
    .split("\n")
    .map((l) => l.match(/^\s*-\s*(.+)$/)?.[1]?.trim().replace(/^["']|["']$/g, ""))
    .filter((s): s is string => Boolean(s));
}

function branchMatches(pattern: string, branch: string): boolean {
  const re = new RegExp(
    `^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*")}$`,
  );
  return re.test(branch);
}

/**
 * Welcher Workflow eines Repos bei einem Push auf `branch` deployt, und ob er
 * sich ohne Push starten lässt. Kein YAML-Parser: gelesen wird nur der
 * `on:`-Block, so weit es für diese Frage nötig ist. Gibt es mehrere, gewinnt
 * einer mit "deploy" im Namen. Null, wenn kein Workflow auf den Push reagiert.
 */
export function deployTriggerFrom(
  workflows: { file: string; content: string }[],
  branch: string,
): DeployTrigger | null {
  const hits: DeployTrigger[] = [];
  for (const wf of workflows) {
    const block = onBlock(wf.content);
    if (!block) continue;
    const isInline = !block.includes("\n") && !/^\s*$/.test(block) && !/:\s*$/.test(block);
    const dispatch = /(^|[\s[,])workflow_dispatch\b/.test(block);
    let onPush = false;
    let pathFilters = false;
    if (isInline) {
      onPush = /(^|[\s[,])push\b/.test(block);
    } else {
      const push = keyBlock(block, "push");
      if (push !== null) {
        const branches = keyBlock(push, "branches");
        const ignored = keyBlock(push, "branches-ignore");
        onPush = branches !== null
          ? listValue(branches).some((p) => branchMatches(p, branch))
          : ignored !== null
            ? !listValue(ignored).some((p) => branchMatches(p, branch))
            : true;
        pathFilters = keyBlock(push, "paths") !== null || keyBlock(push, "paths-ignore") !== null;
      }
    }
    if (onPush) hits.push({ file: wf.file, dispatch, pathFilters });
  }
  if (hits.length === 0) return null;
  return hits.find((h) => /deploy/i.test(h.file)) ?? hits[0];
}

/** Was der Verlauf sagt, wenn ein Repo seinen Deploy nicht ohne Push starten lässt. */
export function noDispatchText(repoName: string, trigger: DeployTrigger | null): string {
  if (!trigger) {
    return `${repoName}: kein Deploy-Workflow unter ${WORKFLOWS_DIR}/ reagiert auf den Push — die Seite ist gepusht, aber ob sie deployt wird, liegt außerhalb des Workers`;
  }
  const paths = trigger.pathFilters
    ? "; Achtung: der Push-Auslöser filtert nach Pfaden und kann den Deploy-Push überspringen"
    : "";
  return `${repoName}: ${WORKFLOWS_DIR}/${trigger.file} hat keinen workflow_dispatch — Deploy über einen Push ausgelöst; damit der Worker ihn ohne Push starten kann, dort \`workflow_dispatch:\` ergänzen${paths}`;
}

/** "github.com/owner/repo" → "owner/repo", oder null. */
export function ownerRepoOf(url: string): string | null {
  const m = url.replace(/\.git$/i, "").match(/github\.com[/:]([^/]+)\/([^/]+?)\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

/**
 * Den Deploy-Workflow eines Repos auf `ref` starten (workflow_dispatch). Wirft
 * nie: ein Scheitern ist eine Antwort mit Grund, damit der Aufrufer auf den
 * Push ausweichen kann.
 */
export async function dispatchWorkflow(
  repoUrl: string,
  file: string,
  ref: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; detail: string }> {
  const ownerRepo = ownerRepoOf(repoUrl);
  if (!ownerRepo) return { ok: false, detail: `kein GitHub-Repo: ${repoUrl}` };
  try {
    const res = await fetchImpl(
      `https://api.github.com/repos/${ownerRepo}/actions/workflows/${encodeURIComponent(file)}/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref }),
      },
    );
    if (res.ok) return { ok: true, detail: `${file} auf ${ref} gestartet` };
    return { ok: false, detail: `${file} nicht gestartet: HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, detail: `${file} nicht gestartet: ${String(err)}` };
  }
}
