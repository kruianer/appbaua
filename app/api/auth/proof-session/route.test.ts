import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// bug-045: der Worker kommt in dev hinter die Anmeldung — mit dem
// Nachweis-Schlüssel, als Betreiber, für eine Stunde. In prod nie.

const jar = new Map<string, { value: string; options: Record<string, unknown> }>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    set: (name: string, value: string, options: Record<string, unknown>) =>
      jar.set(name, { value, options }),
    get: (name: string) => (jar.has(name) ? { value: jar.get(name)!.value } : undefined),
    delete: (name: string) => jar.delete(name),
  }),
}));

import { POST } from "./route";
import { createMemoryAuthStore, getAuthStore, setAuthStore } from "@/lib/auth-store";
import { SESSION_COOKIE, userIdForSession } from "@/lib/auth-session";
import { PROOF_KEY_HEADER, PROOF_SESSION_TTL_MS } from "@/lib/proof-access";

const KEY = "Zq7".repeat(12);

const call = (key?: string) =>
  POST(
    new Request("http://x/api/auth/proof-session", {
      method: "POST",
      headers: key === undefined ? {} : { [PROOF_KEY_HEADER]: key },
    }),
  );

const env = { ...process.env };

beforeEach(async () => {
  jar.clear();
  setAuthStore(createMemoryAuthStore());
  await getAuthStore().createUser({ id: "op", isOperator: true, createdAt: new Date().toISOString() });
  process.env.PROOF_ACCESS_KEY = KEY;
  process.env.APP_ORIGIN = "https://dev.appbaua.com";
});

afterEach(() => {
  process.env = { ...env };
});

describe("POST /api/auth/proof-session (bug-045)", () => {
  it("in dev mit dem richtigen Schlüssel: Sitzung als Betreiber, die nach einer Stunde endet", async () => {
    const before = Date.now();
    const res = await call(KEY);
    expect(res.status).toBe(200);
    const cookie = jar.get(SESSION_COOKIE);
    expect(cookie).toBeDefined();
    expect(await userIdForSession(cookie!.value)).toBe("op");
    const later = () => new Date(before + PROOF_SESSION_TTL_MS + 60_000);
    expect(await userIdForSession(cookie!.value, later)).toBeNull();
  });

  it("nie in prod, auch wenn der Schlüssel dort stünde", async () => {
    process.env.APP_ORIGIN = "https://app.appbaua.com";
    const res = await call(KEY);
    expect(res.status).toBe(404);
    expect(jar.has(SESSION_COOKIE)).toBe(false);
  });

  it("ohne eingerichteten Schlüssel gibt es den Zugang nicht", async () => {
    delete process.env.PROOF_ACCESS_KEY;
    expect((await call("")).status).toBe(404);
    expect((await call(undefined)).status).toBe(404);
    expect(jar.has(SESSION_COOKIE)).toBe(false);
  });

  it("für andere bleibt die App zu: falscher Schlüssel -> 401, keine Sitzung", async () => {
    const res = await call("x".repeat(36));
    expect(res.status).toBe(401);
    expect(jar.has(SESSION_COOKIE)).toBe(false);
  });

  it("dev noch nicht eingerichtet (kein Betreiber) -> keine Sitzung", async () => {
    setAuthStore(createMemoryAuthStore());
    const res = await call(KEY);
    expect(res.status).toBe(409);
    expect(jar.has(SESSION_COOKIE)).toBe(false);
  });
});
