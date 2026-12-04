import { describe, it, expect } from "vitest";
import { handleSecrets } from "./secrets";

// Was der health-agent auf GET /secrets hinausgibt (req-056).

describe("handleSecrets", () => {
  it("AC1: nennt je Geheimnis App, Umgebung und Namen", async () => {
    const res = await handleSecrets(async () => [
      { project: "appbaua-dev", container: "appbaua-dev-app-1", env: { GITHUB_TOKEN: "ghp_geheim123" } },
    ]);
    expect(res.secrets).toEqual([{ app: "appbaua", env: "dev", name: "GITHUB_TOKEN" }]);
  });
});
