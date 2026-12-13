import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { run, commitAndPush, changedFiles, NO_CHANGES_DETAIL, SKIP_CI_TOKEN } from "./workspace";

// req-074: Ein Requirement einer Handbuchseite wird gepusht, ohne einen Deploy
// auszulösen. GitHub liest dafür NUR die Nachricht des obersten Commits eines
// Pushs — trägt sie `[skip ci]`, startet kein Workflow. Liegen oben Etappen
// von Claude, braucht es einen Commit darüber, der es trägt.

const TOKEN = "ghp_req074req074req074req074req074req074";

describe("Push ohne Deploy (req-074, real git)", () => {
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
  const serverHead = () => git(origin, "log", "-1", "--format=%s", "dev");

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "req-074-"));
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

  it("AC1: der oberste Commit auf dev trägt [skip ci]", async () => {
    await write("lib/a.ts");
    const res = await commitAndPush(work, "worker: req-201 abgearbeitet", TOKEN, { branch: "dev", skipCi: true });
    expect(res.pushed).toBe(true);
    expect(await serverHead()).toBe(`worker: req-201 abgearbeitet ${SKIP_CI_TOKEN}`);
  });

  it("AC1: liegen oben nur Claudes Etappen, kommt ein leerer Commit mit [skip ci] darüber", async () => {
    await write("lib/a.ts");
    await git(work, "add", "-A");
    await git(work, "commit", "-qm", "req-201: Etappe");
    const res = await commitAndPush(work, "worker: req-201 abgearbeitet", TOKEN, { branch: "dev", skipCi: true });
    expect(res.pushed).toBe(true);
    expect(await serverHead()).toContain(SKIP_CI_TOKEN);
    expect(await git(origin, "log", "--format=%s", "dev")).toContain("req-201: Etappe");
  });

  it("ohne Änderung und ohne Ungepushtes entsteht nichts", async () => {
    const res = await commitAndPush(work, "worker: x", TOKEN, { branch: "dev", skipCi: true });
    expect(res).toEqual({ pushed: false, detail: NO_CHANGES_DETAIL });
  });

  it("AC11: allowEmpty macht den Push selbst zum Auslöser — auch ohne Änderung", async () => {
    const res = await commitAndPush(work, "worker: Seite bestellen — Deploy", TOKEN, { branch: "dev", allowEmpty: true });
    expect(res.pushed).toBe(true);
    expect(await serverHead()).toBe("worker: Seite bestellen — Deploy");
  });

  it("AC2: changedFiles nennt Committetes, Geändertes und Neues seit dem Stand vor dem Lauf", async () => {
    const base = await git(work, "rev-parse", "HEAD");
    await write("lib/committed.ts");
    await git(work, "add", "-A");
    await git(work, "commit", "-qm", "Etappe");
    await write("README.md", "geändert\n");
    await write("lib/neu.ts");
    expect(await changedFiles(work, base)).toEqual(["README.md", "lib/committed.ts", "lib/neu.ts"]);
  });
});
