import type { ClaudeOutcome } from "./claude-runner";
import type { ExecuteDeps, StepDecision } from "./execute-step";
import { RECURRING_MD, type RunLogEntry } from "./run-log";
import { isRateLimit, pauseUntilFrom } from "./rate-limit";
import { AUTH_EXPIRED_MESSAGE, AUTH_EXPIRED_PAUSE_MS, isAuthExpired } from "./auth-expired";
import { NETWORK_ABORT_MESSAGE, NETWORK_ABORT_PAUSE_MS, isNetworkAbort } from "./network-abort";
import {
  REQUIREMENTS_DIR,
  newMdFiles,
  readyDir,
  reportedTodayForRepo,
} from "./task-source";
import { DONE_REQUIREMENTS_DIR } from "./doc-site";
import { NO_CHANGES_DETAIL } from "./workspace";
import { ideaVerdict } from "./idea-release";
import {
  applyPage,
  changeScope,
  changeStatements,
  countProblem,
  fullScope,
  pageChange,
  GUIDE_BUILT_FILE,
  GUIDE_DIR,
  GUIDE_LABEL,
  GUIDE_UNCHANGED_PREFIX,
  GUIDE_WORKER_VERSION,
  handedEntry,
  stopHolds,
  NO_GUIDE_MESSAGE,
  chapterDir,
  guidePrompt,
  highestRequirementNumber,
  isChapterName,
  nothingToBuildText,
  pagePath,
  pageStatus,
  parseBuiltNote,
  pickChapter,
  pointsOf,
  renumber,
  requirementProblems,
  screensDir,
  serializeBuiltNote,
  type BuiltNote,
  type ChapterState,
  type Written,
} from "./guide";

// req-077: der Task "Handbuch".
//
// Ein Lauf nimmt EINE freigegebene Seite, die vom gebauten Stand abweicht,
// und lässt Claude daraus Requirements schreiben. Was danach im Repo landet,
// bestimmt der Worker, nicht Claude:
//
//  - Alles, was Claude angefasst hat, wird verworfen. Zurückgeschrieben
//    werden nur die neuen .md aus ready/ — umnummeriert und mit `guide:` —
//    und die Notiz GUIDE_BUILT_FILE. Darum bleibt guide/ unverändert, auch
//    wenn Claude sich nicht an den Auftrag hält.
//  - Die Nummern vergibt der Worker ab der höchsten im Repo. Je Repo läuft
//    nur ein Lauf gleichzeitig, und die Arbeitskopie gehört dem Repo — so
//    mischen sich die Nummern zweier Repos nie.
//
// Weitere Seiten nimmt der nächste Lauf: Der Typ läuft nicht einmal am Tag,
// sondern bei jedem Durchgang, solange eine Seite wartet.

/** Die Ordner, über die hinweg die höchste req-Nummer gesucht wird. */
const REQUIREMENT_FOLDERS = ["draft", "ready", "in-progress", "done", "failed"].map(
  (f) => `${REQUIREMENTS_DIR}/${f}`,
);

export type GuideRun = {
  d: ExecuteDeps;
  dir: string;
  branch: string;
  token: string;
  repoName: string;
  taskLabel: string;
  recentLog: RunLogEntry[];
  claude: (prompt: string) => Promise<ClaudeOutcome>;
};

/** Die Kapitel unter guide/, mit ihrem Stand jetzt und im gebauten Commit. */
async function readChapters(
  r: GuideRun,
  note: BuiltNote,
  head: string,
): Promise<{ states: ChapterState[]; pages: Map<string, string> }> {
  const { d, dir } = r;
  const names = (await d.listReady(dir, GUIDE_DIR)).filter(isChapterName).sort();
  const states: ChapterState[] = [];
  const pages = new Map<string, string>();
  for (const chapter of names) {
    const page = await d.readRepoFile(dir, pagePath(chapter)).catch(() => null);
    if (page === null) continue;
    pages.set(chapter, page);
    const entry = note[chapter] ?? {};
    const treeAt = (commit: string | undefined) =>
      commit ? d.gitRevParse(dir, `${commit}:${chapterDir(chapter)}`) : Promise.resolve(null);
    states.push({
      chapter,
      status: pageStatus(page),
      tree: await treeAt(head),
      builtTree: await treeAt(entry.built),
      handedTree: await treeAt(entry.handed),
      // bug-055: Ein Vermerk aus einer älteren Fassung des Workers hält nicht.
      stoppedTree: stopHolds(entry.stopped) ? await treeAt(entry.stopped?.commit) : null,
    });
  }
  return { states, pages };
}

