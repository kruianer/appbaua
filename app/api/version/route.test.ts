import { describe, it, expect, afterEach } from "vitest";
import { GET } from "./route";

// bug-045: dev sagt, welcher Stand dort läuft.
const before = process.env.APP_COMMIT;
afterEach(() => {
  if (before === undefined) delete process.env.APP_COMMIT;
  else process.env.APP_COMMIT = before;
});

describe("GET /api/version (bug-045)", () => {
  it("meldet die beim Bauen gesetzte Commit-Kennung", async () => {
    process.env.APP_COMMIT = "d54693c0123456789abcdef0123456789abcdef0";
    expect(await (await GET()).json()).toEqual({
      commit: "d54693c0123456789abcdef0123456789abcdef0",
    });
  });

  it("ohne Kennung: null", async () => {
    delete process.env.APP_COMMIT;
    expect(await (await GET()).json()).toEqual({ commit: null });
  });
});
