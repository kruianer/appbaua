import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { branchTips, bringWorkHome, workDelivered, RESCUE_BRANCH_PREFIX } from "./workspace";

// bug-051: Mitdenkas req-051 war fertig — aber auf dem Branch `req-051-wip` in
// einem Worktree. Der Worker pusht nur den Arbeits-Branch; dev bekam den Code
// nie, der Nachweis prüfte einen Stand ohne die Arbeit, und das Paket landete
// in failed/. Diese Tests laufen gegen echtes git: genau die Grenze, an der
// es schiefging.

let root: string;
let origin: string;
let work: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

async function commitFile(cwd: string, file: string, content: string, msg: string) {
  await fs.mkdir(path.dirname(path.join(cwd, file)), { recursive: true });
  await fs.writeFile(path.join(cwd, file), content);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", msg);
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "bug051-"));
  origin = path.join(root, "origin.git");
  work = path.join(root, "work");
  git(root, "init", "-q", "--bare", origin);
  git(root, "clone", "-q", origin, work);
  git(work, "config", "user.email", "worker@test");
  git(work, "config", "user.name", "worker");
  git(work, "checkout", "-q", "-b", "dev");
  await commitFile(work, "README.md", "start\n", "start");
  await commitFile(work, "delivery/requirements/ready/req-051.md", "# req\n", "req");
  git(work, "push", "-q", "origin", "dev");
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const log = (ref = "dev") => git(work, "log", "--format=%s", ref);

