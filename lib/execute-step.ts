import { createSystemLookTrail, type SystemLookTrail } from "./system-look-trail";
import type { Repo } from "./repos";
import type { TaskType } from "./task-types";
import { type RunLogEntry, RECURRING_MD } from "./run-log";
import {
  DRAFT_REQUIREMENTS_DIR,
  REQUIREMENTS_DIR,
  IDEA_DIR,
  IDEA_DIRECTION_FILE,
  doneDir,
  failedDir,
  inProgressDir,
  isQueueDriven,
  newMdFiles,
  oldestMd,
  ranTodayForRepo,
  reportedTodayForRepo,
  readyDir,
  runsOncePerDay,
  sourceFor,
} from "./task-source";
import {
  NO_CHANGES_DETAIL,
  commitAndPush,
  commitLocal,
  discardChanges,
  pushStages,
  headCommit,
  listReady,
  moveMd,
  prepareRepoOnConvention,
  describeDiscarded,
  NoWorkBranchError,
  type Rescued,
  type BranchTips,
  type WorkHome,
  strandedOnDefaultBranch,
  readRepoFile,
  repoPathExists,
  writeRepoFile,
  branchTips,
  bringWorkHome,
  workDelivered,
  gitRevParse,
  readAtCommit,
  resetSoft,
  changedFiles,
} from "./workspace";
import {
  PAGE_PENDING_FILE,
  dispatchWorkflow,
  guideOfRequirement,
  incompleteText,
  parsePending,
  withFinished,
} from "./page-deploy";
import { pageProofPendingText } from "./page-proof";
import {
  type PageCtx,
  deliverAndProve,
  finishLeftoverPage,
  openOfPage,
  readPending,
  requeuePage,
  writePending,
} from "./page-step";
import { runGuide } from "./guide-step";
import {
  NO_IDEA_MESSAGE,
  NO_SELF_ASSIGN_MESSAGE,
  docPrompt,
  feedbackPrompt,
  fileTaskPrompt,
  ideaPrompt,
  ideaReleasePrompt,
  recurringPrompt,
  devProofPrompt,
  runClaude,
  securityPrompt,
  selfAssignPrompt,
  testFixPrompt,
} from "./claude-runner";
import {
  GATE_RED_MESSAGE,
  NOT_RUNNABLE_MESSAGE,
  STACK_FILE,
  TOOL_MISSING_MESSAGE,
  gateLetsThrough,
  missingTools,
  runTestGate,
  testGateNote,
  type TestGateResult,
} from "./test-gate";
import { giveUpNote, nextRepair } from "./repair-loop";
import {
  type LastMentioned,
  type OpenIdea,
  ideaReminder,
  parseIdea,
  reminderText,
} from "./idea-reminder";
import {
  NO_CRITERIA_MESSAGE,
  REJECTED_IDEA_DIR,
  REQUIREMENT_FROM_IDEA_LABEL,
  hasCriteria,
  ideaVerdict,
  verdictText,
  withOrigin,
} from "./idea-release";
import { REPORT_DIR, reportContent, reportPath } from "./review-report";
import {
  type DevCommitState,
  type ProbeResult,
  type ProofPrerequisites,
  DEV_STATE_UNCONFIRMED_MESSAGE,
  DEV_UNREACHABLE_MESSAGE,
  OWN_STATE_NOT_DELIVERED_MESSAGE,
  WORKER_PROOF_DEFERRED_MESSAGE,
  awaitDevCommit,
  checkProofPrerequisites,
  devNeedsLogin,
  devProofText,
  needsDevProof,
  oldStateFailedText,
  proofSkippedText,
  parseDevProof,
  probeDev,
  proofCounts,
  runtimeBehaviour,
} from "./dev-proof";
import {
  RELEASE_INFO_DIR,
  existingReleaseInfos,
  extractReleaseInfo,
  releaseInfoContent,
  releaseInfoPath,
} from "./release-info";
import {
  DOC_SITE_FILE,
  DOC_UNCHANGED_MESSAGE,
  DONE_REQUIREMENTS_DIR,
  NO_DESIGN_MESSAGE,
  USER_DOCS_DIR,
  designDirFrom,
} from "./doc-site";
import {
  DEVOPS_FILE,
  captureDocScreenshots,
  devUrlFrom,
  screenshotNote,
  type ShotResult,
} from "./doc-screenshots";
import {
  SECURITY_OK_MESSAGE,
  SECURITY_POLICY_FILE,
  SECURITY_REPORT_DIR,
  hasSecurityFindings,
} from "./security-report";
import { setCurrentMd, setCurrentOutput, setCurrentModel } from "./worker-status";
import { getRunTimeoutMs } from "./worker-state";
import { isRateLimit, pauseUntilFrom } from "./rate-limit";
import {
  AUTH_EXPIRED_MESSAGE,
  AUTH_EXPIRED_PAUSE_MS,
  isAuthExpired,
} from "./auth-expired";
import {
  NETWORK_ABORT_MAX_ATTEMPTS,
  NETWORK_ABORT_MESSAGE,
  NETWORK_ABORT_PAUSE_MS,
  isNetworkAbort,
  networkAbortKey,
  withoutKey,
} from "./network-abort";
import {
  getNetworkAbortStore,
  type NetworkAbortCounts,
} from "./network-abort-store";
import {
  type IdeaMentions,
  getIdeaReminderStore,
  ideaMentionKey,
} from "./idea-reminder-store";

// Orchestrates one real execution step (req-006). Returns a decision the loop
// logs. "skip" means no log entry (nothing to do); "success"/"error" produce a
// log entry. Side effects (clone, claude, push, move) go through injectable
// deps so this is unit-testable without git or the CLI.
//
// req-008 adds observability: a file-driven step moves its .md through
// ready/ -> in-progress/ -> done|failed/, publishes the filename and the live
// Claude output to the worker status, and puts back .md files a crashed run
// left behind in in-progress/.
//
// req-010 makes the result of a recurring analysis task durable: such a step
// produces a report instead of code, so the full report is written to
// delivery/reviews/ in the target repo and pushed like any other change. The
// run log keeps only its short message.
//
// bug-002 makes failure durable too: a .md whose run failed is parked in
// failed/ with its own commit, so the next pass does not pick it up again.
//
// req-011 adds the Ideen task: once per repo and calendar day, Claude proposes
// exactly one new idea as a file in delivery/idea/. Whether that happened is
// decided by comparing the folder before and after the run, not by reading
// Claude's answer — so "keine neue Idee gefunden" is a fact, not a phrasing.
//
// req-057 lets that same entry remind of ideas left lying: whenever a new idea
// is proposed, the open ideas older than 30 days are named — the three oldest
// with their age, plus how many are due — and a named idea then rests for 30
// days. The reminder only reads the repo; what it named is remembered outside
// of it (idea-reminder-store.ts), so no idea is ever moved, changed or deleted.
//
// req-014 adds the Security task: once per repo and calendar day, Claude checks
// the repo against delivery/security.md. It changes no code — whatever the run
// touched is discarded — and it files a report in delivery/security/ only when
// it found something; a clean check leaves nothing behind but a log line.
//
// req-016 adds the Doku task: once per repo and calendar day, Claude updates
// the multi-page user documentation under site/user-docs/. It runs only when the
// repo's delivery/doc-site.md points at a design template that actually exists —
// without one the step does nothing at all and says so in the Verlauf.
//
// req-017 gives that documentation pictures: right before Claude starts, the
// worker photographs the app's running dev environment into the docs folder and
// hands the resulting list over in the prompt. A picture that could not be taken
// costs its illustration and nothing else — the docs are built either way, and
// the Verlauf names every page that stayed without one.
//
// req-015 carries the .md name out to the caller, so the run log can store it
// on the entry and the Verlauf can name the file a run worked off — the same
// information the Aktivität tab shows while the step is still running.
//
// req-019 puts a gate in front of done/: a file-driven .md is only filed as
// finished after the repo's full test suite has actually run and come back
// green. A red suite gets repair attempts in the same run (req-053: as long as
// fewer checks fail each time, at most five); what stays red is
// not finished, so its .md is parked under failed/ like any other failure.
//
// bug-019 gives an expired Claude login the same treatment req-029 gives a rate
// limit: not a failure of the .md, so it is never parked to failed/, and the
// loop pauses instead of retrying minutes apart — a login does not come back on
// its own, so the pause is long and the Verlauf names what to do (`claude
// login`) instead of the raw OAuth error text.
//
// req-043 adds the Feedback task: a ready/in-progress/done/failed queue like
// Bug and Requirement, but the .md is freeform text that names no task — Claude
// reads it and decides on its own whether it becomes a Requirement, a Bug, a
// change to the vision, a note, or nothing. It never changes application code,
// so it skips the test gate entirely (that gate only ever runs for "file"), and
// its own .md is left untouched and simply moved to done/ once Claude answers.
//
// req-020 takes two decisions away from this file. WHICH branch a step commits
// on is no longer `dev` by definition — prepareRepoOnConvention reads it from
// the target repo's own devops.md and hands it back, and every commit of this
// step goes there. And a push that did not happen is no longer a successful
// step with a remark: preparing a repo and pushing it are the two moments where
// the worker touches the outside world, so both failures become an 'error' in
// the Verlauf, naming the repo and the reason. A step that quietly reported
// success while nothing left the container is exactly the silence this
// requirement is about.

/**
 * req-055 AC7: was Claude während des Schritts per `systemblick` nachgesehen
 * hat, je Aufruf eine Zeile ("Systemblick: <kommando> → <antwort>"). Landet
 * im Verlauf unter der Meldung, wie die Messwerte nach einem Fehler (req-037).
 */
type Seen = { diagnostics?: string[] };

export type StepDecision =
  | { kind: "skip" }
  /** `md`: the .md worked off, RECURRING_MD when the type has none (req-015). */
  | ({ kind: "success"; message: string; md?: string | null } & Seen)
  | ({ kind: "error"; message: string; md?: string | null } & Seen)
  /**
   * The Claude run failed on a rate/usage limit (req-029). NOT a failure: the
   * .md stays in ready/ (never parked to failed/), and the loop pauses until
   * `pauseUntil` (epoch ms) before trying the queue again.
   */
  | ({ kind: "rate-limited"; message: string; pauseUntil: number; md?: string | null } & Seen)
  /**
   * The Claude run failed because the worker's login expired (bug-019). NOT a
   * failure either: same handling as "rate-limited", but the pause is long
   * (AUTH_EXPIRED_PAUSE_MS) since only a human running `claude login` resolves
   * it, and `message` is already the actionable Verlauf text.
   */
  | ({ kind: "auth-expired"; message: string; pauseUntil: number; md?: string | null } & Seen)
  /**
   * The Claude run died on a dropped or never-established connection (req-038).
   * NOT a failure either: same mechanics as "rate-limited", but the pause is
   * short (NETWORK_ABORT_PAUSE_MS) — a network outage ends on its own, unlike a
   * rate limit or an expired login. Only the first NETWORK_ABORT_MAX_ATTEMPTS
   * in a row for the SAME package get this treatment; the next one after that
   * is a normal "error" (parked to failed/), so a package that dies for some
   * other reason cannot hide behind "just the network" forever.
   */
  | ({ kind: "network-abort"; message: string; pauseUntil: number; md?: string | null } & Seen);

