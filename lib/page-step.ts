import type { ExecuteDeps, StepDecision } from "./execute-step";
import type { ClaudeOutcome } from "./claude-runner";
import { NO_CHANGES_DETAIL } from "./workspace";
import {
  REQUIREMENTS_DIR,
  doneDir,
  failedDir,
  inProgressDir,
  readyDir,
} from "./task-source";
import {
  DEV_STATE_UNCONFIRMED_MESSAGE,
  DEV_UNREACHABLE_MESSAGE,
  OWN_STATE_NOT_DELIVERED_MESSAGE,
  checkProofPrerequisites,
  devProofText,
  oldStateFailedText,
  proofCounts,
  type DevCommitState,
  type DevProof,
} from "./dev-proof";
import { DEVOPS_FILE, devUrlFrom } from "./doc-screenshots";
import { GUIDE_BUILT_FILE, pagePath, parseBuiltNote, serializeBuiltNote, withBuilt } from "./guide";
import {
  pageDevDownText,
  pageExamples,
  pageProofLine,
  pageProofPrompt,
  pageProofSkippedText,
  parsePageProof,
  type ProofItem,
} from "./page-proof";
import {
  GATE_RED_MESSAGE,
  NOT_RUNNABLE_MESSAGE,
  gateLetsThrough,
  testGateNote,
  type TestGateResult,
} from "./test-gate";
import {
  PAGE_PENDING_FILE,
  WORKFLOWS_DIR,
  completeText,
  deployTriggerFrom,
  listLabels,
  guideOfRequirement,
  noDispatchText,
  pageRedText,
  parsePending,
  serializePending,
  withRedSuiteNote,
  withoutPage,
  type PagePending,
} from "./page-deploy";

// req-074: Der Ablauf rund um eine Handbuchseite — wer noch wartet, wie die
// fertige Seite ausgeliefert wird, und was mit ihr geschieht, wenn die volle
// Suite am Ende rot ist. Die reine Logik steht in page-deploy.ts.

export type PageCtx = {
  d: ExecuteDeps;
  dir: string;
  branch: string;
  token: string;
  repoName: string;
  repoUrl: string;
};

function pushFailed(result: { pushed: boolean; detail: string }): boolean {
  return !result.pushed && result.detail !== NO_CHANGES_DETAIL;
}

function push(ctx: PageCtx, message: string, opts: { skipCi?: boolean; allowEmpty?: boolean }) {
  return ctx.d.commitAndPush(ctx.dir, message, ctx.token, { branch: ctx.branch, ...opts });
}

async function headOf(ctx: PageCtx): Promise<string | null> {
  return ctx.d.headCommit(ctx.dir).catch(() => null);
}

/** Die Liste der fertigen, noch nicht ausgelieferten Requirements dieses Repos. */
export async function readPending(ctx: PageCtx): Promise<PagePending> {
  return parsePending(await ctx.d.readRepoFile(ctx.dir, PAGE_PENDING_FILE).catch(() => null));
}

export async function writePending(ctx: PageCtx, pending: PagePending): Promise<void> {
  await ctx.d.writeRepoFile(ctx.dir, PAGE_PENDING_FILE, serializePending(pending));
}

/**
 * bug-057: Die Seite ist ausgeliefert — erst jetzt gilt der Stand, aus dem
 * ihre Requirements entstanden, als gebaut. Die Notiz geht mit dem Commit
 * hinaus, der die Liste der Seite bereinigt.
 */
export async function markPageBuilt(ctx: PageCtx, chapter: string): Promise<void> {
  const text = await ctx.d.readRepoFile(ctx.dir, GUIDE_BUILT_FILE).catch(() => null);
  const note = parseBuiltNote(text);
  const next = withBuilt(note, chapter);
  if (next === note) return;
  await ctx.d.writeRepoFile(ctx.dir, GUIDE_BUILT_FILE, serializeBuiltNote(next));
}

/** Die Seite ist fertig: aus der Liste der wartenden, als gebaut vermerkt. */
async function closePage(ctx: PageCtx, chapter: string): Promise<void> {
  await writePending(ctx, withoutPage(await readPending(ctx), chapter));
  await markPageBuilt(ctx, chapter).catch(() => {});
}