describe("bringWorkHome (bug-051)", () => {
  it("Repro: Arbeit aus einem Worktree auf eigenem Branch landet auf dev", async () => {
    const before = await branchTips(work);
    // Der Lauf übernimmt die .md (uncommittet), arbeitet dann aber daneben.
    await fs.mkdir(path.join(work, "delivery/requirements/in-progress"), { recursive: true });
    await fs.rename(
      path.join(work, "delivery/requirements/ready/req-051.md"),
      path.join(work, "delivery/requirements/in-progress/req-051.md"),
    );
    const wt = path.join(root, "wt");
    git(work, "worktree", "add", "-q", "-b", "req-051-wip", wt);
    await commitFile(wt, "lib/tidy.ts", "export const tidy = 1;\n", "req-051: tidy");

    const home = await bringWorkHome(work, "dev", before, "tok");

    expect(home.stranded).toEqual([]);
    expect(home.notes.join(" ")).toContain("req-051-wip");
    expect(git(work, "rev-parse", "--abbrev-ref", "HEAD")).toBe("dev");
    expect(log()).toContain("req-051: tidy");
    expect(await fs.readFile(path.join(work, "lib/tidy.ts"), "utf8")).toContain("tidy");
    // Die Übernahme der .md ist mitgekommen, nicht verloren.
    await expect(
      fs.readFile(path.join(work, "delivery/requirements/in-progress/req-051.md"), "utf8"),
    ).resolves.toContain("# req");
  });

  it("Repro: ein Lauf, der in der Arbeitskopie auf einen eigenen Branch gewechselt ist, kommt auf dev zurück", async () => {
    const before = await branchTips(work);
    git(work, "checkout", "-q", "-b", "req-051-wip");
    await commitFile(work, "lib/tidy.ts", "export const tidy = 1;\n", "req-051: tidy");
    await fs.writeFile(path.join(work, "lib/rest.ts"), "offen\n");

    const home = await bringWorkHome(work, "dev", before, "tok");

    expect(home.stranded).toEqual([]);
    expect(home.notes.join(" ")).toContain("auf req-051-wip gearbeitet statt auf dev");
    expect(git(work, "rev-parse", "--abbrev-ref", "HEAD")).toBe("dev");
    expect(log()).toContain("req-051: tidy");
    // Auch Uncommittetes vom Neben-Branch geht nicht verloren.
    expect(await fs.readFile(path.join(work, "lib/rest.ts"), "utf8")).toBe("offen\n");
  });

  it("blieb der Lauf auf dev, passiert nichts und der Verlauf sagt nichts", async () => {
    const before = await branchTips(work);
    await commitFile(work, "lib/tidy.ts", "x\n", "req-051: tidy");
    const head = git(work, "rev-parse", "HEAD");

    const home = await bringWorkHome(work, "dev", before, "tok");

    expect(home).toEqual({ notes: [], stranded: [] });
    expect(git(work, "rev-parse", "HEAD")).toBe(head);
  });

  it("alte Branches eines früheren Laufs und gesicherte Branches werden nicht gemergt", async () => {
    git(work, "branch", "alt");
    git(work, "checkout", "-q", "alt");
    await commitFile(work, "alt.txt", "alt\n", "alter Stand");
    git(work, "checkout", "-q", "-b", `${RESCUE_BRANCH_PREFIX}/dev-x`);
    await commitFile(work, "gesichert.txt", "g\n", "gesichert");
    git(work, "checkout", "-q", "dev");
    const before = await branchTips(work);
    // Erst NACH dem Merken weitergezogen: das zählt — aber gesicherte nie.
    git(work, "checkout", "-q", `${RESCUE_BRANCH_PREFIX}/dev-x`);
    await commitFile(work, "gesichert2.txt", "g\n", "gesichert 2");
    git(work, "checkout", "-q", "dev");

    const home = await bringWorkHome(work, "dev", before, "tok");

    expect(home).toEqual({ notes: [], stranded: [] });
    expect(log()).not.toContain("alter Stand");
    expect(log()).not.toContain("gesichert");
  });

  it("ohne gemerkte Stände wird nur der ausgecheckte Branch zurückgeholt", async () => {
    git(work, "branch", "alt");
    git(work, "checkout", "-q", "alt");
    await commitFile(work, "alt.txt", "alt\n", "alter Stand");
    git(work, "checkout", "-q", "dev");

    const home = await bringWorkHome(work, "dev", null, "tok");

    expect(home).toEqual({ notes: [], stranded: [] });
    expect(log()).not.toContain("alter Stand");
  });

  it("passt die Arbeit nicht konfliktfrei, bleibt der Branch stehen, wird gesichert und genannt", async () => {
    const before = await branchTips(work);
    const wt = path.join(root, "wt");
    git(work, "worktree", "add", "-q", "-b", "req-051-wip", wt);
    await commitFile(wt, "README.md", "aus dem Worktree\n", "req-051: readme");
    await commitFile(work, "README.md", "auf dev\n", "dev: readme");

    const home = await bringWorkHome(work, "dev", before, "tok");

    expect(home.stranded).toEqual(["req-051-wip"]);
    expect(home.notes.join(" ")).toContain("auf dem Server gesichert");
    expect(git(origin, "branch", "--list", "req-051-wip")).toContain("req-051-wip");
    // Kein halber Merge bleibt stehen.
    expect(git(work, "status", "--porcelain")).toBe("");
    expect(log()).not.toContain("req-051: readme");
  });

  it("ein Verzeichnis ohne git ist kein Fehler, nur nichts zu tun", async () => {
    const home = await bringWorkHome(path.join(root, "gibts-nicht"), "dev", null, "tok");
    expect(home).toEqual({ notes: [], stranded: [] });
    expect(await branchTips(path.join(root, "gibts-nicht"))).toBeNull();
  });
});

describe("workDelivered (bug-051)", () => {
  it("auf dev und gepusht: ausgeliefert", async () => {
    expect(await workDelivered(work, "dev")).toEqual({ ok: true });
  });

  it("Repro: steht die Arbeitskopie auf einem anderen Branch, liefert der Push dev die Arbeit nicht", async () => {
    git(work, "checkout", "-q", "-b", "req-051-wip");
    const r = await workDelivered(work, "dev");
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error("ok");
    expect(r.reason).toContain("req-051-wip");
  });

  it("ein ungepushter Commit auf dev ist nicht ausgeliefert", async () => {
    await commitFile(work, "lib/x.ts", "x\n", "lokal");
    const r = await workDelivered(work, "dev");
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error("ok");
    expect(r.reason).toContain("origin/dev");
  });

  it("kann git nichts sagen, entscheidet wie bisher dev", async () => {
    expect(await workDelivered(path.join(root, "gibts-nicht"), "dev")).toEqual({ ok: true });
  });
});
