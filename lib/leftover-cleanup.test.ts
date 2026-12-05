import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  run,
  repoDir,
  remoteUrl,
  prepareRepoOnConvention,
  prepareRepoOnDevOrDefault,
  describeDiscarded,
  parsePorcelainZ,
} from "./workspace";

// bug-047: Ein Lauf, der abbricht, während Claude eine Datei geändert hat,
// lässt die Änderung in der Arbeitskopie liegen. Bisher scheiterte danach JEDER
// Lauf des Repos am `checkout dev` ("Your local changes … would be overwritten").
// Mit echtem git nachgestellt: die https-Adresse des Remotes wird im runImpl auf
// ein lokales Bare-Repo umgebogen, sonst läuft alles wie im Betrieb.

const NORMALIZED = "github.com/acme/mitdenka";
const PAT = "ghp_testtoken";

let tmp: string;
let bare: string;
let root: string;

const g = async (cwd: string, ...args: string[]) => {
  const res = await run("git", args, { cwd });
  if (!res.ok) throw new Error(`git ${args.join(" ")}: ${res.stderr}`);
  return res.stdout;
};

/** run, nur dass die GitHub-URL auf das lokale Bare-Repo zeigt. */
const localRun: typeof run = (cmd, args, opts) =>
  run(
    cmd,
    args.map((a) => (a === remoteUrl(NORMALIZED) ? bare : a)),
    opts,
  );

const deps = () => ({
  runImpl: localRun,
  root,
  readFileImpl: async () => null,
});

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "bug047-"));
  bare = path.join(tmp, "remote.git");
  root = path.join(tmp, "work");
  const seed = path.join(tmp, "seed");
  await fs.mkdir(seed);
  await run("git", ["init", "--bare", "-b", "main", bare]);
  await g(seed, "init", "-b", "main");
  await g(seed, "config", "user.email", "t@t");
  await g(seed, "config", "user.name", "t");
  await fs.mkdir(path.join(seed, "tests"));
  await fs.writeFile(path.join(seed, "tests/plugins-tidy.test.ts"), "// main\n");
  await g(seed, "add", "-A");
  await g(seed, "commit", "-m", "init");
  await g(seed, "remote", "add", "origin", bare);
  await g(seed, "push", "origin", "main");
  // dev weicht in genau der Datei ab, die der abgebrochene Lauf angefasst hat —
  // nur dann verweigert git den Wechsel.
  await g(seed, "checkout", "-b", "dev");
  await fs.writeFile(path.join(seed, "tests/plugins-tidy.test.ts"), "// dev\n");
  await g(seed, "commit", "-am", "dev");
  await g(seed, "push", "origin", "dev");
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

/** Erster Lauf klont, dann "bricht er ab": halbfertige Änderungen bleiben liegen. */
async function abortedRunLeftovers(onBranch: string): Promise<string> {
  const { dir } = await prepareRepoOnConvention(NORMALIZED, PAT, deps());
  await g(dir, "checkout", onBranch);
  await fs.writeFile(
    path.join(dir, "tests/plugins-tidy.test.ts"),
    "// 214 halbfertige Zeilen\n",
  );
  await fs.writeFile(path.join(dir, "neu.txt"), "liegengeblieben\n");
  return dir;
}

describe("Aufräumen vor dem Vorbereiten (bug-047)", () => {
  it("eine liegengebliebene Änderung blockiert den nächsten Lauf nicht mehr", async () => {
    const dir = await abortedRunLeftovers("main");

    const prepared = await prepareRepoOnConvention(NORMALIZED, PAT, deps());

    expect(prepared.dir).toBe(dir);
    expect(prepared.branch).toBe("dev");
    expect(
      await fs.readFile(path.join(dir, "tests/plugins-tidy.test.ts"), "utf8"),
    ).toBe("// dev\n");
    await expect(fs.stat(path.join(dir, "neu.txt"))).rejects.toThrow();
    expect((await g(dir, "status", "--porcelain")).trim()).toBe("");
  });

  it("nennt, was verworfen wurde", async () => {
    await abortedRunLeftovers("main");

    const prepared = await prepareRepoOnConvention(NORMALIZED, PAT, deps());

    expect(prepared.discarded).toEqual(
      expect.arrayContaining(["tests/plugins-tidy.test.ts", "neu.txt"]),
    );
    expect(prepared.discarded).toHaveLength(2);
  });

  it("ohne Liegengebliebenes wird nichts gemeldet", async () => {
    await prepareRepoOnConvention(NORMALIZED, PAT, deps());
    const again = await prepareRepoOnConvention(NORMALIZED, PAT, deps());
    expect(again.discarded ?? []).toEqual([]);
  });

  it("gilt auch für den Rollout-Checkout (dev oder Default)", async () => {
    await abortedRunLeftovers("main");
    const prepared = await prepareRepoOnDevOrDefault(NORMALIZED, PAT, {
      runImpl: localRun,
      root,
    });
    expect(prepared.branch).toBe("dev");
    expect(prepared.discarded).toHaveLength(2);
  });

  it("der Chat behält seine Arbeit (bug-040): keepLocalWork räumt nichts weg", async () => {
    const dir = await abortedRunLeftovers("dev");
    const prepared = await prepareRepoOnConvention(NORMALIZED, PAT, {
      ...deps(),
      keepLocalWork: true,
    });
    expect(prepared.discarded ?? []).toEqual([]);
    expect(
      await fs.readFile(path.join(dir, "tests/plugins-tidy.test.ts"), "utf8"),
    ).toBe("// 214 halbfertige Zeilen\n");
  });
});

describe("describeDiscarded (bug-047)", () => {
  it("ist leer, wenn nichts verworfen wurde", () => {
    expect(describeDiscarded([])).toBe("");
  });

  it("nennt die Dateien", () => {
    expect(describeDiscarded(["a.ts", "b.md"])).toBe(
      "Liegengebliebenes eines abgebrochenen Laufs verworfen: a.ts, b.md",
    );
  });

  it("kürzt lange Listen", () => {
    const many = Array.from({ length: 15 }, (_, i) => `f${i}.ts`);
    const text = describeDiscarded(many);
    expect(text).toContain("f0.ts");
    expect(text).toContain("f9.ts");
    expect(text).not.toContain("f10.ts");
    expect(text).toContain("und 5 weitere");
  });
});

describe("parsePorcelainZ (bug-047)", () => {
  it("liest geänderte, neue und umbenannte Pfade", () => {
    expect(
      parsePorcelainZ(" M a.ts\0?? neu dir/b.md\0R  ziel.ts\0quelle.ts\0"),
    ).toEqual(["a.ts", "neu dir/b.md", "ziel.ts"]);
  });

  it("ist leer bei sauberer Arbeitskopie", () => {
    expect(parsePorcelainZ("")).toEqual([]);
  });
});