/** What the Verlauf leads with when a repo could not be made ready (req-020). */
export const PREPARE_FAILED_MESSAGE = "Repo vorbereiten fehlgeschlagen";

/**
 * What the Verlauf leads with when a repo has no branch the worker may work on
 * (bug-050). Said once a day per repo — not once per task type and pass.
 */
export const NO_WORK_BRANCH_MESSAGE = "Kein Arbeits-Branch";

/** Did the Verlauf already say today, for any task type, that this repo lacks a work branch? */
function noWorkBranchReportedToday(
  entries: RunLogEntry[],
  repoName: string,
  now: Date,
): boolean {
  return entries.some((e) => {
    if (e.repo !== repoName || !e.message.startsWith(NO_WORK_BRANCH_MESSAGE)) return false;
    const t = new Date(e.startedAt);
    return (
      t.getFullYear() === now.getFullYear() &&
      t.getMonth() === now.getMonth() &&
      t.getDate() === now.getDate()
    );
  });
}

/** What the Verlauf leads with when a quiet step found unpushed commits it could not deliver (bug-050). */
export const UNPUSHED_KEPT_MESSAGE = "Ungepushte Commits";

/**
 * What the Verlauf leads with when the run's work lies on a branch of its own
 * and does not fit onto the working branch (bug-051).
 */
export const WORK_STRANDED_MESSAGE = "Arbeit liegt neben dem Arbeits-Branch";

/** What the Verlauf leads with when the work never left the container (req-020). */
export const PUSH_FAILED_MESSAGE = "Push fehlgeschlagen";

/**
 * Phase labels so a failed run says in which step it broke (req-026): the
 * Verlauf leads with one of these, then the concrete cause. "Repo vorbereiten"
 * and "Push" already have their own messages above; these cover the rest.
 */
export const PHASE_CLAUDE = "Claude-Lauf";
export const PHASE_FILE_MOVE = "Datei verschieben";

/**
 * bug-052: Zu einem Paket gibt es schon eine Release-Info — ein früherer Lauf
 * hat es bereits als fertig gemeldet. Steht im Verlauf, die alte Datei bleibt.
 */
export const RELEASE_INFO_EXISTS_MESSAGE = "Warnung: Release-Info gab es schon";

/**
 * What the Verlauf leads with when a package waits in ready/ on the repo's
 * default branch only, where the worker never looks (bug-044).
 */
export const STRANDED_MESSAGE = "Paket nur auf dem Standard-Branch";

export type ExecuteDeps = {
  /** Clone/fetch and check out the branch the target repo itself names (req-020). */
  prepareRepo: typeof prepareRepoOnConvention;
  listReady: typeof listReady;
  /**
   * Packages in ready/ on the default branch the working branch knows nowhere
   * (bug-044). Null when there are none or the look did not work.
   */
  findStranded: (
    dir: string,
    branch: string,
    base: string,
  ) => Promise<{ branch: string; mds: string[] } | null>;
  runClaude: typeof runClaude;
  /**
   * Das Zeitlimit eines Laufs aus den Einstellungen (req-063), in ms. Einmal
   * gelesen, wenn der Schritt Claude startet — wer das Limit danach ändert,
   * trifft erst den nächsten Lauf.
   */
  getRunTimeoutMs: () => Promise<number>;
  commitAndPush: typeof commitAndPush;
  /** Commit ohne Push — für einen Lauf, der mehrere Stände einzeln festhält. */
  commitLocal: typeof commitLocal;
  moveMd: typeof moveMd;
  /** Drop what a failed run left in the working copy (bug-002). */
  discardChanges: typeof discardChanges;
  /**
   * Fertige Etappen eines abgebrochenen Laufs sichern (req-036). Ohne das
   * laegen sie nur im Arbeitsverzeichnis des Containers.
   */
  pushStages: typeof pushStages;
  /** Which commit a filed report describes (req-010). */
  headCommit: typeof headCommit;
  /** Die lokalen Branch-Stände vor dem Claude-Lauf (bug-051). */
  branchTips: (dir: string) => ReturnType<typeof branchTips>;
  /** Arbeit, die neben dem Arbeits-Branch gelandet ist, dorthin holen (bug-051). */
  bringWorkHome: (
    dir: string,
    branch: string,
    before: BranchTips | null,
    token: string,
  ) => Promise<WorkHome>;
  /** Liegt der fertige Stand auf dem Server-Branch, den dev ausliefert (bug-051)? */
  workDelivered: (dir: string, branch: string) => ReturnType<typeof workDelivered>;
  /** Write the report file into the repo working copy (req-010). */
  writeRepoFile: typeof writeRepoFile;
  /** Commit- oder Inhaltskennung im Repo (req-077: gebauter Stand einer Handbuchseite). */
  gitRevParse: typeof gitRevParse;
  /** Eine Datei, wie sie in einem Commit stand (req-077: alte Fassung einer Seite). */
  readAtCommit: typeof readAtCommit;
  /** HEAD zurücksetzen, Dateien behalten (req-077: Commits eines Laufs zurücknehmen). */
  resetSoft: typeof resetSoft;
  /** Read the repo's doc-site spec (req-016). */
  readRepoFile: typeof readRepoFile;
  /** Is the design template the spec names actually there (req-016)? */
  repoPathExists: typeof repoPathExists;
  /** Photograph the app's dev environment into the docs folder (req-017). */
  captureScreenshots: (dir: string, baseUrl: string | null) => Promise<ShotResult>;
  /**
   * Run the target repo's full test suite before anything is called done
   * (req-019). With `related` (req-074) only the tests those changed files
   * touch — the gate falls back to the full suite when they cannot be told.
   */
  runTestGate: (
    dir: string,
    stack: string | null,
    related?: string[] | null,
  ) => Promise<TestGateResult>;
  /** Was sich seit `base` im Repo geändert hat (req-074: betroffene Tests). */
  changedFiles: (dir: string, base: string | null) => Promise<string[]>;
  /**
   * Den Deploy-Workflow eines Repos ohne Push starten (req-074,
   * workflow_dispatch). Wirft nie; ein Scheitern kommt als `ok: false`.
   */
  dispatchDeploy: (
    repoUrl: string,
    workflowFile: string,
    ref: string,
    token: string,
  ) => Promise<{ ok: boolean; detail: string }>;
  /**
   * The tools the repo's gate commands need and the worker lacks (req-052).
   * Asked before a package is even claimed, so a repo that cannot be checked
   * is not worked on at all.
   */
  findMissingTools: (dir: string, stack: string | null) => Promise<string[]>;
  /**
   * Answers the dev environment at all (req-059)? Asked after the push that
   * triggers the dev deploy, before the proof run — and never against prod.
   */
  probeDev: (url: string | null) => Promise<ProbeResult>;
  /**
   * Liefert dev schon den eben gepushten Stand aus (bug-045)? Fragt die
   * Commit-Kennung der App ab und wartet auf den Deploy.
   */
  awaitDevCommit: (url: string, commit: string | null) => Promise<DevCommitState>;
  /** Verlangt die App in dev eine Anmeldung (req-080)? Gefragt vor dem Nachweis. */
  devNeedsLogin: (url: string) => Promise<boolean>;
  /**
   * Der Schlüssel, mit dem sich der Nachweis-Lauf in dev anmeldet (bug-045),
   * oder null. Nur, um zu sagen OB es ihn gibt, und um ihn aus dem Verlauf zu
   * tilgen — der Lauf selbst liest ihn aus seiner Umgebung.
   */
  devProofKey: () => string | null;
  /** Publish the .md this step works on (req-008). */
  setCurrentMd: typeof setCurrentMd;
  /** Publish the live Claude output tail of this step (req-008). */
  setCurrentOutput: typeof setCurrentOutput;
  /** Publish the model this step's Claude call actually reports using (req-027). */
  setCurrentModel: typeof setCurrentModel;
  /** Read the persisted consecutive network-abort counter (req-038). */
  getNetworkAbortCounts: () => Promise<NetworkAbortCounts>;
  /** Persist the network-abort counter (req-038) — must survive a restart. */
  setNetworkAbortCounts: (counts: NetworkAbortCounts) => Promise<void>;
  /** When each idea was last named in a reminder (req-057) — outside the repo. */
  getIdeaMentions: () => Promise<IdeaMentions>;
  /** Remember which ideas this reminder named (req-057). */
  setIdeaMentions: (mentions: IdeaMentions) => Promise<void>;
  now: () => Date;
  token: string | undefined;
};

/**
 * Fertige Etappen sichern, bevor der Rest verworfen wird (req-036).
 *
 * Reihenfolge und Fehlerbehandlung sind hier das Entscheidende:
 *
 *  - Erst pushen, dann verwerfen. `discardChanges` setzt zwar nur auf HEAD
 *    zurück und lässt Commits stehen — aber gepusht werden müssen sie
 *    trotzdem, sonst liegen sie nur im Container.
 *  - Nie werfen. Diese Funktion läuft ausschliesslich auf einem Weg, der
 *    ohnehin schon schiefgegangen ist; ein Fehler beim Retten darf daraus
 *    keinen zweiten machen. Konnte nicht gepusht werden, bleibt die Arbeit
 *    lokal und geht beim nächsten erfolgreichen Lauf mit.
 *
 * Gibt einen Zusatz für die Verlaufsmeldung zurück, oder "" wenn es nichts zu
 * sichern gab.
 */
async function keepStages(
  d: ExecuteDeps,
  dir: string,
  branch: string,
  token: string,
  hasWorkItem: boolean,
): Promise<string> {
  // Ein wiederkehrender Typ (Code-Review, Security) hat kein Arbeitspaket und
  // damit keine Etappen. Ihn anzufassen waere nicht nur nutzlos, sondern
  // aenderte sein Verhalten: Ein gescheiterter Review-Lauf raeumt heute
  // bewusst NICHTS auf, weil es nichts aufzuraeumen gibt.
  if (!hasWorkItem) return "";
  const res = await d
    .pushStages(dir, branch, token)
    .catch(() => ({ pushed: 0, detail: "" }));
  await d.discardChanges(dir).catch(() => {});
  return res.detail ? ` — ${res.detail}` : "";
}

