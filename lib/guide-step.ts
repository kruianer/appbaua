import {
  type GuideContext,
  type GuideOutcome,
  type GuideRecords,
  type PageChange,
  GUIDE_UNCHANGED_PREFIX,
  REQUIREMENTS_FROM_GUIDE_LABEL,
  SECTION_ALWAYS,
  SECTION_HOW,
  SECTION_TECH,
  finalizeRequirement,
  guideFingerprint,
  guideKey,
  guidePagePath,
  guideScreensDir,
  hasNegativeCriterion,
  highestReqNumber,
  isChapterName,
  missingSections,
  numberedName,
  pageChanges,
  pageState,
  parseGuidePage,
  reqId,
  sectionItems,
  unchangedText,
  withInvariants,
} from "./guide";
import { criteriaOf } from "./acceptance-criteria";
import { ideaVerdict } from "./idea-release";
import {
  GUIDE_DIR,
  REQUIREMENTS_DIR,
  doneDir,
  failedDir,
  inProgressDir,
  newMdFiles,
  readyDir,
} from "./task-source";

// req-077: der Handbuch-Lauf — die I/O-Seite zu guide.ts.
//
// Je Lauf EINE Seite: die erste (nach Kapitelname) auf `status: ready`, die vom
// zuletzt behandelten Stand abweicht. Läuft wieder, solange Seiten warten —
// der nächste Durchgang nimmt die nächste.
//
// guide/ wird nur gelesen. Was der Lauf sonst angefasst hat, wird verworfen;
// übrig bleiben nur die vom Worker geprüften, nummerierten Requirements in
// delivery/requirements/ready/. Aus welchem Stand die Seite gebaut wurde,
// merkt er sich außerhalb des Repos (guide-store.ts).

/** Was dieser Teil vom Worker-Schritt braucht. */
export type GuideDeps = {
  listReady: (dir: string, rel: string) => Promise<string[]>;
  readRepoFile: (dir: string, rel: string) => Promise<string | null>;
  writeRepoFile: (dir: string, rel: string, content: string) => Promise<void>;
  discardChanges: (dir: string) => Promise<void>;
  headCommit: (dir: string) => Promise<string | null>;
  getGuideRecords: () => Promise<GuideRecords>;
  setGuideRecords: (records: GuideRecords) => Promise<void>;
  now: () => Date;
};

/** Die Seite, die dieser Lauf baut. */
export type GuideWork = {
  chapter: string;
  pagePath: string;
  page: string;
  fingerprint: string;
  /** Pfade der Attrappen im Repo. */
  screens: string[];
  /** Die alte Fassung, aus der zuletzt gebaut wurde — null bei einer neuen Seite. */
  builtPage: string | null;
};

export type GuidePick =
  | { kind: "work"; work: GuideWork }
  /** Nichts wartet. `built`: Kapitel auf ready, die dem gebauten Stand entsprechen. */
  | { kind: "none"; built: string[] };

/** Welche Seite wartet? Ohne guide/ wartet keine (AC15). */
export async function pickGuidePage(
  d: GuideDeps,
  dir: string,
  repoName: string,
): Promise<GuidePick> {
  const entries = (await d.listReady(dir, GUIDE_DIR)).filter(isChapterName).sort();
  if (entries.length === 0) return { kind: "none", built: [] };
  const records = await d.getGuideRecords().catch((): GuideRecords => ({}));
  const built: string[] = [];
  for (const chapter of entries) {
    const pagePath = guidePagePath(chapter);
    const page = await d.readRepoFile(dir, pagePath).catch(() => null);
    if (page === null) continue;
    const { status } = parseGuidePage(page);
    // draft: nicht einmal die Attrappen lesen (AC10).
    if (status !== "ready") continue;
    const screenNames = (await d.listReady(dir, guideScreensDir(chapter)))
      .filter((n) => n.toLowerCase().endsWith(".html"))
      .sort();
    const screens: { name: string; content: string }[] = [];
    for (const name of screenNames) {
      const content = await d
        .readRepoFile(dir, `${guideScreensDir(chapter)}/${name}`)
        .catch(() => null);
      screens.push({ name, content: content ?? "" });
    }
    const fingerprint = guideFingerprint(page, screens);
    const record = records[guideKey(repoName, chapter)];
    const state = pageState(status, fingerprint, record);
    if (state === "built") built.push(chapter);
    if (state !== "waiting") continue;
    return {
      kind: "work",
      work: {
        chapter,
        pagePath,
        page,
        fingerprint,
        screens: screenNames.map((n) => `${guideScreensDir(chapter)}/${n}`),
        builtPage: record?.built?.page ?? null,
      },
    };
  }
  return { kind: "none", built };
}

