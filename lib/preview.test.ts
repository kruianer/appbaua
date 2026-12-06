import { describe, it, expect, vi } from "vitest";
import { buildPreview, type PreviewDeps } from "./preview";
import { defaultTaskTypes, emptySchedule, type TaskType } from "./task-types";
import type { Repo } from "./repos";

const WED_18 = new Date(2026, 6, 22, 18, 0, 0);

const repo = (over: Partial<Repo> = {}): Repo => ({
  id: "r1",
  name: "appbaua",
  url: "github.com/kruianer/appbaua",
  active: true,
  model: "sonnet",
  monitored: false,
  ...over,
});

function deps(over: Partial<PreviewDeps> = {}): PreviewDeps {
  return {
    prepareRepo: vi.fn(async () => ({ dir: "/work/appbaua" })),
    listReady: vi.fn(async () => []),
    workDir: vi.fn((_url: string) => "/work/appbaua"),
    ...over,
  };
}

describe("buildPreview (req-022)", () => {
  it("AC: a file-driven type shows every waiting file, oldest first (bug-025)", async () => {
    const [bug] = defaultTaskTypes();
    const d = deps({
      listReady: vi.fn(async (_dir, rel) =>
        rel.endsWith("/ready") ? ["bug-003.md", "bug-001.md"] : [],
      ),
    });
    const rows = await buildPreview([repo()], [bug], WED_18, "tok", d);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.mdName)).toEqual(["bug-001.md", "bug-003.md"]);
    expect(rows[0]).toMatchObject({ repo: "appbaua", taskType: "Bugs" });
  });

  it("AC: a file-driven type with nothing waiting produces NO row", async () => {
    const [bug] = defaultTaskTypes();
    const rows = await buildPreview([repo()], [bug], WED_18, "tok", deps());
    expect(rows).toEqual([]);
  });

  it("AC: a recurring type produces NO rows (bug-025) — only bugs/requirements belong here", async () => {
    const review: TaskType = {
      id: "code-review",
      label: "Code-Review",
      active: true,
      always: true,
      schedule: emptySchedule(),
    };
    const rows = await buildPreview([repo()], [review], WED_18, "tok", deps());
    expect(rows).toEqual([]);
  });

  it("AC: an 'always' type due now gets a queue position", async () => {
    const [bug] = defaultTaskTypes();
    const d = deps({ listReady: vi.fn(async () => ["bug-001.md"]) });
    const rows = await buildPreview([repo()], [bug], WED_18, "tok", d);
    expect(rows[0].due).toEqual({ kind: "queue", position: 0 });
  });

  it("AC: a file-driven type not due yet still shows its waiting file, with its next window start", async () => {
    const req: TaskType = {
      id: "requirement",
      label: "Requirements",
      active: true,
      always: false,
      schedule: emptySchedule(),
    };
    req.schedule.thu = { enabled: true, start: "02:00", end: "06:00" };
    const rows = await buildPreview(
      [repo()],
      [req],
      WED_18,
      "tok",
      deps({ listReady: vi.fn(async () => ["req-001.md"]) }),
    );
    expect(rows[0].mdName).toBe("req-001.md");
    expect(rows[0].due.kind).toBe("at");
  });

  it("a repo that cannot be prepared contributes no rows, and does not throw", async () => {
    const [bug] = defaultTaskTypes();
    const d = deps({
      prepareRepo: vi.fn(async () => {
        throw new Error("unreachable");
      }),
    });
    const rows = await buildPreview([repo()], [bug], WED_18, "tok", d);
    expect(rows).toEqual([]);
  });

  it("clones each active repo only once, even with several due task types", async () => {
    const [bug, req] = defaultTaskTypes();
    const prepareRepo = vi.fn(async () => ({ dir: "/work/appbaua" }));
    await buildPreview(
      [repo()],
      [bug, req],
      WED_18,
      "tok",
      deps({ prepareRepo, listReady: vi.fn(async () => ["x.md"]) }),
    );
    expect(prepareRepo).toHaveBeenCalledTimes(1);
  });
});

describe("buildPreview — laufende Läufe (bug-052)", () => {
  it("Repro: ein Repo mit laufendem Lauf wird NICHT vorbereitet — seine Arbeitskopie bleibt, wie sie ist", async () => {
    const [bug] = defaultTaskTypes();
    const prepareRepo = vi.fn(async () => ({ dir: "/work/x" }));
    const listReady = vi.fn(async (dir: string, rel: string) =>
      dir === "/work/github-com-kruianer-appbaua" && rel.endsWith("/ready") ? ["bug-007.md"] : [],
    );
    const workDir = vi.fn((_url: string) => "/work/github-com-kruianer-appbaua");
    const rows = await buildPreview(
      [repo()],
      [bug],
      WED_18,
      "tok",
      deps({ prepareRepo, listReady, workDir }),
      new Set(["r1"]),
    );
    expect(prepareRepo).not.toHaveBeenCalled();
    expect(workDir).toHaveBeenCalledWith("github.com/kruianer/appbaua");
    // Was dort bereitliegt, zeigt die Vorschau trotzdem.
    expect(rows.map((r) => r.mdName)).toEqual(["bug-007.md"]);
  });

  it("ein Repo ohne Lauf wird weiter frisch vorbereitet", async () => {
    const [bug] = defaultTaskTypes();
    const prepareRepo = vi.fn(async () => ({ dir: "/work/b" }));
    await buildPreview(
      [repo(), repo({ id: "r2", name: "mitdenka", url: "github.com/kruianer/mitdenka" })],
      [bug],
      WED_18,
      "tok",
      deps({ prepareRepo }),
      new Set(["r1"]),
    );
    expect(prepareRepo).toHaveBeenCalledTimes(1);
    expect(prepareRepo).toHaveBeenCalledWith("github.com/kruianer/mitdenka", "tok");
  });
});