export async function runGuide(r: GuideRun): Promise<StepDecision> {
  const { d, dir, branch, token, repoName, taskLabel, recentLog } = r;
  const now = d.now();
  /** Eine Zeile, die sonst bei jedem Durchgang käme, steht einmal am Tag im Verlauf. */
  const onceToday = (message: string, prefix: string): StepDecision =>
    reportedTodayForRepo(recentLog, repoName, taskLabel, prefix, now)
      ? { kind: "skip" }
      : { kind: "success", message, md: RECURRING_MD };

  // AC18: Ohne Handbuch gibt es nichts zu bauen — das ist kein Fehler.
  if (!(await d.repoPathExists(dir, GUIDE_DIR).catch(() => false))) {
    return onceToday(NO_GUIDE_MESSAGE, NO_GUIDE_MESSAGE);
  }

  const head = await d.gitRevParse(dir, "HEAD");
  if (!head) {
    return {
      kind: "error",
      message: `${GUIDE_LABEL} (${repoName}): Stand des Repos nicht lesbar`,
      md: RECURRING_MD,
    };
  }
  const note = parseBuiltNote(await d.readRepoFile(dir, GUIDE_BUILT_FILE).catch(() => null));
  const { states, pages } = await readChapters(r, note, head);
  const picked = pickChapter(states);
  if (!picked) {
    return onceToday(nothingToBuildText(states), GUIDE_UNCHANGED_PREFIX);
  }

  const chapter = picked.chapter;
  const page = pages.get(chapter) ?? "";
  const md = pagePath(chapter);
  await d.setCurrentMd(md);

  const push = (message: string) => d.commitAndPush(dir, message, token, { branch });
  const pushError = (detail: string): StepDecision => ({
    kind: "error",
    message: `Push fehlgeschlagen (${repoName}): ${detail}`,
    md,
  });

  /**
   * Aus diesem Stand entsteht nichts. Der Stand wird vermerkt, damit nicht
   * jeder Durchgang denselben Lauf wiederholt; ändert der Betreiber die
   * Seite — oder ändert sich die Fassung des Workers (bug-055) —, ist sie
   * wieder dran.
   */
  const stop = async (reason: string, kind: "success" | "error"): Promise<StepDecision> => {
    await d.discardChanges(dir).catch(() => {});
    const entry = {
      ...(note[chapter] ?? {}),
      stopped: { commit: head, reason, worker: GUIDE_WORKER_VERSION },
    };
    await d.writeRepoFile(dir, GUIDE_BUILT_FILE, serializeBuiltNote({ ...note, [chapter]: entry }));
    const pushed = await push(`worker: ${GUIDE_LABEL} ${chapter} — kein Requirement`);
    if (!pushed.pushed && pushed.detail !== NO_CHANGES_DETAIL) {
      return pushError(pushed.detail);
    }
    return {
      kind,
      message: `${GUIDE_LABEL} ${chapter}: kein Requirement — ${reason} (angehalten, bis sich die Seite ändert)`,
      md,
    };
  };

  const requirementNames = (
    await Promise.all(REQUIREMENT_FOLDERS.map((f) => d.listReady(dir, f)))
  ).flat();
  const firstNumber = highestRequirementNumber(requirementNames) + 1;
  const target = readyDir(REQUIREMENTS_DIR);
  const readyBefore = await d.listReady(dir, target);
  const screens = (await d.listReady(dir, screensDir(chapter)))
    .filter((f) => /\.html?$/i.test(f))
    .sort()
    .map((f) => `${screensDir(chapter)}/${f}`);
  const points = pointsOf(page);

  // AC11: Ist die Seite schon gebaut, zählt nur der Unterschied zur alten
  // Fassung — aus dem Commit, aus dem sie gebaut wurde. Ist sie übergeben,
  // aber noch nicht fertig gebaut (bug-057), gibt es die Requirements aus
  // dem übergebenen Stand schon: dann zählt der Unterschied zu diesem.
  const builtCommit = picked.handedTree
    ? note[chapter]?.handed
    : picked.builtTree
      ? note[chapter]?.built
      : undefined;
  const oldPage = builtCommit ? await d.readAtCommit(dir, builtCommit, md) : null;
  const change = builtCommit && oldPage !== null ? pageChange(oldPage, page) : null;
  const changedScreens: string[] = [];
  if (builtCommit && change) {
    for (const screen of screens) {
      const was = await d.gitRevParse(dir, `${builtCommit}:${screen}`);
      const is = await d.gitRevParse(dir, `${head}:${screen}`);
      if (was !== is) changedScreens.push(screen);
    }
  }
  const changeLimit = change ? change.count + changedScreens.length : 0;

  const outcome = await r.claude(
    guidePrompt({
      chapter,
      screens,
      readyDir: target,
      firstNumber,
      points: points.length,
      visionFile: "delivery/vision.md",
      doneRequirementsDir: DONE_REQUIREMENTS_DIR,
      change:
        builtCommit && change && oldPage !== null
          ? {
              builtCommit,
              oldPage,
              statements: changeStatements(change, changedScreens),
              limit: Math.max(1, changeLimit),
            }
          : undefined,
    }),
  );

  // Committet Claude entgegen dem Auftrag selbst, ist das ab hier wieder
  // bloße Änderung in der Arbeitskopie: Was davon bleibt, entscheidet der
  // Worker — und was er verwirft, geht so auch nicht mit dem Push hinaus.
  if ((await d.gitRevParse(dir, "HEAD")) !== head) {
    await d.resetSoft(dir, head).catch(() => {});
  }

  if (!outcome.ok) {
    // Ein gedrosseltes Konto, eine abgelaufene Anmeldung oder ein Netzabbruch
    // sagen nichts über die Seite — sie bleibt dran, der Worker pausiert.
    await d.discardChanges(dir).catch(() => {});
    const s = outcome.summary;
    const at = now.getTime();
    if (isAuthExpired(s)) {
      return { kind: "auth-expired", message: AUTH_EXPIRED_MESSAGE, pauseUntil: at + AUTH_EXPIRED_PAUSE_MS, md };
    }
    if (isRateLimit(s)) {
      return { kind: "rate-limited", message: `Rate-Limit: ${s}`, pauseUntil: pauseUntilFrom(s, at), md };
    }
    if (isNetworkAbort(s)) {
      return { kind: "network-abort", message: `${NETWORK_ABORT_MESSAGE}: ${s}`, pauseUntil: at + NETWORK_ABORT_PAUSE_MS, md };
    }
    return stop(`Claude-Lauf: ${s}`, "error");
  }

  const created = newMdFiles(readyBefore, await d.listReady(dir, target));
  // AC14: Die Vision ist bindend. Sagt Claude, die Seite widerspreche ihr,
  // geht nichts nach ready/ — auch nicht, was es trotzdem geschrieben hat.
  const verdict = ideaVerdict(`${outcome.report}\n${outcome.summary}`);
  if (verdict?.kind === "against-vision") {
    return stop(`widerspricht der Vision: ${verdict.reason}`, "success");
  }
  if (created.length === 0) {
    if (verdict?.kind === "already-built") {
      // Nichts zu tun, weil es die App schon kann: gilt als gebaut.
      await d.discardChanges(dir).catch(() => {});
      // Liegen aus einem früheren Stand noch Requirements offen (bug-057),
      // bleibt die Seite übergeben, bis sie ausgeliefert ist.
      const entry = note[chapter]?.handed ? handedEntry(note[chapter], head) : { built: head };
      await d.writeRepoFile(dir, GUIDE_BUILT_FILE, serializeBuiltNote({ ...note, [chapter]: entry }));
      const pushed = await push(`worker: ${GUIDE_LABEL} ${chapter} — schon gebaut`);
      if (!pushed.pushed && pushed.detail !== NO_CHANGES_DETAIL) return pushError(pushed.detail);
      return {
        kind: "success",
        message: `${GUIDE_LABEL} ${chapter}: kein Requirement — schon gebaut: ${verdict.reason}`,
        md,
      };
    }
    return stop(`Claude hat keines geschrieben und keinen Grund genannt: ${outcome.summary}`, "error");
  }

  const written: Written[] = [];
  for (const name of created) {
    const content = await d.readRepoFile(dir, `${target}/${name}`).catch(() => null);
    if (content !== null) written.push({ name, content });
  }
  // AC4: Nur was der Requirements-Lauf verarbeiten kann, geht nach ready/.
  // Ein einziges fehlerhaftes hält die ganze Seite an — sonst stünde ein Teil
  // der Fähigkeit in ready/ und der Rest nirgends. Das Negativ-Kriterium
  // prüft der Worker erst, nachdem er es aus der Seite abgeleitet hat
  // (bug-055) — gefordert bleibt es.
  const formStop = (problems: { name: string; problems: string[] }[]) =>
    stop(
      `Form stimmt nicht: ${problems.map((b) => `${b.name} — ${b.problems.join(", ")}`).join("; ")}`,
      "error",
    );
  const broken = written
    .map((w) => ({ name: w.name, problems: requirementProblems(w.content, { negative: false }) }))
    .filter((b) => b.problems.length > 0);
  if (broken.length > 0) return formStop(broken);
  const tooMany = countProblem(
    written.length,
    change ? { limit: changeLimit } : { points: points.length },
  );
  if (tooMany) return stop(tooMany, "error");
  const scope = change ? changeScope(change, page, changedScreens) : fullScope(page, screens);
  const applied = applyPage(written, scope);
  const stillBroken = applied
    .map((w) => ({ name: w.name, problems: requirementProblems(w.content) }))
    .filter((b) => b.problems.length > 0);
  if (stillBroken.length > 0) return formStop(stillBroken);
  const filed = renumber(applied, firstNumber, chapter);

  // Nur das Geprüfte bleibt: alles andere, was der Lauf angefasst hat —
  // auch unter guide/ —, wird verworfen, bevor die Requirements geschrieben
  // werden.
  await d.discardChanges(dir).catch(() => {});
  for (const req of filed) await d.writeRepoFile(dir, `${target}/${req.name}`, req.content);
  // bug-057: Gebaut ist die Seite erst, wenn diese Requirements abgearbeitet
  // und ausgeliefert sind (page-step.ts) — bis dahin ist sie nur übergeben.
  const nextNote: BuiltNote = { ...note, [chapter]: handedEntry(note[chapter], head) };
  await d.writeRepoFile(dir, GUIDE_BUILT_FILE, serializeBuiltNote(nextNote));

  const names = filed.map((f) => f.name);
  const pushed = await push(`worker: ${GUIDE_LABEL} ${chapter} → ${names.join(", ")}`);
  if (!pushed.pushed) return pushError(pushed.detail);
  return {
    kind: "success",
    message: `${GUIDE_LABEL} ${chapter}${change ? ` (Änderung seit ${builtCommit?.slice(0, 7)})` : ""}: ${names.length} Requirement${names.length === 1 ? "" : "s"} nach ${target}/ — ${names.join(", ")} — ${pushed.detail}`,
    md,
  };
}
