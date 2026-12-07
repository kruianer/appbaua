import { describe, it, expect, beforeEach } from "vitest";
import { createMemoryStore, setStore } from "./store";
import type { ContainerStatsSample, DockerClient } from "./docker";
import type { DockerContainer } from "./health";
import type { Repo } from "./repos";
import {
  measureRunningContainers,
  readContainerOverview,
  restartContainer,
  stopEnvironment,
  startEnvironment,
  mayStop,
  ownProject,
  runContainerMeasurement,
} from "./container-overview-service";

// req-042 an der Naht zwischen Repo-Liste, Docker und der zweiten CPU-Messung.

function repo(over: Partial<Repo> = {}): Repo {
  return {
    id: "r1",
    name: "appbaua",
    url: "github.com/kruianer/appbaua",
    active: true,
    model: "sonnet",
    monitored: true,
    ...over,
  };
}

function container(name: string, over: Partial<DockerContainer> = {}): DockerContainer {
  return {
    id: name,
    name,
    state: "running",
    status: "Up 3 hours",
    project: "appbaua-prod",
    ...over,
  };
}

/** Jeder Aufruf liefert die nächste vorgegebene Momentaufnahme je Container. */
function dockerStub(
  containers: DockerContainer[],
  samplesById: Record<string, ContainerStatsSample[]>,
): DockerClient {
  const calls: Record<string, number> = {};
  return {
    async list() {
      return containers;
    },
    async env() {
      return null;
    },
    async exec() {
      return { exitCode: 0, output: "" };
    },
    async logs() {
      return "";
    },
    async restart() {
      /* nicht Teil dieses Tests */
    },
    async stop() {},
    async start() {},
    async stats(id) {
      const n = calls[id] ?? 0;
      calls[id] = n + 1;
      const series = samplesById[id];
      if (!series) throw new Error(`keine Messwerte für ${id}`);
      return series[Math.min(n, series.length - 1)];
    },
  };
}

const noWait = async () => {
  /* Tests warten nicht wirklich die Sekunde ab */
};

beforeEach(() => {
  setStore(createMemoryStore([repo()]));
});

describe("measureRunningContainers", () => {
  it("AC: errechnet Speicher und CPU aus zwei Momentaufnahmen im Abstand", async () => {
    const containers = [container("appbaua-prod-app-1")];
    const docker = dockerStub(containers, {
      "appbaua-prod-app-1": [
        { memoryBytes: 400 * 1024 * 1024, cpuTotalUsage: 1_000_000_000, cpuSystemUsage: 10_000_000_000, onlineCpus: 2 },
        { memoryBytes: 412 * 1024 * 1024, cpuTotalUsage: 1_200_000_000, cpuSystemUsage: 11_000_000_000, onlineCpus: 2 },
      ],
    });
    const stats = await measureRunningContainers(containers, { docker, wait: noWait });
    const s = stats.get("appbaua-prod-app-1");
    expect(s?.memoryBytes).toBe(412 * 1024 * 1024);
    // (200_000_000 / 1_000_000_000) * 2 * 100 = 40
    expect(s?.cpuPercent).toBeCloseTo(40, 5);
  });

  it("misst beendete Container gar nicht erst", async () => {
    const containers = [container("x", { state: "exited" })];
    const docker = dockerStub(containers, {});
    const stats = await measureRunningContainers(containers, { docker, wait: noWait });
    expect(stats.has("x")).toBe(false);
  });
});

