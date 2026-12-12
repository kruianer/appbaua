import type { ExecuteDeps, StepDecision } from "./execute-step";
import { NO_CHANGES_DETAIL } from "./workspace";
import {
  REQUIREMENTS_DIR,
  doneDir,
  inProgressDir,
  readyDir,
} from "./task-source";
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

/** Die Liste der fertigen, noch nicht ausgelieferten Requirements dieses Repos. */
export async function readPending(ctx: PageCtx): Promise<PagePending> {
  return parsePending(await ctx.d.readRepoFile(ctx.dir, PAGE_PENDING_FILE).catch(() => null));
}

export async function writePending(ctx: PageCtx, pending: PagePending): Promise<void> {
  await ctx.d.writeRepoFile(ctx.dir, PAGE_PENDING_FILE, serializePending(pending));
}

/**
 * Die Requirements der Seite, die noch warten — in ready/ oder in-progress/,
 * außer `except` (dem, das gerade gebaut wird).
 */
export async function openOfPage(
  ctx: PageCtx,
  chapter: string,
  except: string | null = null,
): Promise<string[]> {
  const open: string[] = [];
  for (const folder of [readyDir(REQUIREMENTS_DIR), inProgressDir(REQUIREMENTS_DIR)]) {
    const files = await ctx.d.listReady(ctx.dir, folder).catch(() => [] as string[]);
    for (const f of files) {
      if (!f.toLowerCase().endsWith(".md") || f === except || open.includes(f)) continue;
      const content = await ctx.d.readRepoFile(ctx.dir, `${folder}/${f}`).catch(() => null);
      if (guideOfRequirement(content) === chapter) open.push(f);
    }
  }
  return open.sort();
}

export type Delivered =
  | { ok: true; text: string; pushDetail: string }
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
    const started = await d
      .dispatchDeploy(ctx.repoUrl, trigger.file, ctx.branch, ctx.token)
      .catch((err: unknown) => ({ ok: false, detail: String(err) }));
    await writePending(ctx, withoutPage(await readPending(ctx), chapter));
    if (started.ok) {
      const cleared = await push(ctx, `worker: Seite ${chapter} ausgeliefert`, { skipCi: true });
      const note = pushFailed(cleared)
        ? ` — Liste ${PAGE_PENDING_FILE} nicht gepusht: ${cleared.detail}`
        : "";
      return {
        ok: true,
        text: completeText(chapter, mds, `workflow_dispatch: ${started.detail}`),
        pushDetail: `${first.detail}${note}`,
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
    };
  }

  await writePending(ctx, withoutPage(await readPending(ctx), chapter));
  const pushed = await push(ctx, commitMsg, { allowEmpty: true });
  if (pushFailed(pushed)) return { ok: false, detail: pushed.detail };
  return {
    ok: true,
    text: `${completeText(chapter, mds, "über den Push")} — ${noDispatchText(ctx.repoName, trigger)}`,
    pushDetail: pushed.detail,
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
    const delivered = await deliverPage(ctx, chapter, mds, `worker: Seite ${chapter} ausliefern`);
    if (!delivered.ok) {
      return {
        kind: "error",
        message: `Push fehlgeschlagen (${ctx.repoName}): ${delivered.detail} — Seite ${chapter} nicht ausgeliefert`,
        md: last,
      };
    }
    return {
      kind: "success",
      message: `${delivered.text} — ${delivered.pushDetail}${testGateNote(result)}`,
      md: last,
    };
  }
  return null;
}