/**
 * The Verlauf addition reminding of open ideas older than 30 days (req-057),
 * or "" when there is none. Reads the ideas' own frontmatter for their age —
 * never the file date — and touches nothing in the repo. Which ideas it names
 * is remembered outside the repo, so each of them rests for 30 days.
 */
async function remindOfOldIdeas(
  d: ExecuteDeps,
  dir: string,
  repoName: string,
  ideaDir: string,
  files: string[],
): Promise<string> {
  const ideas: OpenIdea[] = [];
  for (const file of files.filter((f) => f.toLowerCase().endsWith(".md"))) {
    const content = await d.readRepoFile(dir, `${ideaDir}/${file}`).catch(() => null);
    if (content) ideas.push(parseIdea(file, content));
  }
  const now = d.now();
  const mentions = await d.getIdeaMentions().catch((): IdeaMentions => ({}));
  const lastMentioned: LastMentioned = {};
  for (const idea of ideas) {
    const at = mentions[ideaMentionKey(repoName, idea.file)];
    if (at) lastMentioned[idea.file] = at;
  }
  const reminder = ideaReminder(ideas, now, lastMentioned);
  if (!reminder) return "";
  const next: IdeaMentions = { ...mentions };
  for (const idea of reminder.named) {
    next[ideaMentionKey(repoName, idea.file)] = now.toISOString();
  }
  // Failing to remember costs a repeat tomorrow, not today's reminder.
  await d.setIdeaMentions(next).catch(() => {});
  return ` — ${reminderText(reminder)}`;
}

const defaultDeps = (): ExecuteDeps => ({
  prepareRepo: prepareRepoOnConvention,
  listReady,
  findStranded: (dir, branch, base) => strandedOnDefaultBranch(dir, branch, base),
  runClaude,
  getRunTimeoutMs,
  commitAndPush,
  commitLocal,
  moveMd,
  discardChanges,
  pushStages,
  headCommit,
  branchTips: (dir) => branchTips(dir),
  bringWorkHome: (dir, branch, before, token) => bringWorkHome(dir, branch, before, token),
  workDelivered: (dir, branch) => workDelivered(dir, branch),
  writeRepoFile,
  gitRevParse,
  readAtCommit,
  resetSoft,
  readRepoFile,
  repoPathExists,
  captureScreenshots: (dir, baseUrl) => captureDocScreenshots(dir, baseUrl),
  runTestGate: (dir, stack, related) => runTestGate(dir, stack, {}, related),
  changedFiles: (dir, base) => changedFiles(dir, base),
  dispatchDeploy: (repoUrl, file, ref, token) => dispatchWorkflow(repoUrl, file, ref, token),
  findMissingTools: (dir, stack) => missingTools(dir, stack),
  probeDev: (url) => probeDev(url),
  awaitDevCommit: (url, commit) => awaitDevCommit(url, commit),
  devNeedsLogin: (url) => devNeedsLogin(url),
  devProofKey: () => process.env.DEV_PROOF_KEY?.trim() || null,
  setCurrentMd,
  setCurrentOutput,
  setCurrentModel,
  getNetworkAbortCounts: () => getNetworkAbortStore().get(),
  setNetworkAbortCounts: (counts) => getNetworkAbortStore().set(counts),
  getIdeaMentions: () => getIdeaReminderStore().get(),
  setIdeaMentions: (mentions) => getIdeaReminderStore().set(mentions),
  now: () => new Date(),
  token: process.env.GITHUB_TOKEN,
});

export async function executeStep(
  repo: Repo,
  taskType: TaskType,
  recentLog: RunLogEntry[],
  deps: Partial<ExecuteDeps> = {},
): Promise<StepDecision> {
  // req-055 AC7: was Claude in diesem Schritt per `systemblick` nachgesehen
  // hat, hängt am Ergebnis — egal, wie der Schritt ausgeht. Gerade ein
  // gescheiterter Lauf ist der, bei dem man wissen will, was er gesehen hat.
  const trail = createSystemLookTrail();
  // bug-047: was ein abgebrochener früherer Lauf in der Arbeitskopie liegen
  // ließ, wird vor diesem Lauf verworfen — und der Verlauf nennt es, egal, wie
  // dieser Lauf ausgeht.
  const leftovers: string[] = [];
  // bug-050: was ein früherer Lauf committet, aber nie auf den Server gebracht
  // hat, wird vor diesem Lauf nachgeschoben oder gesichert — auch das nennt der
  // Verlauf.
  const rescued: Rescued[] = [];
  const ran = await runStep(repo, taskType, recentLog, deps, trail, leftovers, rescued);
  const note = [describeDiscarded(leftovers), ...rescued.map((r) => r.message)]
    .filter(Boolean)
    .join(" — ");
  // Ein Schritt, der sonst nichts zu tun hatte, bleibt still — es sei denn,
  // Gerettetes liegt noch nicht auf dem Arbeits-Branch des Servers: das muss
  // der Betreiber sehen. Als Fehler, nicht als Erfolg, damit ein Tages-Task
  // dadurch nicht als "heute gelaufen" gilt.
  const stranded = rescued.filter((r) => !r.onServer);
  const decision: StepDecision =
    ran.kind === "skip"
      ? stranded.length > 0
        ? {
            kind: "error",
            message: `${UNPUSHED_KEPT_MESSAGE} (${repo.name}): ${stranded.map((r) => r.message).join(" — ")}`,
            md: RECURRING_MD,
          }
        : ran
      : note
        ? { ...ran, message: `${ran.message} — ${note}` }
        : ran;
  const seen = trail.lines();
  if (decision.kind === "skip" || seen.length === 0) return decision;
  return { ...decision, diagnostics: seen };
}

