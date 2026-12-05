import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";

// req-054: Das Worker-Abbild wird geprüft, bevor es ausgerollt wird.
//
// Siebenmal in neun Monaten bekam der Worker eine neue Fassung, im Betrieb
// fehlte ihm ein Werkzeug, und es fiel erst auf, als er nicht mehr arbeiten
// konnte. Das Ausrollen passiert im Deploy-Workflow — deshalb prüft dieser
// Test ihn: einmal seinen Aufbau, und einmal sein Verhalten, indem die
// Shell-Schritte gegen ein nachgestelltes `docker` laufen, das mitschreibt,
// was ausgerollt wird.

const WORKFLOW = readFileSync(
  path.join(process.cwd(), ".github/workflows/deploy.yml"),
  "utf8",
);

type Step = { name: string; if: string; run: string };

/** Die Schritte des deploy-Jobs: Name, Bedingung und Shell-Skript. */
function deploySteps(): Step[] {
  const lines = WORKFLOW.split("\n");
  const start = lines.findIndex((l) => l === "  deploy:");
  const steps: Step[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const name = lines[i].match(/^ {6}- name: (.*)$/);
    if (!name) continue;
    const step: Step = { name: name[1].trim(), if: "", run: "" };
    for (let j = i + 1; j < lines.length && !/^ {6}- /.test(lines[j]); j++) {
      const cond = lines[j].match(/^ {8}if: (.*)$/);
      if (cond) step.if = cond[1].trim();
      const run = lines[j].match(/^ {8}run: (.*)$/);
      if (!run) continue;
      if (run[1].trim() !== "|") {
        step.run = run[1].trim();
        continue;
      }
      const body: string[] = [];
      for (let k = j + 1; k < lines.length; k++) {
        if (lines[k].trim() && !lines[k].startsWith("          ")) break;
        body.push(lines[k].slice(10));
      }
      step.run = body.join("\n");
    }
    steps.push(step);
  }
  return steps;
}

const step = (name: string): Step => {
  const s = deploySteps().find((x) => x.name === name);
  if (!s) throw new Error(`Schritt "${name}" fehlt im Workflow`);
  return s;
};

const SERVICES = ["db", "app", "worker", "health-agent", "cloudflared"];

/**
 * Ein `docker`, das nichts tut außer mitzuschreiben und vorgegebene Antworten
 * zu geben: welches Abbild neu gebaut wurde, welches läuft, wie die Prüfung
 * im neuen Abbild ausgeht.
 */
const FAKE_DOCKER = `#!/usr/bin/env bash
echo "$*" >> "$DOCKER_LOG"
case "$*" in
  "image inspect"*) echo "$NEW_ID" ;;
  "inspect"*) echo "$OLD_ID" ;;
  *" ps -q worker") echo "$RUNNING_CID" ;;
  *" config --services") printf '%s\\n' ${SERVICES.join(" ")} ;;
  *" run --rm -T worker npm run --silent image-check")
    printf '%s\\n' "$CHECK_OUT"
    echo "::error::$CHECK_OUT" >&2
    exit "$CHECK_EXIT" ;;
esac
exit 0
`;

type Scenario = {
  newId: string;
  oldId: string;
  /** Ist gerade ein Worker-Container da? */
  running: boolean;
  checkExit?: number;
  checkOut?: string;
};

type Outcome = {
  /** Wie der Deploy-Lauf am Ende aussieht. */
  jobFailed: boolean;
  /** Was die Prüfung als Ergebnis gesetzt hat. */
  result: string;
  /** Jeder docker-Aufruf, in Reihenfolge. */
  calls: string[];
  summary: string;
  log: string;
};