describe("runContainerMeasurement + readContainerOverview", () => {
  it("AC: Speicher und CPU eines laufenden Containers stehen in der Übersicht", async () => {
    const containers = [container("appbaua-prod-app-1")];
    const docker = dockerStub(containers, {
      "appbaua-prod-app-1": [
        { memoryBytes: 400 * 1024 * 1024, cpuTotalUsage: 0, cpuSystemUsage: 0, onlineCpus: 1 },
        { memoryBytes: 412 * 1024 * 1024, cpuTotalUsage: 50, cpuSystemUsage: 100, onlineCpus: 1 },
      ],
    });
    expect(await runContainerMeasurement({ docker, wait: noWait })).toBe(true);

    const { groups, measuring } = await readContainerOverview();
    expect(measuring).toBe(false);
    const row = groups[0].containers[0];
    expect(row.memoryBytes).toBe(412 * 1024 * 1024);
    expect(row.cpuPercent).toBeCloseTo(50, 5);
  });

  it("AC: ein beendeter Container zeigt KEINE CPU-Last", async () => {
    const containers = [container("appbaua-prod-app-1", { state: "exited", status: "Exited (0) 2 hours ago" })];
    const docker = dockerStub(containers, {});
    expect(await runContainerMeasurement({ docker, wait: noWait })).toBe(true);

    const { groups } = await readContainerOverview();
    const row = groups[0].containers[0];
    expect(row.state).toBe("exited");
    expect(row.cpuPercent).toBeNull();
    expect(row.memoryBytes).toBeNull();
  });

  it("AC: die Gruppenüberschrift zeigt die Summe des Speichers", async () => {
    const containers = [
      container("appbaua-prod-app-1"),
      container("appbaua-prod-worker-1"),
    ];
    const docker = dockerStub(containers, {
      "appbaua-prod-app-1": [
        { memoryBytes: 100 * 1024 * 1024, cpuTotalUsage: 0, cpuSystemUsage: 0, onlineCpus: 1 },
        { memoryBytes: 100 * 1024 * 1024, cpuTotalUsage: 0, cpuSystemUsage: 0, onlineCpus: 1 },
      ],
      "appbaua-prod-worker-1": [
        { memoryBytes: 300 * 1024 * 1024, cpuTotalUsage: 0, cpuSystemUsage: 0, onlineCpus: 1 },
        { memoryBytes: 300 * 1024 * 1024, cpuTotalUsage: 0, cpuSystemUsage: 0, onlineCpus: 1 },
      ],
    });
    expect(await runContainerMeasurement({ docker, wait: noWait })).toBe(true);

    const { groups } = await readContainerOverview();
    expect(groups[0].memoryBytesTotal).toBe(400 * 1024 * 1024);
  });
});

describe("restartContainer", () => {
  it("AC: startet genau den angefragten Container neu", async () => {
    const containers = [container("appbaua-prod-app-1"), container("appbaua-prod-worker-1")];
    const restarts: string[] = [];
    const docker: DockerClient = {
      async list() {
        return containers;
      },
      async env() {
        return null;
      },
      async exec() {
        return { exitCode: 0, output: "" };
      },
      async logs() {
        return "";
      },
      async restart(id) {
        restarts.push(id);
      },
      async stop() {},
      async start() {},
      async stats() {
        return { memoryBytes: 0, cpuTotalUsage: 0, cpuSystemUsage: 0, onlineCpus: 1 };
      },
    };

    const result = await restartContainer("appbaua-prod-worker-1", { docker });
    expect(result).toEqual({ ok: true, container: "appbaua-prod-worker-1" });
    expect(restarts).toEqual(["appbaua-prod-worker-1"]);
  });

  it("weist einen unbekannten Container ab, statt irgendetwas neu zu starten", async () => {
    const restarts: string[] = [];
    const docker: DockerClient = {
      async list() {
        return [container("appbaua-prod-app-1")];
      },
      async env() {
        return null;
      },
      async exec() {
        return { exitCode: 0, output: "" };
      },
      async logs() {
        return "";
      },
      async restart(id) {
        restarts.push(id);
      },
      async stop() {},
      async start() {},
      async stats() {
        return { memoryBytes: 0, cpuTotalUsage: 0, cpuSystemUsage: 0, onlineCpus: 1 };
      },
    };

    const result = await restartContainer("erfundene-id", { docker });
    expect(result.ok).toBe(false);
    expect(restarts).toEqual([]);
  });
});