async function runStep(
  repo: Repo,
  taskType: TaskType,
  recentLog: RunLogEntry[],
  deps: Partial<ExecuteDeps>,
  trail: SystemLookTrail,
  leftovers: string[] = [],
  rescued: Rescued[] = [],
): Promise<StepDecision> {
  const d: ExecuteDeps = { ...defaultDeps(), ...deps };
  const src = sourceFor(taskType.id);

  // The work item, claimed further below. Declared up here so every decision
  // can report it (req-015) — including the ones taken before a claim happens.
  let mdName: string | null = null;
  let mdRel: string | null = null;
  /**
   * What this run should be filed under in the Verlauf (req-015): the claimed
   * .md for a queue-driven type (file, feedback), the recurring marker for
   * every other type, and null while a queue-driven step has not claimed
   * anything yet — an aborted step names no file, because it worked on none.
   */
  const runMd = (): string | null =>
    isQueueDriven(src.kind) ? mdName : RECURRING_MD;

  if (!d.token) {
    return {
      kind: "error",
      message: "Kein GitHub-Token für Push konfiguriert",
      md: runMd(),
    };
  }
  // Bound once, so every git helper below gets the credential it needs without
  // reaching for the environment again (bug-003).
  const token = d.token;

  // Types without a work-item queue (recurring, idea): skip if they already ran
  // today for this repo.
  if (runsOncePerDay(src)) {
    if (ranTodayForRepo(recentLog, repo.name, taskType.label, d.now())) {
      return { kind: "skip" };
    }
  }

  // Where the work happens, and on which branch it lands — the target repo's
  // devops.md decides that, not this worker (req-020). A repo that cannot be
  // prepared produces an 'error' naming the repo and the reason, so the pass
  // that finds nothing to do afterwards is never silent about why.
  let dir: string;
  let branch: string;
  try {
    const prepared = await d.prepareRepo(repo.url, token);
    dir = prepared.dir;
    branch = prepared.branch;
    leftovers.push(...(prepared.discarded ?? []));
    rescued.push(...(prepared.rescued ?? []));
  } catch (err) {
    if (err instanceof NoWorkBranchError) {
      // Nicht anfangen, statt auf dem Default-Branch zu arbeiten (bug-050) —
      // und das einmal am Tag sagen, nicht bei jedem Durchgang je Task-Typ.
      if (noWorkBranchReportedToday(recentLog, repo.name, d.now())) {
        return { kind: "skip" };
      }
      return {
        kind: "error",
        message: `${NO_WORK_BRANCH_MESSAGE} (${repo.name}): ${err.message}`,
        md: runMd(),
      };
    }
    return {
      kind: "error",
      message: `${PREPARE_FAILED_MESSAGE} (${repo.name}): ${String(err)}`,
      md: runMd(),
    };
  }

  /** Commit and push onto the branch this repo works on (req-020). */
  const push = (message: string) =>
    d.commitAndPush(dir, message, token, { branch });

  /**
   * The 'error' a push that did not happen becomes (req-020). "Nothing to
   * commit" is not one of those — that is a run that had nothing to say.
   */
  const pushError = (
    result: { pushed: boolean; detail: string },
    note = "",
  ): StepDecision => ({
    kind: "error",
    message: `${PUSH_FAILED_MESSAGE} (${repo.name}): ${result.detail}${note}`,
    md: runMd(),
  });

  // The Doku task stands or falls with the repo's design template (req-016):
  // without one it does NOTHING — no Claude run, no file, no commit — and the
  // Verlauf says why. Checked before anything else happens, so a repo that has
  // not been set up yet costs a clone and not an hour of Claude.
  let designDir: string | null = null;
  /** What this run photographed; stays empty for every type but Doku (req-017). */
  let shots: ShotResult = { shot: [], missing: [] };
  if (src.kind === "doc") {
    designDir = await docDesignDir(d, dir);
    if (!designDir) {
      return { kind: "success", message: NO_DESIGN_MESSAGE, md: runMd() };
    }
    // Pictures first, prompt second: Claude can only place images that are
    // already lying in the working copy (req-017). Where the app runs comes out
    // of the repo's own devops.md — screenshots are taken against dev, never
    // against prod and never against a locally started app.
    const devops = await d.readRepoFile(dir, DEVOPS_FILE).catch(() => null);
    shots = await d
      .captureScreenshots(dir, devUrlFrom(devops))
      .catch((err): ShotResult => ({
        shot: [],
        missing: [{ page: "/", reason: `Screenshot-Lauf abgebrochen: ${String(err)}` }],
      }));
  }

  // Pick the work item and claim it by moving it into in-progress/ (req-008).
  // Feedback shares this claim with "file" (req-043): same queue, different
  // prompt and no test gate, both wired in below.
  /** req-074: was die Seiten-Helfer über dieses Repo wissen müssen. */
  const pageCtx: PageCtx = { d, dir, branch, token, repoName: repo.name, repoUrl: repo.url };

  if (isQueueDriven(src.kind) && src.base) {
    await requeueStale(d, dir, src.base);

    // req-074: Eine Seite, deren Requirements alle fertig sind, die aber nie
    // ausgeliefert wurde (Abbruch zwischen Push und Deploy, oder das letzte
    // offene Requirement liegt inzwischen in failed/), wird jetzt ausgeliefert
    // — bevor neue Arbeit beginnt.
    if (src.kind === "file" && src.base === REQUIREMENTS_DIR) {
      const leftover = await finishLeftoverPage(
        pageCtx,
        async () => testGate(d, dir, await d.readRepoFile(dir, STACK_FILE).catch(() => null)),
        // req-075: der Nachweis der Seite in dev, falls eines ihn braucht.
        async (text) =>
          d.runClaude(dir, text, { model: repo.model, timeoutMs: await d.getRunTimeoutMs() }),
      );
      if (leftover) return leftover;
    }

    const files = await d.listReady(dir, readyDir(src.base));
    const md = oldestMd(files);
    if (!md) {
      // bug-044: an empty ready/ here is not the whole story when the operator
      // put a package into ready/ on the default branch (main) and this branch
      // (dev) never got it — the worker would stay silent about it forever.
      // Said once a day per repo × type, so it does not fill the Verlauf
      // every five minutes. Packages dev already worked off and that only
      // wait on main for the promotion are not reported.
      if (src.kind === "file") {
        const stranded = await d
          .findStranded(dir, branch, src.base)
          .catch(() => null);
        if (
          stranded &&
          stranded.mds.length > 0 &&
          !reportedTodayForRepo(recentLog, repo.name, taskType.label, STRANDED_MESSAGE, d.now())
        ) {
          return {
            kind: "error",
            message:
              `${STRANDED_MESSAGE} (${repo.name}): ${stranded.mds.join(", ")} ` +
              `${stranded.mds.length > 1 ? "liegen" : "liegt"} in ready/ nur auf ${stranded.branch}, nicht auf ${branch} — ` +
              `der Worker arbeitet auf ${branch} und holt es erst, wenn es dort liegt.`,
            md: stranded.mds[0],
          };
        }
      }
      return { kind: "skip" }; // file-driven + empty => silent skip
    }

    // Can this repo be checked at all (req-052)? Asked before the claim, so a
    // missing tool leaves NOTHING behind: no Claude run, no commit, the .md
    // stays in ready/. Once the tool is there, the next pass simply picks the
    // package up — nobody has to reset anything. Not a success either: the
    // Verlauf shows an error naming the tool, and the loop moves on to the
    // next repo like after any other error.
    if (src.kind === "file") {
      const stack = await d.readRepoFile(dir, STACK_FILE).catch(() => null);
      const missing = await d.findMissingTools(dir, stack).catch(
        (err: unknown) => [`Werkzeug-Prüfung abgebrochen: ${String(err)}`],
      );
      if (missing.length > 0) {
        return {
          kind: "error",
          message: `${TOOL_MISSING_MESSAGE} (${repo.name}): ${missing.join(", ")} — ${md} nicht bearbeitet, bleibt in ready/`,
          md,
        };
      }
    }

    mdName = md;
    mdRel = `${inProgressDir(src.base)}/${md}`;
    try {
      await d.moveMd(dir, `${readyDir(src.base)}/${md}`, mdRel);
    } catch (err) {
      return {
        kind: "error",
        message: `${PHASE_FILE_MOVE}: ${md} konnte nicht nach in-progress verschoben werden: ${String(err)}`,
        md: runMd(),
      };
    }
    await d.setCurrentMd(md);
  }

  // req-074: Gehört das Requirement zu einer Handbuchseite (`guide:` aus
  // req-077)? Dann wird es gemeinsam mit der Seite ausgeliefert. Bugs und
  // Requirements ohne Seite bleiben, wie sie sind: jedes deployt sofort.
  const pageChapter =
    src.kind === "file" && src.base === REQUIREMENTS_DIR && mdRel
      ? guideOfRequirement(await d.readRepoFile(dir, mdRel).catch(() => null))
      : null;

  // Which ideas the repo already had, so the step can tell a proposal from an
  // empty-handed run afterwards (req-011).
  const ideasBefore =
    src.kind === "idea" && src.base ? await d.listReady(dir, src.base) : [];

  // Which requirements already waited in ready/ before this run, so the step
  // can tell a genuine self-assignment from an empty-handed one (req-047) —
  // the same trick the idea task uses: the folder decides, not the answer.
  const selfAssignBefore =
    src.kind === "self-assign" && src.base ? await d.listReady(dir, src.base) : [];

  // Which drafts already waited before this run, so the step can tell a
  // Requirement written from the approved idea from an empty-handed run
  // (req-058) — the folder decides, as for the Ideen and Selbstauftrag tasks.
  const draftsBefore =
    src.kind === "idea-release"
      ? await d.listReady(dir, DRAFT_REQUIREMENTS_DIR)
      : [];

  let prompt: string;
  if (src.kind === "file" && mdRel) {
    prompt = fileTaskPrompt(mdRel);
  } else if (src.kind === "feedback" && mdRel) {
    prompt = feedbackPrompt({
      feedbackPath: mdRel,
      bugsReadyDir: readyDir("delivery/bugs"),
      requirementsReadyDir: readyDir("delivery/requirements"),
      visionFile: "delivery/vision.md",
    });
  } else if (src.kind === "idea" && src.base) {
    prompt = ideaPrompt({
      ideaDir: src.base,
      doneDir: doneDir(src.base),
      directionFile: IDEA_DIRECTION_FILE,
    });
  } else if (src.kind === "idea-release" && src.base && mdRel && mdName) {
    prompt = ideaReleasePrompt({
      ideaPath: mdRel,
      ideaOrigin: `${doneDir(src.base)}/${mdName}`,
      draftDir: DRAFT_REQUIREMENTS_DIR,
      doneRequirementsDir: DONE_REQUIREMENTS_DIR,
      visionFile: "delivery/vision.md",
    });
  } else if (src.kind === "self-assign" && src.base) {
    prompt = selfAssignPrompt({
      readyDir: src.base,
      doneRequirementsDir: DONE_REQUIREMENTS_DIR,
      ideaDir: IDEA_DIR,
      feedbackDoneDir: doneDir("delivery/feedback"),
      visionFile: "delivery/vision.md",
    });
  } else if (src.kind === "security") {
    prompt = securityPrompt({ policyFile: SECURITY_POLICY_FILE });
  } else if (src.kind === "doc" && designDir) {
    prompt = docPrompt({
      designDir,
      docSiteFile: DOC_SITE_FILE,
      docsDir: USER_DOCS_DIR,
      doneRequirementsDir: DONE_REQUIREMENTS_DIR,
      screenshots: shots.shot,
    });
  } else {
    prompt = recurringPrompt(taskType.label);
  }

  // Live output: the tail arrives while Claude runs, so the status writes are
  // queued instead of awaited (a slow write must not stall the process). The
  // queue is drained before each run returns, so nothing is still in flight when
  // the loop clears the running status. Wrapped in one helper because a step can
  // start Claude twice: once for the work, once to repair a red suite (req-019).
  let outputWrites: Promise<void> = Promise.resolve();
  // req-063: die Grenze gilt ab hier für den ganzen Schritt, auch für eine
  // Reparatur — eine Änderung in den Einstellungen erreicht erst den nächsten.
  const timeoutMs = await d.getRunTimeoutMs();
  const claude = async (text: string, limitMs = timeoutMs) => {
    const res = await d.runClaude(dir, text, {
      // The repo's own choice of model (req-028) — falls back to the project
      // default inside runClaude when a repo has none set.
      model: repo.model,
      timeoutMs: Math.min(timeoutMs, limitMs),
      onOutput: (tail) => {
        outputWrites = outputWrites
          .then(() => d.setCurrentOutput(tail))
          .catch(() => {});
      },
      // The model this call actually reports using (req-027) — published so the
      // Aktivität card can show it while the step runs.
      onModel: (model) => {
        outputWrites = outputWrites
          .then(() => d.setCurrentModel(model))
          .catch(() => {});
      },
      // req-055 AC7: jedes Nachsehen per `systemblick` für den Verlauf.
      onEvent: trail.onEvent,
    });
    await outputWrites;
    return res;
  };

  // req-077: Der Handbuch-Task sucht sich seine Seite selbst und prüft, was
  // Claude daraus schreibt — sein eigener Ablauf, in guide-step.ts.
  if (src.kind === "guide") {
    return runGuide({
      d,
      dir,
      branch,
      token,
      repoName: repo.name,
      taskLabel: taskType.label,
      recentLog,
      claude: (text) => claude(text),
    });
  }

  // bug-051: Was der Lauf committet, zählt nur auf dem Arbeits-Branch — der
  // allein wird gepusht und in dev ausgeliefert. Die Branch-Stände von vorher
  // zeigen danach, ob er (etwa in einem Worktree) daneben gearbeitet hat.
  const workItem = src.kind === "file" && Boolean(src.base && mdName);
  const tipsBefore = workItem ? await d.branchTips(dir).catch(() => null) : null;
  // req-074: der Stand vor dem Lauf — was sich seitdem geändert hat, bestimmt
  // die betroffenen Tests.
  const headBefore = pageChapter ? await d.gitRevParse(dir, "HEAD").catch(() => null) : null;

  const outcome = await claude(prompt);

  let home: WorkHome = { notes: [], stranded: [] };
  if (workItem) {
    home = await d
      .bringWorkHome(dir, branch, tipsBefore, token)
      .catch((err: unknown): WorkHome => ({
        notes: [`Arbeit des Laufs nicht prüfbar: ${String(err)}`],
        stranded: [],
      }));
  }
  const homeNote = home.notes.length ? ` — ${home.notes.join("; ")}` : "";

  if (!outcome.ok) {
    // An expired login is NOT a failure either (bug-019): every run after the
    // first hits the exact same wall, so retrying achieves nothing until a
    // human re-authenticates. Same mechanics as the rate-limit case below —
    // discard, keep the .md in ready/, pause the loop — but with a long pause
    // and an actionable message instead of the raw OAuth error text. Checked
    // before the rate-limit patterns since the two failure texts do not overlap.
    if (isAuthExpired(outcome.summary)) {
      const kept = await keepStages(d, dir, branch, token, Boolean(src.base && mdName));
      return {
        kind: "auth-expired",
        message: `${AUTH_EXPIRED_MESSAGE}${kept}`,
        pauseUntil: d.now().getTime() + AUTH_EXPIRED_PAUSE_MS,
        md: runMd(),
      };
    }
    // A rate/usage limit is NOT a failure (req-029): the requirement is fine,
    // the account is just throttled. Do NOT park to failed/ — discard the
    // half-done work so the next attempt starts clean (bug-002), leave the .md
    // in ready/ (the in-progress claim was never committed, so discarding
    // restores it), and tell the loop to pause until the limit resets.
    if (isRateLimit(outcome.summary)) {
      const kept = await keepStages(d, dir, branch, token, Boolean(src.base && mdName));
      return {
        kind: "rate-limited",
        message: `Rate-Limit: ${outcome.summary}${kept}`,
        pauseUntil: pauseUntilFrom(outcome.summary, d.now().getTime()),
        md: runMd(),
      };
    }
    // A dropped or never-established connection is NOT a failure of the
    // package either (req-038): same mechanics as above, but the pause is
    // short (network outages end on their own, unlike a rate limit or an
    // expired login). Counted per package so a package that keeps dying for
    // some OTHER reason cannot hide behind "just the network" forever: the
    // NETWORK_ABORT_MAX_ATTEMPTS+1th abort in a row gives up on it like any
    // other failure. The counter is persisted (must survive a restart) and
    // keyed by repo+md, since only a file-driven step has a package at all.
    if (isNetworkAbort(outcome.summary)) {
      if (src.base && mdName) {
        const counts = await d.getNetworkAbortCounts();
        const key = networkAbortKey(repo.name, mdName);
        const attempts = (counts[key] ?? 0) + 1;
        if (attempts > NETWORK_ABORT_MAX_ATTEMPTS) {
          const parked = await parkFailed(
            d,
            dir,
            repo.name,
            src.base,
            mdName,
            token,
            branch,
          );
          return {
            kind: "error",
            message: `${NETWORK_ABORT_MESSAGE}: ${attempts}. Versuch in Folge gescheitert${parked}`,
            md: runMd(),
          };
        }
        await d.setNetworkAbortCounts({ ...counts, [key]: attempts }).catch(() => {});
        const kept = await keepStages(d, dir, branch, token, Boolean(src.base && mdName));
        return {
          kind: "network-abort",
          message: `${NETWORK_ABORT_MESSAGE} (Versuch ${attempts}/${NETWORK_ABORT_MAX_ATTEMPTS}): ${outcome.summary}${kept}`,
          pauseUntil: d.now().getTime() + NETWORK_ABORT_PAUSE_MS,
          md: runMd(),
        };
      }
      const keptNa = await keepStages(d, dir, branch, token, Boolean(src.base && mdName));
      return {
        kind: "network-abort",
        message: `${NETWORK_ABORT_MESSAGE}: ${outcome.summary}${keptNa}`,
        pauseUntil: d.now().getTime() + NETWORK_ABORT_PAUSE_MS,
        md: runMd(),
      };
    }
    // Auch ein echter Fehlschlag darf fertige Etappen nicht mitnehmen
    // (req-036). Der haeufigste Fall hier ist die 60-Minuten-Grenze: Die .md
    // wandert zu Recht nach failed/, weil sie so nicht durchlaeuft — aber was
    // in der Stunde fertig wurde, ist deswegen nicht wertlos. parkFailed
    // verwirft als Erstes, deshalb muss das Sichern davor passieren.
    const keptErr = await keepStages(d, dir, branch, token, Boolean(src.base && mdName));
    // Park the .md under failed/ and push that move (file-driven only), so the
    // same task is not picked up again on the next pass (bug-002).
    const parked =
      src.base && mdName
        ? await parkFailed(d, dir, repo.name, src.base, mdName, token, branch)
        : "";
    return {
      kind: "error",
      message: `${PHASE_CLAUDE}: ${outcome.summary}${homeNote}${keptErr}${parked}`,
      md: runMd(),
    };
  }

  // The Ideen task is done when a new idea file exists — or honestly done when
  // none does (req-011). Either way the day counts as used, which is what the
  // 'success' decision records in the run log.
  if (src.kind === "idea" && src.base) {
    const ideasAfter = await d.listReady(dir, src.base);
    const created = newMdFiles(ideasBefore, ideasAfter);
    if (created.length === 0) {
      // Nothing was proposed, so nothing of this run belongs on dev — whatever
      // it touched along the way is dropped rather than committed.
      await d.discardChanges(dir).catch(() => {});
      return { kind: "success", message: NO_IDEA_MESSAGE, md: runMd() };
    }
    const pushed = await push(`worker: neue Idee ${created.join(", ")}`);
    if (pushFailed(pushed)) return pushError(pushed);
    // The reminder of ideas left lying (req-057) rides along in this very
    // entry — no run of its own. It only reads; a reminder that cannot be put
    // together costs the reminder and never the proposal.
    const reminder = await remindOfOldIdeas(
      d,
      dir,
      repo.name,
      src.base,
      ideasAfter,
    ).catch(() => "");
    return {
      kind: "success",
      message: `Neue Idee: ${created.join(", ")} — ${pushed.detail}${reminder}`,
      md: runMd(),
    };
  }

  // An approved idea (req-058) is done when a Requirement written from it
  // waits in draft/. Only that draft survives the run: everything else it
  // touched is dropped, so no code reaches dev this way.
  if (src.kind === "idea-release" && src.base && mdRel && mdName) {
    const created = newMdFiles(
      draftsBefore,
      await d.listReady(dir, DRAFT_REQUIREMENTS_DIR),
    );
    if (created.length === 0) {
      // No Requirement is a valid answer only with a reason (AC6, AC7): an idea
      // against the vision is set aside, one that is already built counts as
      // implemented. Without either, Claude neither delivered nor declined.
      const verdict = ideaVerdict(`${outcome.report}\n${outcome.summary}`);
      if (!verdict) {
        const parked = await parkFailed(d, dir, repo.name, src.base, mdName, token, branch);
        return {
          kind: "error",
          message: `Kein Requirement aus Idee ${mdName}: ${outcome.summary}${parked}`,
          md: runMd(),
        };
      }
      await d.discardChanges(dir).catch(() => {});
      const target =
        verdict.kind === "against-vision" ? REJECTED_IDEA_DIR : doneDir(src.base);
      await d.moveMd(dir, `${readyDir(src.base)}/${mdName}`, `${target}/${mdName}`);
      const pushed = await push(`worker: kein Requirement aus Idee ${mdName}`);
      if (pushFailed(pushed)) return pushError(pushed);
      return {
        kind: "success",
        message: `${verdictText(mdName, verdict)} (Idee nach ${target}/) — ${pushed.detail}`,
        md: runMd(),
      };
    }
    // Only a draft with acceptance criteria counts as a Requirement (AC2), and
    // each one names the idea it came from (AC3) — checked here, not trusted.
    const origin = `${doneDir(src.base)}/${mdName}`;
    const drafts: { rel: string; content: string }[] = [];
    for (const file of created) {
      const rel = `${DRAFT_REQUIREMENTS_DIR}/${file}`;
      const content = await d.readRepoFile(dir, rel).catch(() => null);
      if (content && hasCriteria(content)) {
        drafts.push({ rel, content: withOrigin(content, mdRel, origin) });
      }
    }
    if (drafts.length === 0) {
      const parked = await parkFailed(d, dir, repo.name, src.base, mdName, token, branch);
      return {
        kind: "error",
        message: `${NO_CRITERIA_MESSAGE} (Idee ${mdName}: ${created.join(", ")})${parked}`,
        md: runMd(),
      };
    }
    const filed = drafts.map((draft) => draft.rel.split("/").pop());
    // Discarding also undoes the uncommitted claim, so the idea is back in
    // ready/ — which is where its move to done/ starts from.
    await d.discardChanges(dir).catch(() => {});
    for (const draft of drafts) await d.writeRepoFile(dir, draft.rel, draft.content);
    await d.moveMd(dir, `${readyDir(src.base)}/${mdName}`, `${doneDir(src.base)}/${mdName}`);
    await d
      .setNetworkAbortCounts(
        withoutKey(await d.getNetworkAbortCounts(), networkAbortKey(repo.name, mdName)),
      )
      .catch(() => {});
    const pushed = await push(`worker: ${REQUIREMENT_FROM_IDEA_LABEL} ${mdName}`);
    if (pushFailed(pushed)) return pushError(pushed);
    return {
      kind: "success",
      message: `${REQUIREMENT_FROM_IDEA_LABEL} ${mdName}: ${filed.join(", ")} — wartet in ${DRAFT_REQUIREMENTS_DIR}/ auf Freigabe — ${pushed.detail}`,
      md: runMd(),
    };
  }

  // The Selbstauftrag task (req-047) is done when a new Requirement exists in
  // ready/ — or honestly done when none does, exactly the same mechanics as
  // the Ideen task above: the folder decides, not Claude's wording. The
  // created file's name is carried in the message so the Verlauf names it
  // (req-047 AC8), the same way the Ideen message already does.
  if (src.kind === "self-assign" && src.base) {
    const created = newMdFiles(
      selfAssignBefore,
      await d.listReady(dir, src.base),
    );
    if (created.length === 0) {
      // Nothing was proposed, so nothing of this run belongs on dev — whatever
      // it touched along the way is dropped rather than committed.
      await d.discardChanges(dir).catch(() => {});
      return { kind: "success", message: NO_SELF_ASSIGN_MESSAGE, md: runMd() };
    }
    const pushed = await push(`worker: Selbstauftrag ${created.join(", ")}`);
    if (pushFailed(pushed)) return pushError(pushed);
    return {
      kind: "success",
      message: `Selbstauftrag: ${created.join(", ")} — ${pushed.detail}`,
      md: runMd(),
    };
  }

  // The Security task checks, it does not change (req-014). Whatever the run
  // touched along the way is dropped first, so the only thing that can reach
  // dev is the report written right after — and a check without findings files
  // nothing at all.
  if (src.kind === "security") {
    await d.discardChanges(dir).catch(() => {});
    if (!hasSecurityFindings(outcome.report)) {
      return { kind: "success", message: SECURITY_OK_MESSAGE, md: runMd() };
    }
    const rel = await fileReport(
      d,
      dir,
      repo,
      taskType,
      outcome.report,
      SECURITY_REPORT_DIR,
    );
    const pushed = await push(`worker: ${taskType.label}-Bericht abgelegt`);
    const where = rel ? ` (Bericht: ${rel})` : "";
    if (pushFailed(pushed)) return pushError(pushed, where);
    return {
      kind: "success",
      message: `${outcome.summary} — ${pushed.detail}${where}`,
      md: runMd(),
    };
  }

  // The Doku task's result IS the site (req-016): whatever the run left under
  // site/user-docs/ gets committed and pushed, which is what triggers the dev
  // deploy. It files no report — the pages are the report. A run that found
  // nothing to add changes nothing, and that is a normal day, not a failure.
  if (src.kind === "doc") {
    // Whatever happened to the pictures belongs in the Verlauf of THIS run, so a
    // page that stayed without one is visible instead of silently absent
    // (req-017) — no matter whether the run changed anything else.
    const note = screenshotNote(shots);
    const pushed = await push("worker: Doku aktualisiert");
    if (pushFailed(pushed)) return pushError(pushed, note ? ` (${note})` : "");
    if (pushed.detail === NO_CHANGES_DETAIL) {
      return {
        kind: "success",
        message: `${DOC_UNCHANGED_MESSAGE}${note ? ` (${note})` : ""}`,
        md: runMd(),
      };
    }
    return {
      kind: "success",
      message: `${outcome.summary} — ${pushed.detail} (Doku: ${USER_DOCS_DIR}${
        note ? `, ${note}` : ""
      })`,
      md: runMd(),
    };
  }

  // The test gate (req-019). A file-driven requirement is finished when the
  // repo's FULL test suite is green — never because the change looked like pure
  // text or documentation, because that judgement is exactly what let a red
  // suite into done/ last time. So the gate sits here, in front of the move to
  // done/ and in front of the commit, and it runs for every file-driven step.
  //
  // Red gets repair attempts in the same run while they make progress, at most
  // five (req-053, was one until then). What is still red afterwards is
  // NOT finished: its .md is parked under failed/ (same mechanics as a failed
  // Claude run, bug-002) and the Verlauf carries the cause.
  // bug-051: Arbeit, die sich nicht auf den Arbeits-Branch holen ließ, kann
  // weder geprüft noch ausgeliefert werden. Kein inhaltliches Scheitern —
  // die Arbeit ist gesichert und der Verlauf nennt, wo sie liegt —, aber
  // fertig ist das Paket so nicht.
  if (src.kind === "file" && src.base && mdName && home.stranded.length > 0) {
    const parked = await parkFailed(d, dir, repo.name, src.base, mdName, token, branch);
    return {
      kind: "error",
      message: `${WORK_STRANDED_MESSAGE}: ${home.stranded.join(", ")}${homeNote}${parked}`,
      md: runMd(),
    };
  }

  // req-074: Ein Requirement einer Handbuchseite wartet mit seinem Deploy auf
  // die Seite. req-075: auch eines, das in dev nachgewiesen werden muss — es
  // löst keinen eigenen Deploy aus, seine .md bleibt in in-progress/, und
  // nachgewiesen wird es mit der ganzen Seite, wenn die ausgeliefert ist.
  const pageMode = pageChapter !== null;
  /** Wartet dieses Requirement auf den Nachweis seiner Seite (req-075)? */
  const pageProof = pageMode && needsDevProof(outcome.report);
  /** Die Requirements der Seite, die nach diesem noch warten. */
  const pageOpen = pageMode && pageChapter ? await openOfPage(pageCtx, pageChapter, mdName) : [];
  /** Ist dieses das letzte der Seite? Dann läuft die volle Suite — einmal. */
  const pageComplete = pageMode && pageOpen.length === 0;
  /**
   * Nur die betroffenen Tests, solange die Seite nicht vollständig ist; null
   * heißt volle Suite.
   */
  const relatedFiles = async (): Promise<string[] | null> => {
    if (!pageMode || pageComplete) return null;
    const files = await d.changedFiles(dir, headBefore).catch(() => [] as string[]);
    return files.length > 0 ? files : null;
  };

  let gateNote = "";
  if (src.kind === "file" && src.base && mdRel && mdName) {
    const stack = await d.readRepoFile(dir, STACK_FILE).catch(() => null);
    let gate = await testGate(d, dir, stack, await relatedFiles());
    // req-053: repair as long as it gets somewhere — fewer failing checks than
    // the time before — and at most MAX_REPAIR_ATTEMPTS times for this package.
    // The history is local to this step, so the next package starts afresh.
    const history: (number | null)[] = [];
    while (gate.status === "red") {
      history.push(gate.failures ?? null);
      const decision = nextRepair(history);
      if (decision !== "repair") {
        gate = { ...gate, reason: `${gate.reason} — ${giveUpNote(decision, history)}` };
        break;
      }
      const fix = await claude(testFixPrompt(mdRel, gate.reason));
      if (!fix.ok) {
        gate = {
          ...gate,
          reason: `${gate.reason} — Reparaturversuch fehlgeschlagen: ${fix.summary}`,
        };
        break;
      }
      gate = await testGate(d, dir, stack, await relatedFiles());
    }
    if (gate.status === "red" && pageComplete && pageChapter) {
      // req-074: Die volle Suite am Ende der Seite ist rot — alle
      // Requirements der Seite gehen zurück nach ready/, nicht nach failed/.
      const finished = (await readPending(pageCtx))[pageChapter] ?? [];
      const back = await requeuePage(
        pageCtx,
        pageChapter,
        [...finished, mdName],
        gate.reason,
        [mdRel],
      );
      return {
        kind: "error",
        message: `${GATE_RED_MESSAGE}: ${gate.reason}${back}`,
        md: runMd(),
      };
    }
    if (gate.status === "red") {
      const parked = await parkFailed(
        d,
        dir,
        repo.name,
        src.base,
        mdName,
        token,
        branch,
      );
      return {
        kind: "error",
        message: `${GATE_RED_MESSAGE}: ${gate.reason}${parked}`,
        md: runMd(),
      };
    }
    // Could not be checked (req-052, changes req-025): not delivered. The
    // preflight above catches a missing tool before any work; this is what
    // slips past it (a tool the test script itself calls). Nothing is pushed
    // and nothing parked — the .md is not broken, the check is, so the package
    // goes back to ready/ and the next pass tries again once the gap is closed.
    if (!gateLetsThrough(gate)) {
      await d.discardChanges(dir).catch(() => {});
      await d
        .moveMd(dir, mdRel, `${readyDir(src.base)}/${mdName}`)
        .catch(() => {});
      return {
        kind: "error",
        message: `${NOT_RUNNABLE_MESSAGE} (${repo.name}): ${gate.reason} — nicht ausgeliefert, ${mdName} bleibt in ready/`,
        md: runMd(),
      };
    }
    gateNote = testGateNote(gate);
  }

  // req-059: describe the Requirement's criteria behaviour in the running
  // system, green tests are not enough — the worker proves it in dev. The
  // working run said whether they do (needsDevProof); the push below triggers
  // the dev deploy, with the .md still in in-progress/, so nothing calls the
  // package done before the proof is in. A proof that fails — or a dev that
  // does not answer — makes it NOT done: parked under failed/ like a package
  // whose check failed, and the Verlauf says what was found or why not.
  // Bugs are out of scope (req-059), so only the requirements queue gets this.
  let proofNote = "";
  if (
    src.kind === "file" &&
    src.base === REQUIREMENTS_DIR &&
    mdRel &&
    mdName &&
    !pageMode &&
    needsDevProof(outcome.report)
  ) {
    let staged = await push(`worker: ${mdName} — Stand für den Nachweis in dev`);
    if (pushFailed(staged)) return pushError(staged, gateNote);
    if (staged.detail === NO_CHANGES_DETAIL) {
      const stages = await d
        .pushStages(dir, branch, token)
        .catch(() => ({ pushed: 0, detail: "" }));
      if (stages.pushed === 0 && stages.detail) {
        return pushError({ pushed: false, detail: stages.detail }, gateNote);
      }
    }
    const devops = await d.readRepoFile(dir, DEVOPS_FILE).catch(() => null);
    // bug-051: erst sicher sein, dass der gepushte Branch die Arbeit trägt —
    // sonst prüft dev einen Stand ohne sie, und das Paket scheitert an etwas,
    // das mit seinen Kriterien nichts zu tun hat.
    const delivered = await d
      .workDelivered(dir, branch)
      .catch(() => ({ ok: true }) as const);
    const key = d.devProofKey();
    // req-080: erst die Voraussetzungen — fehlt eine, beginnt der Nachweis
    // gar nicht erst ("ohne Zugang", zählt als erbracht).
    const pre: ProofPrerequisites = !delivered.ok
      ? { state: "unerreichbar", reason: "" }
      : await checkProofPrerequisites({
          devUrl: devUrlFrom(devops),
          devops,
          hasKey: key !== null,
          probeDev: (u) => d.probeDev(u),
          needsLogin: (u) => d.devNeedsLogin(u),
        });
    let proofText: string;
    let proven = false;
    if (!delivered.ok) {
      proofText = `${DEV_UNREACHABLE_MESSAGE}: ${OWN_STATE_NOT_DELIVERED_MESSAGE} — ${delivered.reason}`;
    } else if (pre.state === "fehlt") {
      proofText = proofSkippedText(pre.missing);
      proven = true;
    } else if (pre.state === "unerreichbar") {
      proofText = `${DEV_UNREACHABLE_MESSAGE}: ${pre.reason}`;
    } else {
      const devUrl = pre.devUrl;
      const commit = await d.headCommit(dir).catch(() => null);
      // bug-045: erst warten, bis dev DIESEN Stand ausliefert — sonst weist
      // der Lauf womöglich die alte Fassung nach (req-064/065).
      const deployed = await d
        .awaitDevCommit(devUrl, commit)
        .catch((): DevCommitState => ({ state: "unbekannt" }));
      if (deployed.state === "alt" && commit) {
        proofText = oldStateFailedText(commit, deployed.running);
      } else {
        const run = await claude(
          devProofPrompt({ mdRelPath: mdRel, devUrl, commit, deployed, hasAccessKey: key !== null }),
        );
        const proof = run.ok
          ? parseDevProof(run.report)
          : { verdict: "misslungen" as const, findings: `Nachweis-Lauf fehlgeschlagen: ${run.summary}` };
        proofText = devProofText(proof, key ? [token, key] : [token]);
        // req-080: meldet dev keinen Stand, sagt der Verlauf, dass er nicht
        // bestätigt ist — gewartet wird darauf nicht.
        if (deployed.state === "unbekannt") proofText += ` (${DEV_STATE_UNCONFIRMED_MESSAGE})`;
        // bug-045: scheitert der Nachweis NUR am fehlenden Zugang, ist das
        // Requirement nicht fehlgeschlagen — der Verlauf nennt, was offen blieb.
        proven = proofCounts(proof);
      }
    }
    if (!proven) {
      const parked = await parkFailed(
        d,
        dir,
        repo.name,
        src.base,
        mdName,
        token,
        branch,
        mdRel,
      );
      return {
        kind: "error",
        message: `${proofText}${homeNote}${gateNote}${parked}`,
        md: runMd(),
      };
    }
    proofNote = ` — ${proofText}`;
  } else if (
    src.kind === "file" &&
    src.base === REQUIREMENTS_DIR &&
    runtimeBehaviour(outcome.report) === "worker"
  ) {
    // bug-054: das Verhalten des Workers selbst lässt sich in dev nicht
    // nachweisen. Kein failed/ dafür — aber der Verlauf sagt, dass der Beleg
    // noch aussteht, damit es bei der Abnahme nicht als nachgewiesen gilt.
    proofNote = ` — ${WORKER_PROOF_DEFERRED_MESSAGE}`;
  } else if (pageProof && pageChapter) {
    proofNote = ` — ${pageProofPendingText(pageChapter)}`;
  }

  // req-046: a finished Requirement/Bug gets a Release-Info in the target
  // repo — written in THIS run, from Claude's own final answer (the one
  // fileTaskPrompt asked to end with RELEASE_INFO_MARKER), never
  // reconstructed afterwards from the Verlauf. Best effort, like fileReport
  // below: a release info that cannot be written must not turn an otherwise
  // finished package into a failed one.
  let releaseInfoRel: string | null = null;
  let releaseInfoWarning = "";
  if (src.kind === "file" && mdName) {
    const text = extractReleaseInfo(outcome.report);
    if (text) {
      // bug-052: Gibt es zu diesem Paket schon eine Release-Info, hat ein
      // früherer Lauf es bereits als fertig gemeldet — und es lag trotzdem
      // wieder in ready/. Das ist ein Warnsignal: nicht überschreiben, sondern
      // im Verlauf sagen.
      const earlier = existingReleaseInfos(
        mdName.replace(/\.md$/i, ""),
        await d.listReady(dir, RELEASE_INFO_DIR).catch(() => [] as string[]),
      );
      if (earlier.length > 0) {
        releaseInfoWarning =
          ` — ${RELEASE_INFO_EXISTS_MESSAGE}: ${earlier.map((f) => `${RELEASE_INFO_DIR}/${f}`).join(", ")}` +
          ` — ein früherer Lauf hat ${mdName} schon gemeldet; nicht überschrieben`;
      } else {
        releaseInfoRel = await fileReleaseInfo(d, dir, repo, mdName, text, d.now());
      }
    }
  }

  // Success: for file-driven, move in-progress -> done before committing. Also
  // clears any network-abort count this package had run up (req-038) — it made
  // it through this time, so the Verlauf must not keep suggesting past trouble.
  if (src.base && mdRel && mdName) {
    // Seit req-036 committet Claude selbst und kann die .md dabei schon nach
    // done/ verschoben haben. Dann wirft fs.rename, weil sie nicht mehr dort
    // liegt, wo mdRel sie erwartet — und das ist in Ordnung: Das Ziel ist ja
    // erreicht. Der catch bleibt deshalb, aber der Fall ist jetzt benannt
    // statt stillschweigend (bug-023 in CellarVoice: dreimal "erfolgreich" am
    // selben Bug, weil das eigentliche Problem eine Ebene tiefer lag — siehe
    // den Push weiter unten).
    //
    // bug-052: Bei Mitdenka lag die .md nach drei "erfolgreichen" Läufen immer
    // noch in ready/ — der rename warf, der catch schwieg, und der nächste
    // Durchgang fing von vorn an. Jetzt wird die .md überall gesucht, wo sie
    // nach einem Lauf liegen kann, und danach nachgesehen: Liegt sie noch in
    // ready/ oder in-progress/, oder fehlt sie in done/, ist das Paket NICHT
    // abgelegt — und was nicht abgelegt ist, ist nicht abgearbeitet.
    // req-075: wartet es auf den Nachweis seiner Seite, bleibt die .md in
    // in-progress/ — sonst gälte die Seite als fertig, bevor sie nachgewiesen ist.
    const missed = pageProof
      ? await holdInProgress(d, dir, src.base, mdRel, mdName)
      : await fileDone(d, dir, src.base, mdRel, mdName);
    if (missed) {
      const parked = await parkFailed(
        d,
        dir,
        repo.name,
        src.base,
        mdName,
        token,
        branch,
        mdRel,
      );
      return {
        kind: "error",
        message: `${PHASE_FILE_MOVE}: ${missed}${homeNote}${gateNote}${proofNote}${parked}`,
        md: runMd(),
      };
    }
    await d
      .setNetworkAbortCounts(
        withoutKey(
          await d.getNetworkAbortCounts(),
          networkAbortKey(repo.name, mdName),
        ),
      )
      .catch(() => {});
  }

  // A recurring analysis task changes no work item of its own — its result IS
  // the report. File it so it outlives the container session (req-010).
  const reportRel =
    src.kind === "recurring" && outcome.report.trim()
      ? await fileReport(d, dir, repo, taskType, outcome.report)
      : null;

  const commitMsg = mdName
    ? `worker: ${mdName} abgearbeitet`
    : `worker: ${taskType.label} durchgeführt`;

  // req-074: Ein Requirement einer Handbuchseite geht sofort hinaus — nach
  // einem Abbruch ist nichts verloren —, aber ohne Deploy. Es kommt in die
  // Liste der Seite; erst das letzte der Seite löst EINEN Deploy aus.
  if (pageMode && pageChapter && mdName) {
    const pending = withFinished(await readPending(pageCtx), pageChapter, mdName);
    await writePending(pageCtx, pending);
    const extra =
      (reportRel ? ` (Bericht: ${reportRel})` : "") +
      (releaseInfoRel ? ` (Release-Info: ${releaseInfoRel})` : "") +
      releaseInfoWarning;
    if (!pageComplete) {
      const held = await d.commitAndPush(dir, commitMsg, token, { branch, skipCi: true });
      if (pushFailed(held)) return pushError(held, `${gateNote}${extra}`);
      return {
        kind: "success",
        message: `${outcome.summary} — ${held.detail}${homeNote}${gateNote}${proofNote}${extra} — ${incompleteText(pageChapter, pageOpen, held.skippedCi === false)}`,
        md: runMd(),
      };
    }
    const delivered = await deliverAndProve(
      pageCtx,
      pageChapter,
      pending[pageChapter],
      commitMsg,
      (text) => claude(text),
    );
    if (!delivered.ok) {
      return pushError({ pushed: false, detail: delivered.detail }, `${gateNote}${extra}`);
    }
    return {
      kind: delivered.proof.failed.length > 0 ? "error" : "success",
      message: `${outcome.summary} — ${delivered.pushDetail}${homeNote}${gateNote}${proofNote}${extra} — ${delivered.text}`,
      md: runMd(),
    };
  }

  const pushed = await push(commitMsg);

  // The log stays a short message; it only names the file so the full report
  // remains findable from the Verlauf (req-010).
  const note =
    (reportRel ? ` (Bericht: ${reportRel})` : "") +
    (releaseInfoRel ? ` (Release-Info: ${releaseInfoRel})` : "") +
    releaseInfoWarning;
  // A push that did not happen is a failed step (req-020). The .md is NOT
  // parked under failed/: the work itself was fine and nothing was committed,
  // so the next prepareRepo puts it back into ready/ and the next pass retries
  // it — parking it would punish the repo for a network that was down.
  if (pushFailed(pushed)) return pushError(pushed, `${gateNote}${note}`);

  // "Nichts zu committen" heisst seit req-036 nicht mehr "nichts zu pushen":
  // Claude committet seine Etappen selbst, also kann die ganze Arbeit bereits
  // als Commit vorliegen, waehrend das Arbeitsverzeichnis sauber ist. commitAndPush
  // pusht in diesem Fall NICHT — und die fertige Arbeit bliebe im Container
  // liegen, die .md in in-progress/, und der naechste Durchlauf faengt von vorn
  // an. Genau so wurde bug-023 in CellarVoice dreimal "erfolgreich" bearbeitet.
  let stagesNote = "";
  if (pushed.detail === NO_CHANGES_DETAIL) {
    const stages = await d
      .pushStages(dir, branch, token)
      .catch(() => ({ pushed: 0, detail: "" }));
    if (stages.pushed > 0) stagesNote = ` — ${stages.detail}`;
    // bug-052: Liegen Claudes Commits — samt der Ablage nach done/ — nur
    // lokal, weil ihr Push scheiterte, ist auf dem Server nichts abgelegt.
    // Das ist kein Erfolg: der nächste Durchgang fände das Paket in ready/.
    else if (stages.detail) {
      return pushError({ pushed: false, detail: stages.detail }, `${gateNote}${note}`);
    }
  }

  return {
    kind: "success",
    message: `${outcome.summary} — ${pushed.detail}${stagesNote}${homeNote}${gateNote}${proofNote}${note}`,
    md: runMd(),
  };
}