/**
 * Die Requirements der Seite, die noch warten — in ready/ oder in-progress/,
 * außer `except` (dem, das gerade gebaut wird). Was in in-progress/ liegt und
 * in der Liste der Seite steht, ist fertig und wartet nur auf den Nachweis in
 * dev (req-075) — das zählt nicht als offen.
 */
export async function openOfPage(
  ctx: PageCtx,
  chapter: string,
  except: string | null = null,
): Promise<string[]> {
  const open: string[] = [];
  const awaitingProof = new Set((await readPending(ctx))[chapter] ?? []);
  for (const folder of [readyDir(REQUIREMENTS_DIR), inProgressDir(REQUIREMENTS_DIR)]) {
    const files = await ctx.d.listReady(ctx.dir, folder).catch(() => [] as string[]);
    const isInProgress = folder === inProgressDir(REQUIREMENTS_DIR);
    for (const f of files) {
      if (!f.toLowerCase().endsWith(".md") || f === except || open.includes(f)) continue;
      if (isInProgress && awaitingProof.has(f)) continue;
      const content = await ctx.d.readRepoFile(ctx.dir, `${folder}/${f}`).catch(() => null);
      if (guideOfRequirement(content) === chapter) open.push(f);
    }
  }
  return open.sort();
}

export type Delivered =
  /** `commit`: der Stand, den der Deploy der Seite ausliefert (req-075). */
  | { ok: true; text: string; pushDetail: string; commit: string | null }
  | { ok: false; detail: string };

/**
 * Die fertige Seite ausliefern: den Stand pushen und EINEN Deploy auslösen.
 *
 * Kann das Repo seinen Deploy-Workflow ohne Push starten (workflow_dispatch),
 * geht der Stand mit `[skip ci]` hinaus und der Worker startet den Workflow
 * danach selbst. Die Seite verschwindet erst DANACH aus der Liste — bricht der
 * Lauf zwischen Push und Deploy ab, findet der nächste Lauf sie dort.
 *
 * Kann es das nicht, ist der Push selbst der Auslöser — dann muss die Liste
 * schon in diesem Commit bereinigt sein, und der Verlauf nennt das Repo und
 * was ihm fehlt, damit es nicht stillschweigend so bleibt.
 */
export async function deliverPage(
  ctx: PageCtx,
  chapter: string,
  mds: string[],
  commitMsg: string,
): Promise<Delivered> {
  const { d } = ctx;
  const workflows: { file: string; content: string }[] = [];
  const files = await d.listReady(ctx.dir, WORKFLOWS_DIR).catch(() => [] as string[]);
  for (const file of files.filter((f) => /\.ya?ml$/i.test(f))) {
    const content = await d.readRepoFile(ctx.dir, `${WORKFLOWS_DIR}/${file}`).catch(() => null);
    if (content) workflows.push({ file, content });
  }
  const trigger = deployTriggerFrom(workflows, ctx.branch);

  // Nie für prod: der Worker startet einen Deploy nur auf seinem Arbeits-Branch.
  if (trigger?.dispatch && !/^(main|master)$/.test(ctx.branch)) {
    const first = await push(ctx, commitMsg, { skipCi: true });
    if (pushFailed(first)) return { ok: false, detail: first.detail };
    // bug-056: Trug der Push Code, bekam er kein `[skip ci]` und hat den
    // Deploy schon selbst ausgelöst — ein Start per workflow_dispatch wäre
    // ein zweiter Deploy desselben Stands.
    if (first.skippedCi === false) {
      const deployed = await headOf(ctx);
      await closePage(ctx, chapter);
      const cleared = await push(ctx, `worker: Seite ${chapter} ausgeliefert`, { skipCi: true });
      const note = pushFailed(cleared)
        ? ` — Liste ${PAGE_PENDING_FILE} nicht gepusht: ${cleared.detail}`
        : "";
      return {
        ok: true,
        text: completeText(chapter, mds, "über den Push"),
        pushDetail: `${first.detail}${note}`,
        commit: deployed,
      };
    }
    // Der Workflow baut, was beim Start auf dem Branch liegt — das ist der
    // Stand der Seite, nicht der des Aufräum-Commits danach.
    const dispatched = await headOf(ctx);
    const started = await d
      .dispatchDeploy(ctx.repoUrl, trigger.file, ctx.branch, ctx.token)
      .catch((err: unknown) => ({ ok: false, detail: String(err) }));
    await closePage(ctx, chapter);
    if (started.ok) {
      const cleared = await push(ctx, `worker: Seite ${chapter} ausgeliefert`, { skipCi: true });
      const note = pushFailed(cleared)
        ? ` — Liste ${PAGE_PENDING_FILE} nicht gepusht: ${cleared.detail}`
        : "";
      return {
        ok: true,
        text: completeText(chapter, mds, `workflow_dispatch: ${started.detail}`),
        pushDetail: `${first.detail}${note}`,
        commit: dispatched,
      };
    }
    // Der Start ging nicht (fehlende Berechtigung des Tokens, GitHub nicht
    // erreichbar): dann eben über einen Push, damit die Seite nicht liegen bleibt.
    const fallback = await push(ctx, `worker: Seite ${chapter} — Deploy`, { allowEmpty: true });
    if (pushFailed(fallback)) {
      return { ok: false, detail: `${started.detail}; Deploy-Push: ${fallback.detail}` };
    }
    return {
      ok: true,
      text: completeText(chapter, mds, `${started.detail} — stattdessen über einen Push ausgelöst`),
      pushDetail: first.detail,
      commit: await headOf(ctx),
    };
  }

  await closePage(ctx, chapter);
  const pushed = await push(ctx, commitMsg, { allowEmpty: true });
  if (pushFailed(pushed)) return { ok: false, detail: pushed.detail };
  return {
    ok: true,
    text: `${completeText(chapter, mds, "über den Push")} — ${noDispatchText(ctx.repoName, trigger)}`,
    pushDetail: pushed.detail,
    commit: await headOf(ctx),
  };
}