describe("Umgebung anhalten und starten (req-068)", () => {
  /** Ein Docker, der mitschreibt, was angehalten und gestartet wurde. */
  function switchDocker(containers: DockerContainer[], fail?: string) {
    const stopped: string[] = [];
    const started: string[] = [];
    const docker: DockerClient = {
      async list() {
        return containers;
      },
      async env() {
        return null;
      },
      async exec() {
        return { exitCode: 0, output: "" };
      },
      async logs() {
        return "";
      },
      async restart() {},
      async stop(id) {
        if (id === fail) throw new Error("Docker sagt nein");
        stopped.push(id);
      },
      async start(id) {
        if (id === fail) throw new Error("Docker sagt nein");
        started.push(id);
      },
      async stats() {
        return { memoryBytes: 0, cpuTotalUsage: 0, cpuSystemUsage: 0, onlineCpus: 1 };
      },
    };
    return { docker, stopped, started };
  }

  const wellarita = [
    container("wellarita-dev-app-1", { project: "wellarita-dev" }),
    container("wellarita-dev-db-1", { project: "wellarita-dev" }),
  ];
  const devOrigin = "https://dev.appbaua.com";
  const prodOrigin = "https://app.appbaua.com";

  it("AC1: hält alle Container einer Umgebung an — und nur die", async () => {
    const others = [container("knipsa-dev-server-1", { project: "knipsa-dev" })];
    const { docker, stopped } = switchDocker([...wellarita, ...others]);
    const res = await stopEnvironment("wellarita-dev", { docker, origin: prodOrigin });
    expect(res).toEqual({
      ok: true,
      project: "wellarita-dev",
      containers: ["wellarita-dev-app-1", "wellarita-dev-db-1"],
    });
    expect(stopped.sort()).toEqual(["wellarita-dev-app-1", "wellarita-dev-db-1"]);
  });

  it("AC2: startet eine angehaltene Umgebung wieder", async () => {
    const { docker, started } = switchDocker(
      wellarita.map((c) => ({ ...c, state: "exited" })),
    );
    const res = await startEnvironment("wellarita-dev", { docker, origin: prodOrigin });
    expect(res.ok).toBe(true);
    expect(started.sort()).toEqual(["wellarita-dev-app-1", "wellarita-dev-db-1"]);
  });

  it("AC6: die eigene prod-Umgebung lässt sich nicht anhalten", async () => {
    const own = [container("appbaua-prod-app-1", { project: "appbaua-prod" })];
    const { docker, stopped } = switchDocker(own);
    const res = await stopEnvironment("appbaua-prod", { docker, origin: prodOrigin });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/eigene Umgebung/);
    // Entscheidend: Es wurde NICHTS angehalten.
    expect(stopped).toEqual([]);
    expect(mayStop("appbaua-prod", prodOrigin)).toBe(false);
  });

  it("AC7: appbaua-dev lässt sich anhalten, appbaua-prod bleibt unberührt", async () => {
    const both = [
      container("appbaua-dev-app-1", { project: "appbaua-dev" }),
      container("appbaua-prod-app-1", { project: "appbaua-prod" }),
    ];
    const { docker, stopped } = switchDocker(both);
    const res = await stopEnvironment("appbaua-dev", { docker, origin: prodOrigin });
    expect(res.ok).toBe(true);
    expect(stopped).toEqual(["appbaua-dev-app-1"]);
    expect(mayStop("appbaua-dev", prodOrigin)).toBe(true);
  });

  it("läuft appbaua selbst in dev, ist dev die eigene Umgebung — prod bleibt anhaltbar", () => {
    // Der Riegel hängt an APP_ORIGIN, nicht an einem festen Namen: In der
    // dev-Instanz ist appbaua-dev die eigene Umgebung. Sie darf sich trotzdem
    // anhalten lassen, denn nur die PROD-Instanz schaltet sich selbst ab.
    expect(ownProject(devOrigin)).toBe("appbaua-dev");
    expect(mayStop("appbaua-dev", devOrigin)).toBe(true);
  });

  it("AC11: scheitert Docker, sagt die App das — und behauptet keinen Erfolg", async () => {
    const docker: DockerClient = {
      ...switchDocker(wellarita).docker,
      async list() {
        throw new Error("weg");
      },
    };
    const res = await stopEnvironment("wellarita-dev", { docker, origin: prodOrigin });
    expect(res).toEqual({ ok: false, error: "Docker nicht erreichbar." });
  });

  it("scheitert ein Container mittendrin, nennt die Meldung ihn und den Rest", async () => {
    const { docker } = switchDocker(wellarita, "wellarita-dev-db-1");
    const res = await stopEnvironment("wellarita-dev", { docker, origin: prodOrigin });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("wellarita-dev-db-1");
      expect(res.error).toContain("1 vorher umgeschaltet");
    }
  });

  it("eine unbekannte Umgebung ist ein Fehler, kein stiller Erfolg", async () => {
    const { docker, stopped } = switchDocker(wellarita);
    const res = await stopEnvironment("gibtsnicht-dev", { docker, origin: prodOrigin });
    expect(res).toEqual({ ok: false, error: "Umgebung nicht gefunden." });
    expect(stopped).toEqual([]);
  });
});