/**
 * Did this push fail (req-020)? A working copy that held nothing to commit did
 * not fail — a run can legitimately change nothing, and calling that an error
 * would turn every quiet Doku day into a red entry.
 */
function pushFailed(result: { pushed: boolean; detail: string }): boolean {
  return !result.pushed && result.detail !== NO_CHANGES_DETAIL;
}

/**
 * The test gate as the step sees it (req-019): the dep's answer, or a red gate
 * when asking itself blew up. "We could not check" must never end up reading
 * like "it passed" — that is the whole point of the gate.
 */
async function testGate(
  d: ExecuteDeps,
  dir: string,
  stack: string | null,
  related: string[] | null = null,
): Promise<TestGateResult> {
  return (related ? d.runTestGate(dir, stack, related) : d.runTestGate(dir, stack)).catch(
    (err: unknown): TestGateResult => ({
      status: "red",
      command: null,
      reason: `Test-Lauf abgebrochen: ${String(err)}`,
    }),
  );
}

/** What parkFailed appends once the .md lies in failed/ (bug-061). */
const PARKED_NOTE = "nach failed/ verschoben (";

/**
 * Did this failed run take its .md out of ready/ (bug-061)? Then the failure
 * concerns that one package only: the rest of its repo × task type is still
 * open and may run in the same pass. Every other error — the repo could not
 * be prepared, has no work branch, the push failed, the .md stays in ready/
 * for another try — concerns the repo as a whole.
 */
