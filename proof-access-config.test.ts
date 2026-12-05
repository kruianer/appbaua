import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

// bug-045: Zugang für den Nachweis und die Kennung des laufenden Stands — beides
// entsteht erst in der Deploy-Konfiguration. Diese Tests halten fest, dass sie
// dort ankommen, und zwar beim richtigen Dienst.

const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");
const COMPOSE = read("docker-compose.yml");
const DOCKERFILE = read("Dockerfile");
const WORKFLOW = read(".github/workflows/deploy.yml");

/** Der Block eines Dienstes in der Compose-Datei (bis zum nächsten Dienst). */
function service(name: string): string {
  const lines = COMPOSE.split("\n");
  const start = lines.findIndex((l) => l === `  ${name}:`);
  if (start === -1) throw new Error(`Dienst ${name} fehlt`);
  const end = lines.findIndex((l, i) => i > start && /^ {2}[a-z-]+:\s*$/.test(l));
  return lines.slice(start, end === -1 ? undefined : end).join("\n");
}

describe("Nachweis-Zugang in der Compose-Datei (bug-045)", () => {
  it("die App bekommt PROOF_ACCESS_KEY, optional", () => {
    expect(service("app")).toContain("PROOF_ACCESS_KEY: ${PROOF_ACCESS_KEY:-}");
  });

  it("der Worker bekommt DEV_PROOF_KEY, optional — und NICHT den Schlüssel der App", () => {
    const worker = service("worker");
    expect(worker).toContain("DEV_PROOF_KEY: ${DEV_PROOF_KEY:-}");
    expect(worker).not.toMatch(/^\s*PROOF_ACCESS_KEY:/m);
  });

  it("die App meldet ihre Commit-Kennung, durchgereicht als Build-Argument", () => {
    expect(service("app")).toMatch(/args:\s*\n\s*APP_COMMIT: \$\{APP_COMMIT:-\}/);
  });
});

describe("Kennung des laufenden Stands (bug-045)", () => {
  it("das App-Abbild übernimmt APP_COMMIT ins Laufzeit-Abbild", () => {
    const runner = DOCKERFILE.slice(DOCKERFILE.indexOf("AS runner"));
    expect(runner).toContain('ARG APP_COMMIT=""');
    expect(runner).toContain("ENV APP_COMMIT=${APP_COMMIT}");
  });

  it("der Deploy baut mit der Kennung des gepushten Commits", () => {
    const build = WORKFLOW.slice(WORKFLOW.indexOf("- name: Build images"));
    const step = build.slice(0, build.indexOf("- name:", 5));
    expect(step).toContain("APP_COMMIT: ${{ github.sha }}");
  });
});