/**
 * Die volle Suite war am Ende der Seite rot: ALLE Requirements der Seite gehen
 * zurück nach ready/ — nicht nach failed/. Ihre Abnahmekriterien bleiben, wie
 * sie sind (abgehakt bleibt abgehakt); dazu kommt, was rot war, damit der
 * nächste Lauf nur das nacharbeitet. Der Code bleibt: was committet ist, geht
 * mit hinaus, nur Unfertiges in der Arbeitskopie wird verworfen.
 */
export async function requeuePage(
  ctx: PageCtx,
  chapter: string,
  mds: string[],
  reason: string,
  extraPlaces: string[] = [],
): Promise<string> {
  const { d } = ctx;
  await d.discardChanges(ctx.dir).catch(() => {});
  const back: string[] = [];
  for (const md of mds) {
    const target = `${readyDir(REQUIREMENTS_DIR)}/${md}`;
    const places = [
      ...extraPlaces.filter((p) => p.endsWith(`/${md}`)),
      `${inProgressDir(REQUIREMENTS_DIR)}/${md}`,
      `${doneDir(REQUIREMENTS_DIR)}/${md}`,
      target,
    ].filter((p, i, all) => all.indexOf(p) === i);
    let from: string | null = null;
    let content: string | null = null;
    for (const p of places) {
      content = await d.readRepoFile(ctx.dir, p).catch(() => null);
      if (content !== null) {
        from = p;
        break;
      }
    }
    if (from === null || content === null) continue;
    try {
      if (from !== target) await d.moveMd(ctx.dir, from, target);
      await d.writeRepoFile(ctx.dir, target, withRedSuiteNote(content, chapter, reason));
      back.push(md);
    } catch {
      /* best effort — der Verlauf nennt nur, was zurückkam */
    }
  }
  await writePending(ctx, withoutPage(await readPending(ctx), chapter)).catch(() => {});
  const pushed = await push(ctx, `worker: Seite ${chapter} — volle Suite rot, zurück nach ready/`, {
    skipCi: true,
  });
  const detail = pushFailed(pushed) ? `Push fehlgeschlagen: ${pushed.detail}` : pushed.detail;
  return ` — ${pageRedText(chapter, back)} (${detail})`;
}

/** Ein Claude-Lauf im Arbeitsverzeichnis des Repos (für den Nachweis). */
export type RunClaude = (prompt: string) => Promise<ClaudeOutcome>;

export type PageProven = {
  /** Für den Verlauf: je Requirement, was festgestellt wurde — oder "" ohne Nachweis. */
  text: string;
  proven: string[];
  failed: string[];
};