export function parkedOnly(decision: StepDecision): boolean {
  return (
    decision.kind === "error" &&
    typeof decision.md === "string" &&
    decision.md !== RECURRING_MD &&
    decision.message.includes(`${decision.md} ${PARKED_NOTE}`)
  );
}

/**
 * Move the .md of a failed run from ready/ to failed/ and commit that move on
 * its own (bug-002). Returns a note for the run-log message.
 *
 * The commit is what makes the failure stick: without it the next prepareRepo
 * resets ready/ back from origin, so a permanently failing task would be
 * retried on every pass forever, while its untracked failed/ copy sat around
 * waiting to be swept into an unrelated commit — the .md would then be in
 * ready/ AND failed/ at once.
 *
 * Everything the failed attempt left behind is discarded first, so the commit
 * carries the move and nothing else: a half-finished attempt must never reach
 * dev. Discarding also restores ready/<md> — the claim into in-progress/ was
 * never committed — which is where the move starts from.
 *
 * Best effort: a move or push that fails must not hide the original error, it
 * only changes the note.
 *
 * Also clears the package's network-abort counter (req-038): whatever the
 * cause of this park, the package is done for now, and a later resubmission
 * must not inherit a stale count from an unrelated earlier run.
 */
async function parkFailed(
  d: ExecuteDeps,
  dir: string,
  repoName: string,
  base: string,
  mdName: string,
  token: string,
  branch: string,
  /**
   * Where the .md lies at HEAD. ready/ for every failure before the claim was
   * committed; in-progress/ once the state for the dev proof went out (req-059).
   */
  from: string = `${readyDir(base)}/${mdName}`,
): Promise<string> {
  await d
    .setNetworkAbortCounts(
      withoutKey(await d.getNetworkAbortCounts(), networkAbortKey(repoName, mdName)),
    )
    .catch(() => {});
  try {
    // bug-051: Die .md darf beim Parken nicht verschwinden. Ihr Inhalt wird
    // VOR dem Verwerfen gelesen, und gesucht wird sie überall, wo sie nach
    // einem Lauf liegen kann — bei Mitdenka lag sie nach dem Verwerfen nicht
    // mehr dort, wo `from` sie erwartete, und der rename riss sie ins Nichts.
    const places = [
      from,
      `${inProgressDir(base)}/${mdName}`,
      `${readyDir(base)}/${mdName}`,
    ].filter((p, i, all) => all.indexOf(p) === i);
    let content: string | null = null;
    for (const p of places) {
      content = await d.readRepoFile(dir, p).catch(() => null);
      if (content !== null) break;
    }
    await d.discardChanges(dir);
    const target = `${failedDir(base)}/${mdName}`;
    let moved = false;
    for (const p of places) {
      if ((await d.readRepoFile(dir, p).catch(() => null)) === null) continue;
      await d.moveMd(dir, p, target);
      moved = true;
      break;
    }
    if (!moved) {
      if (content === null) {
        // Nirgends zu finden und nichts gelesen: der alte Weg, damit der
        // Fehler wenigstens im Verlauf steht.
        await d.moveMd(dir, from, target);
      } else {
        await d.writeRepoFile(dir, target, content);
      }
    }
    const push = await d.commitAndPush(
      dir,
      `worker: ${mdName} fehlgeschlagen`,
      token,
      { branch },
    );
    return ` — ${mdName} ${PARKED_NOTE}${push.detail})`;
  } catch (err) {
    return ` — ${mdName} konnte nicht nach failed/ verschoben werden: ${String(err)}`;
  }
}

