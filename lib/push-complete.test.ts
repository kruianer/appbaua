import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  run,
  commitAndPush,
  pushStages,
  missingOnServer,
  commitCountText,
  MISSING_ON_SERVER_MESSAGE,
  type RunOptions,
  type RunResult,
} from "./workspace";

// bug-053: Der Lauf an bug-052 committete den Code-Fix und danach die
// Release-Info. Auf dev kam nur die Release-Info an — der Code-Commit war kein
// Vorfahr des gepushten Stands. Der Verlauf meldete trotzdem "auf dev gepusht"
// und Erfolg. Ein gelungener `git push` heißt eben nicht, dass alle Commits
// des Laufs auf dem Server sind: geprüft wird jetzt am Branch, nicht an Dateien.

const TOKEN = "ghp_bug053bug053bug053bug053bug053bug053";

describe("Push meldet Erfolg nur, wenn alle Commits auf dem Server sind (bug-053, real git)", () => {
  let root: string;
  let origin: string;
  let work: string;

  const git = async (cwd: string, ...args: string[]) => {
    const res = await run("git", args, { cwd });
    if (!res.ok) throw new Error(`git ${args.join(" ")}: ${res.stderr}`);
    return res.stdout.trim();
  };
  const write = async (rel: string, text = "x\n") => {
    await fs.mkdir(path.dirname(path.join(work, rel)), { recursive: true });
    await fs.writeFile(path.join(work, rel), text);
  };
  const commit = async (msg: string) => {
    await git(work, "add", "-A");
    await git(work, "commit", "-qm", msg);
    return git(work, "rev-parse", "--short", "HEAD");
  };
  const onServer = async (sha: string) =>
    (await run("git", ["merge-base", "--is-ancestor", sha, "dev"], { cwd: origin })).ok;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "bug-053-"));
    const seed = path.join(root, "seed");
    origin = path.join(root, "origin.git");
    work = path.join(root, "work");
    await fs.mkdir(seed);
    await git(seed, "init", "-q", "-b", "dev");
    await fs.writeFile(path.join(seed, "README.md"), "start\n");
    await git(seed, "add", "-A");
    await git(seed, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "start");
    await git(root, "clone", "-q", "--bare", seed, origin);
    await git(root, "clone", "-q", origin, work);
    await git(work, "config", "user.email", "worker@test");
    await git(work, "config", "user.name", "worker");
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("Repro: ein Code-Commit, der nicht im gepushten Stand liegt, ist ein Fehlschlag mit Nennung", async () => {
    // Der Code-Commit liegt in der Arbeitskopie, aber nicht auf dem Branch,
    // der gepusht wird — genau das Bild aus dem Reflog vom 06.12.
    await git(work, "checkout", "-q", "--detach");
    await write("lib/fix.ts", "export const fix = 1;\n");
    const code = await commit("bug-052: ein erfolgreicher Lauf legt das Paket nach done/");
    // HEAD trägt den Code; die Release-Info kommt per commitAndPush dazu.
    await write("delivery/release-info/x.md", "info\n");
    const res = await commitAndPush(work, "worker: bug-052 abgearbeitet", TOKEN);

    expect(res.pushed).toBe(false);
    expect(res.detail).toContain(MISSING_ON_SERVER_MESSAGE);
    expect(res.detail).toContain(code);
    expect(res.detail).not.toContain("gepusht");
    expect(await onServer(code)).toBe(false);
  });

  it("alles angekommen: Erfolg, und der Verlauf nennt die Zahl der gepushten Commits", async () => {
    await write("lib/fix.ts", "export const fix = 1;\n");
    const code = await commit("bug-052: Fix");
    await write("delivery/release-info/x.md", "info\n");
    const res = await commitAndPush(work, "worker: bug-052 abgearbeitet", TOKEN);

    expect(res.pushed).toBe(true);
    expect(res.detail).toBe("auf dev gepusht (2 Commits)");
    expect(await onServer(code)).toBe(true);
    expect(await missingOnServer(run, work, "dev", TOKEN)).toEqual([]);
  });

  it("pushStages meldet nichts als gesichert, was der Server nicht hat", async () => {
    await git(work, "checkout", "-q", "--detach");
    await write("lib/etappe.ts", "1\n");
    const stage = await commit("Etappe 1");

    const res = await pushStages(work, "dev", TOKEN);

    expect(res.pushed).toBe(0);
    expect(res.detail).toContain(stage);
    expect(res.detail).toContain(MISSING_ON_SERVER_MESSAGE);
  });

  it("die Meldung trägt keinen Token", async () => {
    await git(work, "checkout", "-q", "--detach");
    await write("a.txt");
    await commit("a");
    const res = await commitAndPush(work, "worker: x", TOKEN);
    expect(res.detail).not.toContain(TOKEN);
  });
});

describe("missingOnServer (bug-053, gefälschtes git)", () => {
  type Call = { args: string[]; opts: RunOptions };
  const fake = (answer: (args: string[]) => Partial<RunResult> | undefined) => {
    const calls: Call[] = [];
    const runImpl = async (_c: string, args: string[], opts: RunOptions = {}) => {
      calls.push({ args, opts });
      return { ok: true, code: 0, stdout: "", stderr: "", ...(answer(args) ?? {}) } as RunResult;
    };
    return { runImpl, calls };
  };

  it("prüft gegen den Stand, den der Server meldet, mit Zugang aber ohne Token im Argument", async () => {
    const sha = "a".repeat(40);
    const { runImpl, calls } = fake((args) =>
      args[0] === "ls-remote"
        ? { stdout: `${sha}\trefs/heads/dev\n` }
        : args[0] === "log"
          ? { stdout: "fca3f3a bug-052: Fix\n" }
          : undefined,
    );
    const missing = await missingOnServer(runImpl, "/x", "dev", TOKEN);
    expect(missing).toEqual([{ sha: "fca3f3a", subject: "bug-052: Fix" }]);
    const log = calls.find((c) => c.args[0] === "log");
    expect(log?.args).toEqual(["log", "--format=%h %s", "HEAD", "refs/heads/dev", "--not", sha]);
    const ls = calls.find((c) => c.args[0] === "ls-remote");
    expect(ls?.opts.env?.GIT_CONFIG_VALUE_0).toBeTruthy();
    for (const c of calls) for (const a of c.args) expect(a).not.toContain(TOKEN);
  });

  it("kennt git den Server-Stand nicht, zählt origin/<branch>", async () => {
    const { runImpl, calls } = fake((args) =>
      args[0] === "ls-remote"
        ? { ok: false, code: 128, stderr: "unable to access" }
        : undefined,
    );
    expect(await missingOnServer(runImpl, "/x", "dev", TOKEN)).toEqual([]);
    expect(calls.find((c) => c.args[0] === "log")?.args.at(-1)).toBe("refs/remotes/origin/dev");
  });

  it("kann git gar nichts sagen, gilt: nichts fehlt — und es wird nie geworfen", async () => {
    const { runImpl } = fake(() => ({ ok: false, code: 128 }));
    expect(await missingOnServer(runImpl, "/x", "dev", TOKEN)).toEqual([]);
    const boom = async () => {
      throw new Error("spawn");
    };
    expect(await missingOnServer(boom, "/x", "dev", TOKEN)).toEqual([]);
  });

  it("commitCountText: Einzahl und Mehrzahl", () => {
    expect(commitCountText(1)).toBe("1 Commit");
    expect(commitCountText(3)).toBe("3 Commits");
  });
});
