import { describe, it, expect, vi } from "vitest";
import { previewRows, readWaiting, type PreviewDeps } from "./preview";
import { planQueue, ranTodayFrom } from "./scheduling";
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

/**
 * What the worker loop does when it plans: read the waiting files, build the
 * queue, turn it into rows (req-079).
 */
async function buildPreview(
  repos: Repo[],
  taskTypes: TaskType[],
  now: Date,
  token: string,
  d: Partial<PreviewDeps>,
  busy: ReadonlySet<string> = new Set(),
) {
  const waiting = await readWaiting(repos, taskTypes, token, d, busy);
  const queue = planQueue(repos, taskTypes, now, { waiting, ranToday: ranTodayFrom([], now) });
  return previewRows(queue, repos, taskTypes, now, waiting);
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

  it("req-079: a recurring type stands in the list with its next run (lifts bug-025)", async () => {
    const review: TaskType = {
      id: "code-review",
      label: "Code-Review",
      active: true,
      always: true,
      schedule: emptySchedule(),
    };
    const rows = await buildPreview([repo()], [review], WED_18, "tok", deps());
    expect(rows).toEqual([
      {
        repo: "appbaua",
        taskType: "Code-Review",
        mdName: "wiederkehrende Aufgabe",
        due: { kind: "queue", position: 0 },
      },
    ]);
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

  it("only recurring types due → no repo is cloned at all", async () => {
    const review = defaultTaskTypes().filter((t) => t.id === "code-review");
    const prepareRepo = vi.fn(async () => ({ dir: "/work/appbaua" }));
    await buildPreview([repo()], review, WED_18, "tok", deps({ prepareRepo }));
    expect(prepareRepo).not.toHaveBeenCalled();
  });
});

describe("Warteliste = Folge (req-079)", () => {
  const knipsa = repo({ id: "k", name: "knipsa", url: "github.com/x/knipsa" });
  const wegfara = repo({ id: "w", name: "wegfara", url: "github.com/x/wegfara" });
  const byDir = (map: Record<string, string[]>) =>
    deps({
      prepareRepo: vi.fn(async (url: string) => ({ dir: url })),
      listReady: vi.fn(async (dir: string, rel: string) => map[`${dir}:${rel}`] ?? []),
    });

  it("AC10: knipsa zwei Fehler, wegfara einer → drei Einträge mit den Positionen 1, 2, 3 in dieser Reihenfolge", async () => {
    const rows = await buildPreview(
      [knipsa, wegfara],
      defaultTaskTypes(),
      WED_18,
      "tok",
      byDir({
        "github.com/x/knipsa:delivery/bugs/ready": ["bug-002.md", "bug-001.md"],
        "github.com/x/wegfara:delivery/bugs/ready": ["bug-005.md"],
      }),
    );
    const bugs = rows.filter((r) => r.taskType === "Bugs");
    expect(bugs.map((r) => `${r.repo}:${r.mdName}`)).toEqual([
      "knipsa:bug-001.md",
      "knipsa:bug-002.md",
      "wegfara:bug-005.md",
    ]);
    // Angezeigt als 1, 2, 3 — intern ab 0 gezählt.
    expect(bugs.map((r) => r.due)).toEqual([
      { kind: "queue", position: 0 },
      { kind: "queue", position: 1 },
      { kind: "queue", position: 2 },
    ]);
  });

  it("AC11: Doku ist für fünf Repos fällig → Doku steht mit genau einem Eintrag da", async () => {
    const five = ["a", "b", "c", "d", "e"].map((n) =>
      repo({ id: n, name: n, url: `github.com/x/${n}` }),
    );
    const doku = defaultTaskTypes().filter((t) => t.id === "doku");
    const rows = await buildPreview(five, doku, WED_18, "tok", deps());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ taskType: "Doku", repo: "a" });
  });

  it("die übrigen Arten stehen nach den Fehlern und Requirements, jede einmal, durchnummeriert", async () => {
    const rows = await buildPreview(
      [knipsa, wegfara],
      defaultTaskTypes(),
      WED_18,
      "tok",
      byDir({
        "github.com/x/wegfara:delivery/requirements/ready": ["req-001.md"],
        "github.com/x/knipsa:delivery/bugs/ready": ["bug-001.md"],
      }),
    );
    expect(rows.map((r) => r.taskType)).toEqual([
      "Bugs",
      "Requirements",
      "Code-Review",
      "Security",
      "Doku",
      "Ideen",
    ]);
    expect(rows.map((r) => (r.due.kind === "queue" ? r.due.position : -1))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
  });

  it("AC14: ein abgeschaltetes Repo steht mit keiner Datei in der Warteliste", async () => {
    const rows = await buildPreview(
      [knipsa, { ...wegfara, active: false }],
      defaultTaskTypes(),
      WED_18,
      "tok",
      byDir({ "github.com/x/wegfara:delivery/bugs/ready": ["bug-005.md"] }),
    );
    expect(rows.some((r) => r.repo === "wegfara")).toBe(false);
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
