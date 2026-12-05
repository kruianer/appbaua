import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { run, strandedOnDefaultBranch } from "./workspace";
import { strandedMds, reportedTodayForRepo } from "./task-source";
import type { RunLogEntry } from "./run-log";

// bug-044: Ein Paket, das in ready/ des STANDARD-Branches liegt (main), der
// Arbeits-Branch des Workers (dev) aber gar nicht kennt, sieht der Worker nie —
// er liest ready/ nur auf dev. Bisher endete das in einem stillen "nichts zu
// tun". Erledigte Pakete, die auf main nur noch auf die Beförderung warten,
// sind dagegen kein Fall: dev kennt sie (in done/), sie dürfen still bleiben.

describe("strandedMds (bug-044)", () => {
  it("names a .md from the default branch's ready/ the working branch knows nowhere", () => {
    expect(
      strandedMds(
        ["req-070-neu.md", ".gitkeep"],
        ["delivery/requirements/done/req-001-alt.md", "delivery/requirements/ready/.gitkeep"],
      ),
    ).toEqual(["req-070-neu.md"]);
  });

  it("stays quiet for a package dev already worked off — main only lags behind", () => {
    expect(
      strandedMds(
        ["req-052-weiteres-geraet-per-qr-code.md"],
        ["delivery/requirements/done/req-052-weiteres-geraet-per-qr-code.md"],
      ),
    ).toEqual([]);
  });

  it("stays quiet for a package dev has in any other folder (failed/, in-progress/, draft/)", () => {
    expect(
      strandedMds(
        ["a.md", "b.md", "c.md"],
        [
          "delivery/requirements/failed/a.md",
          "delivery/requirements/in-progress/b.md",
          "delivery/requirements/draft/c.md",
        ],
      ),
    ).toEqual([]);
  });
});

describe("reportedTodayForRepo (bug-044)", () => {
  const now = new Date("2026-12-05T10:00:00");
  const entry = (over: Partial<RunLogEntry>): RunLogEntry => ({
    id: 1,
    startedAt: "2026-12-05T08:00:00",
    endedAt: "2026-12-05T08:00:00",
    repo: "Knipsa",
    taskType: "Requirements",
    status: "error",
    message: "Paket nur auf main (Knipsa): x",
    md: null,
    ...over,
  });

  it("finds today's note for the same repo and task type", () => {
    expect(
      reportedTodayForRepo([entry({})], "Knipsa", "Requirements", "Paket nur auf main", now),
    ).toBe(true);
  });

  it("ignores yesterday's note, another repo, another task type, another message", () => {
    const entries = [
      entry({ startedAt: "2026-12-04T23:00:00" }),
      entry({ repo: "Uftischa" }),
      entry({ taskType: "Bugs" }),
      entry({ message: "Claude-Lauf: kaputt" }),
    ];
    expect(
      reportedTodayForRepo(entries, "Knipsa", "Requirements", "Paket nur auf main", now),
    ).toBe(false);
  });
});

describe("strandedOnDefaultBranch (bug-044, real git)", () => {
  let root: string;
  let origin: string;
  let work: string;

  const git = async (cwd: string, ...args: string[]) => {
    const res = await run("git", args, { cwd });
    if (!res.ok) throw new Error(`git ${args.join(" ")}: ${res.stderr}`);
    return res.stdout;
  };
  const write = async (dir: string, rel: string, text = "x\n") => {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), text);
  };
  const commitAll = async (dir: string, msg: string) => {
    await git(dir, "add", "-A");
    await git(dir, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", msg);
  };

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "bug-044-"));
    const seed = path.join(root, "seed");
    origin = path.join(root, "origin.git");
    work = path.join(root, "work");
    await fs.mkdir(seed);
    await git(seed, "init", "-q", "-b", "main");
    await write(seed, "delivery/requirements/ready/.gitkeep", "");
    await commitAll(seed, "start");
    await git(root, "clone", "-q", "--bare", seed, origin);
    // dev zieht davon: der Worker hat dort schon etwas erledigt
    await git(seed, "checkout", "-q", "-b", "dev");
    await write(seed, "delivery/requirements/done/req-052-erledigt.md");
    await commitAll(seed, "worker: req-052 abgearbeitet");
    await git(seed, "push", "-q", origin, "dev");
    // main bekommt ein neues Paket, das dev nicht hat, und die alte Kopie
    // eines erledigten Pakets (Beförderung steht noch aus)
    await git(seed, "checkout", "-q", "main");
    await write(seed, "delivery/requirements/ready/req-052-erledigt.md");
    await write(seed, "delivery/requirements/ready/req-070-nur-auf-main.md");
    await commitAll(seed, "Betreiber: req-070 ready");
    await git(seed, "push", "-q", origin, "main");

    await git(root, "clone", "-q", origin, work);
    await git(work, "checkout", "-q", "-B", "dev", "origin/dev");
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("names the package that waits only on main, not the one dev already finished", async () => {
    const found = await strandedOnDefaultBranch(work, "dev", "delivery/requirements");
    expect(found).toEqual({ branch: "main", mds: ["req-070-nur-auf-main.md"] });
  });

  it("finds nothing when the worker already works on the default branch", async () => {
    await git(work, "checkout", "-q", "main");
    expect(await strandedOnDefaultBranch(work, "main", "delivery/requirements")).toBeNull();
  });

  it("finds nothing — and never throws — when the folder is no git working copy", async () => {
    expect(
      await strandedOnDefaultBranch(path.join(root, "gibt-es-nicht"), "dev", "delivery/requirements"),
    ).toBeNull();
  });
});