/**
 * Where the repo's design template lies, or null when the Doku task must not run
 * (req-016). Null covers all three ways there can be none: no
 * delivery/doc-site.md at all, a doc-site.md that names no usable location (an
 * unfilled template placeholder is one), and a location that is not actually in
 * the repo — a spec pointing at a folder nobody uploaded is no design template
 * either, and generating a doc "so far as possible like" a template that does
 * not exist would mean inventing one.
 *
 * A read that throws counts as "none": the task doing nothing is the documented
 * behaviour for a repo without a template, and it is the safe answer here.
 */
async function docDesignDir(
  d: ExecuteDeps,
  dir: string,
): Promise<string | null> {
  const spec = await d.readRepoFile(dir, DOC_SITE_FILE).catch(() => null);
  const rel = designDirFrom(spec);
  if (!rel) return null;
  const there = await d.repoPathExists(dir, rel).catch(() => false);
  return there ? rel : null;
}

/**
 * Write Claude's full report into `folder` of the working copy — delivery/
 * reviews/ for a recurring analysis (req-010), delivery/security/ for the
 * Security task (req-014) — and return its repo-relative path. Best effort: a
 * report that cannot be written must not turn a successful review into a failed
 * step — the analysis itself did happen, and the log message then simply names
 * no file.
 */