/** Spielt die Schritte ab Build so ab, wie GitHub Actions sie ausführt. */
function deploy(sc: Scenario): Outcome {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "req054-"));
  const bin = path.join(tmp, "bin");
  execFileSync("mkdir", ["-p", bin]);
  writeFileSync(path.join(bin, "docker"), FAKE_DOCKER);
  chmodSync(path.join(bin, "docker"), 0o755);
  const files = {
    DOCKER_LOG: path.join(tmp, "docker.log"),
    GITHUB_OUTPUT: path.join(tmp, "output"),
    GITHUB_STEP_SUMMARY: path.join(tmp, "summary"),
  };
  for (const f of Object.values(files)) writeFileSync(f, "");
  const env = {
    ...process.env,
    ...files,
    PATH: `${bin}:${process.env.PATH}`,
    NEW_ID: sc.newId,
    OLD_ID: sc.oldId,
    RUNNING_CID: sc.running ? "c0ffee" : "",
    CHECK_EXIT: String(sc.checkExit ?? 0),
    CHECK_OUT: sc.checkOut ?? "## Worker-Abbild geprüft: alle Werkzeuge vorhanden",
  };

  let result = "";
  let jobFailed = false;
  let log = "";
  for (const s of deploySteps().slice(deploySteps().findIndex((x) => x.name === "Build images"))) {
    const cond = s.if
      .replace("steps.check.outputs.ready == 'true'", "true")
      .replace("steps.imagecheck.outputs.result == 'failed'", String(result === "failed"));
    if (cond && cond !== "true") continue;
    const script = s.run
      .replaceAll("${{ steps.env.outputs.project }}", "appbaua-dev")
      .replaceAll("${{ steps.env.outputs.envfile }}", "/home/runner/appbaua-env/dev.env")
      .replaceAll("${{ steps.imagecheck.outputs.result }}", result);
    try {
      // So startet GitHub Actions jeden run-Schritt: bash -e, im Arbeitsordner.
      log += execFileSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
        cwd: tmp,
        env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string };
      log += `${e.stdout ?? ""}${e.stderr ?? ""}`;
      jobFailed = true;
      break; // ein roter Schritt beendet den Job
    }
    if (s.name === "Worker-Abbild prüfen") {
      result = readFileSync(files.GITHUB_OUTPUT, "utf8").match(/result=(\w+)/)?.[1] ?? "";
    }
  }
  return {
    jobFailed,
    result,
    calls: readFileSync(files.DOCKER_LOG, "utf8").trim().split("\n"),
    summary: readFileSync(files.GITHUB_STEP_SUMMARY, "utf8"),
    log,
  };
}

/** Die Dienste, die ein `up -d` startet — ohne Angabe alle. */
function startedServices(calls: string[]): string[] {
  const up = calls.filter((c) => / up -d\b/.test(c));
  expect(up).toHaveLength(1);
  const named = up[0].split(" up -d")[1].trim().split(/\s+/).filter(Boolean);
  return named.length ? named : SERVICES;
}

const MISSING_PNPM = "## Worker-Abbild NICHT ausgerollt — Werkzeug fehlt: pnpm";