/**
 * req-075: Die ausgelieferte Seite in EINEM Lauf in dev nachweisen.
 *
 * Nachzuweisen sind die Requirements der Seite, deren .md noch in
 * in-progress/ liegt — dort wartet nur, was einen Nachweis braucht; alles
 * andere ist schon in done/. Antwortet dev nicht oder liefert es den Stand
 * der Seite nicht aus, gilt das für alle von ihnen. Sonst spielt ein Lauf die
 * Beispiele der Handbuchseite durch und urteilt je Requirement: was gelingt
 * (oder nur am Zugang scheitert), geht nach done/, was misslingt, nach
 * failed/ — nur dieses.
 */
export async function provePage(
  ctx: PageCtx,
  chapter: string,
  mds: string[],
  commit: string | null,
  claude: RunClaude,
): Promise<PageProven> {
  const { d } = ctx;
  const progress = inProgressDir(REQUIREMENTS_DIR);
  const items: ProofItem[] = [];
  for (const md of [...new Set(mds)].sort()) {
    const rel = `${progress}/${md}`;
    if ((await d.readRepoFile(ctx.dir, rel).catch(() => null)) !== null) items.push({ md, rel });
  }
  if (items.length === 0) return { text: "", proven: [], failed: [] };
  const all = items.map((i) => i.md);

  const devops = await d.readRepoFile(ctx.dir, DEVOPS_FILE).catch(() => null);
  const delivered = await d
    .workDelivered(ctx.dir, ctx.branch)
    .catch(() => ({ ok: true }) as const);
  const key = d.devProofKey();
  const secrets = key ? [ctx.token, key] : [ctx.token];
  let down: string | null = null;
  let deployed: DevCommitState = { state: "unbekannt" };
  let devUrl: string | null = null;
  if (!delivered.ok) {
    down = `${DEV_UNREACHABLE_MESSAGE}: ${OWN_STATE_NOT_DELIVERED_MESSAGE} — ${delivered.reason}`;
  } else {
    // req-080: erst die Voraussetzungen. Fehlt eine, beginnt der Nachweis gar
    // nicht — alle wartenden Requirements der Seite gelten als erbracht
    // ("ohne Zugang"), der Verlauf nennt jede fehlende Voraussetzung.
    const pre = await checkProofPrerequisites({
      devUrl: devUrlFrom(devops),
      devops,
      hasKey: key !== null,
      probeDev: (u) => d.probeDev(u),
      needsLogin: (u) => d.devNeedsLogin(u),
    });
    if (pre.state === "fehlt") {
      for (const { md, rel } of items) {
        await d.moveMd(ctx.dir, rel, `${doneDir(REQUIREMENTS_DIR)}/${md}`).catch(() => {});
      }
      const pushed = await push(ctx, `worker: Seite ${chapter} — Nachweis in dev nicht begonnen`, {
        skipCi: true,
      });
      const pushNote = pushFailed(pushed) ? ` (Push fehlgeschlagen: ${pushed.detail})` : "";
      return { text: `${pageProofSkippedText(chapter, all, pre.missing)}${pushNote}`, proven: all, failed: [] };
    }
    if (pre.state === "unerreichbar") {
      down = `${DEV_UNREACHABLE_MESSAGE}: ${pre.reason}`;
    } else {
      devUrl = pre.devUrl;
      // Sein Stand ist der des Sammel-Deploys der Seite (req-075, Constraints).
      deployed = await d
        .awaitDevCommit(devUrl, commit)
        .catch((): DevCommitState => ({ state: "unbekannt" }));
      if (deployed.state === "alt" && commit) down = oldStateFailedText(commit, deployed.running);
    }
  }

  let results: Map<string, DevProof>;
  if (down !== null || !devUrl) {
    results = new Map();
  } else {
    const page = await d.readRepoFile(ctx.dir, pagePath(chapter)).catch(() => null);
    const run = await claude(
      pageProofPrompt({
        chapter,
        pagePath: pagePath(chapter),
        items,
        examples: pageExamples(page),
        devUrl,
        commit,
        deployed,
        hasAccessKey: key !== null,
      }),
    ).catch((err: unknown): ClaudeOutcome => ({ ok: false, summary: String(err), report: "" }));
    results = run.ok
      ? parsePageProof(run.report, all)
      : new Map(
          all.map((md) => [
            md,
            { verdict: "misslungen" as const, findings: `Nachweis-Lauf fehlgeschlagen: ${run.summary}` },
          ]),
        );
  }

  // Der Nachweis ändert nichts am Code — was der Lauf trotzdem hinterließ, geht
  // nicht mit hinaus.
  await d.discardChanges(ctx.dir).catch(() => {});
  const proven: string[] = [];
  const failed: string[] = [];
  const lines: string[] = [];
  for (const { md, rel } of items) {
    const proof = results.get(md);
    const ok = down === null && proof !== undefined && proofCounts(proof);
    const target = ok ? `${doneDir(REQUIREMENTS_DIR)}/${md}` : `${failedDir(REQUIREMENTS_DIR)}/${md}`;
    await d.moveMd(ctx.dir, rel, target).catch(() => {});
    (ok ? proven : failed).push(md);
    if (proof) lines.push(pageProofLine(md, devProofText(proof, secrets)));
  }
  const pushed = await push(ctx, `worker: Seite ${chapter} — Nachweis in dev`, { skipCi: true });
  const pushNote = pushFailed(pushed) ? ` (Push fehlgeschlagen: ${pushed.detail})` : "";
  const head =
    down !== null
      ? pageDevDownText(chapter, all, down)
      : `Nachweis der Seite ${chapter} in einem Lauf: ${lines.join(" | ")}` +
        (deployed.state === "unbekannt" ? ` (${DEV_STATE_UNCONFIRMED_MESSAGE})` : "") +
        (failed.length > 0 ? ` — ${listLabels(failed)} nach failed/` : "");
  return { text: `${head}${pushNote}`, proven, failed };
}