async function fileReport(
  d: ExecuteDeps,
  dir: string,
  repo: Repo,
  taskType: TaskType,
  report: string,
  folder: string = REPORT_DIR,
): Promise<string | null> {
  try {
    const ref = {
      taskId: taskType.id,
      repoName: repo.name,
      commit: await d.headCommit(dir),
      now: d.now(),
    };
    const rel = reportPath(ref, folder);
    await d.writeRepoFile(
      dir,
      rel,
      reportContent({ ...ref, taskLabel: taskType.label, report }),
    );
    return rel;
  } catch {
    return null;
  }
}

/**
 * Write a finished Requirement/Bug's Release-Info into the working copy
 * (req-046) and return its repo-relative path. Best effort, same reasoning
 * as fileReport above: a write that fails must not turn a finished package
 * into a failed one.
 */
async function fileReleaseInfo(
  d: ExecuteDeps,
  dir: string,
  repo: Repo,
  mdName: string,
  text: string,
  now: Date,
): Promise<string | null> {
  try {
    const ref = {
      repoName: repo.name,
      packageId: mdName.replace(/\.md$/i, ""),
      now,
    };
    const rel = releaseInfoPath(ref);
    await d.writeRepoFile(dir, rel, releaseInfoContent({ ...ref, text }));
    return rel;
  } catch {
    return null;
  }
}

/**
 * Lege die .md eines erfolgreichen Laufs nach done/ (bug-052) und sieh nach,
 * ob sie dort angekommen ist. Gibt null zurück, wenn ja — sonst, warum nicht.
 *
 * Gesucht wird überall, wo sie nach einem Lauf liegen kann: in-progress/ (der
 * Normalfall), ready/ (wenn der Lauf den Claim in der Arbeitskopie wieder
 * rückgängig gemacht hat) — und schon in done/, wenn Claude sie dorthin
 * verschoben und committet hat. Liegt sie danach noch in ready/ oder
 * in-progress/, oder ist sie — ohne dass ein Verschieben gelang — in done/
 * nicht zu finden, ist sie NICHT abgelegt.
 */
async function fileDone(
  d: ExecuteDeps,
  dir: string,
  base: string,
  mdRel: string,
  mdName: string,
): Promise<string | null> {
  const target = `${doneDir(base)}/${mdName}`;
  let lastErr: unknown = null;
  // Ein gelungener rename legt die Datei sicher in done/ ab — nachsehen muss
  // man dort nur, wenn keiner gelang.
  let moved = false;
  try {
    await d.moveMd(dir, mdRel, target);
    moved = true;
  } catch (err) {
    lastErr = err;
  }
  const places = [mdRel, `${inProgressDir(base)}/${mdName}`, `${readyDir(base)}/${mdName}`].filter(
    (p, i, all) => all.indexOf(p) === i,
  );
  const liesAt = async (p: string) =>
    (await d.readRepoFile(dir, p).catch(() => null)) !== null;
  for (const p of places) {
    if (!(await liesAt(p))) continue;
    try {
      await d.moveMd(dir, p, target);
      moved = true;
    } catch (err) {
      lastErr = err;
    }
  }
  const why = lastErr ? ` (${String(lastErr)})` : "";
  for (const p of places) {
    if (await liesAt(p)) {
      return `${mdName} liegt nach dem Lauf noch in ${p.slice(0, p.lastIndexOf("/"))}/ und konnte nicht nach done/ verschoben werden${why}`;
    }
  }
  if (!moved && !(await d.repoPathExists(dir, target).catch(() => false))) {
    return `${mdName} ist nach dem Lauf nicht in done/ angekommen${why}`;
  }
  return null;
}

/**
 * req-075: Die .md eines Requirements, das auf den Nachweis seiner Seite
 * wartet, liegt danach in in-progress/ — auch wenn der Lauf sie selbst schon
 * nach done/ verschoben hat. Gibt einen Grund zurück, wenn das nicht gelingt.
 */
async function holdInProgress(
  d: ExecuteDeps,
  dir: string,
  base: string,
  mdRel: string,
  mdName: string,
): Promise<string | null> {
  const target = `${inProgressDir(base)}/${mdName}`;
  if ((await d.readRepoFile(dir, target).catch(() => null)) !== null) return null;
  for (const p of [mdRel, `${doneDir(base)}/${mdName}`, `${readyDir(base)}/${mdName}`]) {
    if (p === target || (await d.readRepoFile(dir, p).catch(() => null)) === null) continue;
    try {
      await d.moveMd(dir, p, target);
      return null;
    } catch (err) {
      return `${mdName} konnte nicht in in-progress/ auf den Nachweis der Seite warten (${String(err)})`;
    }
  }
  return `${mdName} ist nach dem Lauf nicht mehr zu finden`;
}

/**
 * Put .md files a crashed or interrupted run left in in-progress/ back into
 * ready/, so they get another attempt (req-008). Best effort: a file that
 * cannot be moved must not stop the step that is about to run.
 */
async function requeueStale(
  d: ExecuteDeps,
  dir: string,
  base: string,
): Promise<void> {
  const stale = await d.listReady(dir, inProgressDir(base));
  // req-075: Was fertig ist und nur auf den Nachweis seiner Seite wartet, ist
  // nicht liegen geblieben — es bleibt in in-progress/.
  const awaiting = new Set(
    base === REQUIREMENTS_DIR
      ? Object.values(
          parsePending(await d.readRepoFile(dir, PAGE_PENDING_FILE).catch(() => null)),
        ).flat()
      : [],
  );
  for (const name of stale.filter((f) => f.toLowerCase().endsWith(".md") && !awaiting.has(f))) {
    try {
      await d.moveMd(
        dir,
        `${inProgressDir(base)}/${name}`,
        `${readyDir(base)}/${name}`,
      );
    } catch {
      /* best effort */
    }
  }
}