/** Die Punkte, aus denen bei einer neuen Seite je ein Requirement wird. */
export function guidePoints(work: GuideWork): string[] {
  return sectionItems(parseGuidePage(work.page), SECTION_HOW);
}

/** Der Unterschied zur gebauten Fassung, oder null bei einer neuen Seite. */
export function guideChanges(work: GuideWork): PageChange[] | null {
  return work.builtPage === null ? null : pageChanges(work.builtPage, work.page);
}

/** Alle Dateinamen unter delivery/requirements/ — für die Nummernvergabe. */
async function allRequirementNames(d: GuideDeps, dir: string): Promise<string[]> {
  const base = REQUIREMENTS_DIR;
  const folders = [
    `${base}/draft`,
    readyDir(base),
    inProgressDir(base),
    doneDir(base),
    failedDir(base),
  ];
  const names: string[] = [];
  for (const f of folders) names.push(...(await d.listReady(dir, f)));
  return names;
}

async function remember(
  d: GuideDeps,
  repoName: string,
  work: GuideWork,
  outcome: GuideOutcome,
  commit: string | null,
): Promise<void> {
  const records = await d.getGuideRecords().catch((): GuideRecords => ({}));
  const key = guideKey(repoName, work.chapter);
  const at = d.now().toISOString();
  const prev = records[key] ?? {};
  const built =
    outcome === "built" || outcome === "already-built"
      ? { commit, fingerprint: work.fingerprint, page: work.page, at }
      : prev.built;
  await d
    .setGuideRecords({
      ...records,
      [key]: { ...(built ? { built } : {}), settled: { fingerprint: work.fingerprint, outcome, at } },
    })
    .catch(() => {});
}

export type GuideFinish =
  | { kind: "success"; message: string }
  | { kind: "error"; message: string }
  /** Die Requirements liegen bereit; erst nach gelungenem Push wird gemerkt. */
  | { kind: "push"; commitMessage: string; message: string; afterPush: () => Promise<void> };

/**
 * Was aus Claudes Lauf wird. Nur die Ordner und der Code entscheiden: wie viele
 * .md neu in ready/ liegen, ob sie die Form haben, welche Nummer sie bekommen.
 */