/** Die Seite ausliefern und danach in dev nachweisen (req-074 + req-075). */
export async function deliverAndProve(
  ctx: PageCtx,
  chapter: string,
  mds: string[],
  commitMsg: string,
  claude: RunClaude,
): Promise<(Delivered & { ok: false }) | { ok: true; text: string; pushDetail: string; proof: PageProven }> {
  const delivered = await deliverPage(ctx, chapter, mds, commitMsg);
  if (!delivered.ok) return delivered;
  const proof = await provePage(ctx, chapter, mds, delivered.commit, claude);
  return {
    ok: true,
    text: proof.text ? `${delivered.text} — ${proof.text}` : delivered.text,
    pushDetail: delivered.pushDetail,
    proof,
  };
}

/**
 * Seiten, deren Requirements alle fertig sind, die aber nie ausgeliefert
 * wurden — weil ein Lauf zwischen Push und Deploy abbrach, oder weil das
 * letzte noch offene Requirement der Seite inzwischen in failed/ liegt.
 * Die erste solche Seite wird jetzt geprüft und ausgeliefert; null, wenn es
 * keine gibt.
 */
export async function finishLeftoverPage(
  ctx: PageCtx,
  gate: () => Promise<TestGateResult>,
  claude: RunClaude,
): Promise<StepDecision | null> {
  const pending = await readPending(ctx);
  for (const chapter of Object.keys(pending).sort()) {
    const mds = pending[chapter];
    if ((await openOfPage(ctx, chapter)).length > 0) continue;
    const last = mds[mds.length - 1] ?? null;
    const result = await gate();
    if (result.status === "red") {
      const back = await requeuePage(ctx, chapter, mds, result.reason);
      return { kind: "error", message: `${GATE_RED_MESSAGE}: ${result.reason}${back}`, md: last };
    }
    if (!gateLetsThrough(result)) {
      return {
        kind: "error",
        message: `${NOT_RUNNABLE_MESSAGE} (${ctx.repoName}): ${result.reason} — Seite ${chapter} nicht ausgeliefert`,
        md: last,
      };
    }
    const delivered = await deliverAndProve(
      ctx,
      chapter,
      mds,
      `worker: Seite ${chapter} ausliefern`,
      claude,
    );
    if (!delivered.ok) {
      return {
        kind: "error",
        message: `Push fehlgeschlagen (${ctx.repoName}): ${delivered.detail} — Seite ${chapter} nicht ausgeliefert`,
        md: last,
      };
    }
    return {
      kind: delivered.proof.failed.length > 0 ? "error" : "success",
      message: `${delivered.text} — ${delivered.pushDetail}${testGateNote(result)}`,
      md: last,
    };
  }
  return null;
}