describe("Deploy-Workflow — Aufbau (req-054)", () => {
  it("baut zuerst, prüft dann, startet erst danach", () => {
    const names = deploySteps().map((s) => s.name);
    const build = names.indexOf("Build images");
    const check = names.indexOf("Worker-Abbild prüfen");
    const start = names.indexOf("Start containers");
    expect(build).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(build);
    expect(start).toBeGreaterThan(check);
  });

  it("kein Schritt baut und startet in einem Zug — das rollte ungeprüft aus", () => {
    expect(WORKFLOW).not.toMatch(/up -d --build/);
  });

  it("die Prüfung läuft IM neuen Worker-Abbild, nicht auf dem Runner", () => {
    expect(step("Worker-Abbild prüfen").run).toContain(
      "run --rm -T worker npm run --silent image-check",
    );
  });

  it("das Abbild bringt die Prüfung mit: Skript, lib/ und worker/", () => {
    const pkg = JSON.parse(readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    expect(pkg.scripts["image-check"]).toBe("tsx worker/image-check.ts");
    const dockerfile = readFileSync(path.join(process.cwd(), "Dockerfile.worker"), "utf8");
    expect(dockerfile).toMatch(/^COPY lib \.\/lib$/m);
    expect(dockerfile).toMatch(/^COPY worker \.\/worker$/m);
  });
});

describe("Deploy-Workflow — Verhalten (req-054)", () => {
  it("AC: fehlt der neuen Fassung ein Werkzeug, scheitert das Ausrollen", () => {
    const out = deploy({
      newId: "sha256:neu",
      oldId: "sha256:alt",
      running: true,
      checkExit: 1,
      checkOut: MISSING_PNPM,
    });
    expect(out.result).toBe("failed");
    expect(out.jobFailed).toBe(true);
  });

  it("AC: das Ergebnis des gescheiterten Laufs nennt das fehlende Werkzeug", () => {
    const out = deploy({
      newId: "sha256:neu",
      oldId: "sha256:alt",
      running: true,
      checkExit: 1,
      checkOut: MISSING_PNPM,
    });
    expect(out.summary).toContain("Werkzeug fehlt: pnpm");
    expect(out.log).toContain("Werkzeug fehlt: pnpm");
  });

  it("AC: ist das Ausrollen gescheitert, bleibt der laufende Worker unangetastet", () => {
    const out = deploy({
      newId: "sha256:neu",
      oldId: "sha256:alt",
      running: true,
      checkExit: 1,
      checkOut: MISSING_PNPM,
    });
    expect(startedServices(out.calls)).not.toContain("worker");
    // Nichts anderes fasst ihn an: kein Stoppen, kein Neustart, kein Entfernen.
    const touching = out.calls.filter(
      (c) => /\b(stop|restart|rm|down|kill)\b/.test(c) && !c.includes("run --rm"),
    );
    expect(touching).toEqual([]);
  });

  it("auch eine Prüfung, die selbst abstürzt, rollt den Worker nicht aus", () => {
    const out = deploy({
      newId: "sha256:neu",
      oldId: "sha256:alt",
      running: true,
      checkExit: 2,
      checkOut: "## Worker-Abbild NICHT ausgerollt — Prüfung gescheitert",
    });
    expect(out.jobFailed).toBe(true);
    expect(startedServices(out.calls)).not.toContain("worker");
  });

  it("AC: hat die neue Fassung alle Werkzeuge, wird sie ausgerollt und läuft", () => {
    const out = deploy({ newId: "sha256:neu", oldId: "sha256:alt", running: true });
    expect(out.result).toBe("passed");
    expect(out.jobFailed).toBe(false);
    expect(startedServices(out.calls)).toContain("worker");
  });

  it("AC: auch bei Erfolg steht das Ergebnis der Prüfung in der Zusammenfassung", () => {
    const out = deploy({ newId: "sha256:neu", oldId: "sha256:alt", running: true });
    expect(out.summary).toContain("alle Werkzeuge vorhanden");
  });

  it("der allererste Deploy (noch kein Worker da) wird ebenfalls geprüft", () => {
    const out = deploy({ newId: "sha256:neu", oldId: "", running: false });
    expect(out.calls.some((c) => c.includes("image-check"))).toBe(true);
    expect(startedServices(out.calls)).toContain("worker");
  });

  it("AC: eine Änderung nur an der App wird von der Prüfung nicht aufgehalten", () => {
    // Das Worker-Abbild ist dasselbe wie das laufende — die Prüfung hätte
    // nichts Neues zu prüfen. Selbst wenn sie jetzt scheitern WÜRDE, läuft
    // sie gar nicht erst.
    const out = deploy({
      newId: "sha256:gleich",
      oldId: "sha256:gleich",
      running: true,
      checkExit: 1,
      checkOut: MISSING_PNPM,
    });
    expect(out.result).toBe("unchanged");
    expect(out.calls.some((c) => c.includes("image-check"))).toBe(false);
    expect(out.jobFailed).toBe(false);
    expect(startedServices(out.calls)).toContain("app");
  });

  it("AC: auch wenn der Worker scheitert, kommt die App mit raus", () => {
    const out = deploy({
      newId: "sha256:neu",
      oldId: "sha256:alt",
      running: true,
      checkExit: 1,
      checkOut: MISSING_PNPM,
    });
    expect(startedServices(out.calls)).toEqual(
      expect.arrayContaining(["db", "app", "health-agent", "cloudflared"]),
    );
  });
});