export async function finishGuide(
  d: GuideDeps,
  dir: string,
  repoName: string,
  work: GuideWork,
  readyBefore: string[],
  commit: string | null,
  answer: string,
): Promise<GuideFinish> {
  const ready = readyDir(REQUIREMENTS_DIR);
  const created = newMdFiles(readyBefore, await d.listReady(dir, ready));
  const changes = guideChanges(work);
  const what = `Handbuchseite ${work.pagePath}`;

  const fail = async (why: string): Promise<GuideFinish> => {
    await d.discardChanges(dir).catch(() => {});
    // Dieser Stand wird nicht bei jedem Durchgang neu versucht — erst, wenn
    // der Betreiber die Seite ändert.
    await remember(d, repoName, work, "failed", commit);
    return {
      kind: "error",
      message: `Kein Requirement aus ${what}: ${why} — neuer Versuch, sobald die Seite sich ändert`,
    };
  };

  if (created.length === 0) {
    const verdict = ideaVerdict(answer);
    if (!verdict) return fail("Claude hat weder Requirements geschrieben noch begründet abgelehnt");
    await d.discardChanges(dir).catch(() => {});
    if (verdict.kind === "against-vision") {
      await remember(d, repoName, work, "against-vision", commit);
      return {
        kind: "success",
        message: `Kein Requirement aus ${what}: widerspricht der Vision — ${verdict.reason}`,
      };
    }
    await remember(d, repoName, work, "already-built", commit);
    return {
      kind: "success",
      message: `Kein Requirement aus ${what}: ist bereits gebaut — ${verdict.reason}`,
    };
  }

  // Wie viele Requirements: je Punkt unter "So funktioniert es" eines (AC1),
  // bei einer geänderten Seite höchstens eines je geändertem Punkt (AC8).
  if (changes === null) {
    const expected = Math.max(1, guidePoints(work).length);
    if (created.length !== expected) {
      return fail(
        `${created.length} statt ${expected} Requirements (je Punkt unter "${SECTION_HOW}" eines): ${created.join(", ")}`,
      );
    }
  } else {
    const most = Math.max(1, changes.length);
    if (created.length > most) {
      return fail(
        `${created.length} Requirements für ${changes.length} geänderte Punkte: ${created.join(", ")}`,
      );
    }
  }

  const parsed = parseGuidePage(work.page);
  const ctx: GuideContext = {
    chapter: work.chapter,
    technical: sectionItems(parsed, SECTION_TECH),
    screens: work.screens,
  };
  const invariants =
    changes === null
      ? sectionItems(parsed, SECTION_ALWAYS)
      : changes.filter((c) => c.section === SECTION_ALWAYS && !c.removed).map((c) => c.text);

  const known = (await allRequirementNames(d, dir)).filter((n) => !created.includes(n));
  const first = highestReqNumber(known) + 1;

  const contents: string[] = [];
  for (const file of created) {
    const md = await d.readRepoFile(dir, `${ready}/${file}`).catch(() => null);
    if (!md) return fail(`${file} nicht lesbar`);
    contents.push(md);
  }
  const names = created.map((file, i) => numberedName(file, first + i, work.chapter));
  const finished = withInvariants(
    contents.map((md, i) => finalizeRequirement(md, reqId(first + i), ctx)),
    invariants,
  );

  // Die Form, die der Requirements-Lauf erwartet (AC4).
  for (let i = 0; i < finished.length; i++) {
    const missing = missingSections(finished[i]);
    if (missing.length > 0) return fail(`${created[i]} fehlt: ${missing.join(", ")}`);
    if (criteriaOf(finished[i]).length === 0) return fail(`${created[i]} hat keine Abnahmekriterien`);
    if (!hasNegativeCriterion(finished[i])) {
      return fail(`${created[i]} hat kein Abnahmekriterium der Form "dann passiert NICHT"`);
    }
  }

  // Verwirft alles, was Claude angefasst hat — auch eine Änderung unter guide/
  // (AC16) —, dann liegen nur die geprüften Requirements in ready/.
  await d.discardChanges(dir).catch(() => {});
  for (let i = 0; i < finished.length; i++) {
    await d.writeRepoFile(dir, `${ready}/${names[i]}`, finished[i]);
  }
  const ids = names.map((n) => n.replace(/\.md$/, ""));
  return {
    kind: "push",
    commitMessage: `worker: ${REQUIREMENTS_FROM_GUIDE_LABEL} ${work.pagePath} — ${ids.join(", ")}`,
    message: `${REQUIREMENTS_FROM_GUIDE_LABEL} ${work.pagePath}${changes ? " (nur der Unterschied zur gebauten Fassung)" : ""}: ${names.join(", ")} — in ${ready}/`,
    afterPush: () => remember(d, repoName, work, "built", commit),
  };
}

export { GUIDE_UNCHANGED_PREFIX, unchangedText };
