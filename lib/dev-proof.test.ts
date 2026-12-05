import { describe, it, expect, vi } from "vitest";
import {
  DEV_PROOF_FAILED_MESSAGE,
  DEV_UNREACHABLE_MESSAGE,
  NO_DEV_URL_REASON,
  NO_VERDICT_REASON,
  devProofText,
  needsDevProof,
  parseDevProof,
  probeDev,
  runtimeBehaviour,
  scrubProof,
} from "./dev-proof";
import { RELEASE_INFO_MARKER } from "./release-info";

describe("runtimeBehaviour / needsDevProof (req-059)", () => {
  it("reads the working run's ja/nein", () => {
    expect(runtimeBehaviour("fertig\nLAUFZEITVERHALTEN: ja\n")).toBe("ja");
    expect(runtimeBehaviour("fertig\nLAUFZEITVERHALTEN: nein")).toBe("nein");
    expect(runtimeBehaviour("**LAUFZEITVERHALTEN:** Ja")).toBe("ja");
    expect(runtimeBehaviour("fertig")).toBeNull();
  });

  it("only the part before the Release-Info counts", () => {
    const report = `LAUFZEITVERHALTEN: nein\n${RELEASE_INFO_MARKER}\nLAUFZEITVERHALTEN: ja`;
    expect(runtimeBehaviour(report)).toBe("nein");
  });

  it("AC1/AC4: ja asks for a proof, nein does not", () => {
    expect(needsDevProof("LAUFZEITVERHALTEN: ja")).toBe(true);
    expect(needsDevProof(`LAUFZEITVERHALTEN: nein\n${RELEASE_INFO_MARKER}\nx`)).toBe(false);
  });

  it("declared done without saying -> proof required; nothing said at all -> as before", () => {
    expect(needsDevProof(`fertig\n${RELEASE_INFO_MARKER}\nx`)).toBe(true);
    expect(needsDevProof("fertig")).toBe(false);
    expect(needsDevProof("")).toBe(false);
  });
});

describe("parseDevProof (req-059)", () => {
  it("reads verdict and findings after the last marker", () => {
    expect(parseDevProof("vorher\nDEV-NACHWEIS: gelungen\n- /chat ok\n- /verlauf ok")).toEqual({
      verdict: "gelungen",
      findings: "- /chat ok\n- /verlauf ok",
    });
    expect(parseDevProof("DEV-NACHWEIS: misslungen — Seite leer").verdict).toBe("misslungen");
    expect(parseDevProof("DEV-NACHWEIS: unerreichbar").verdict).toBe("unerreichbar");
  });

  it("AC3: no marker or no verdict -> failed", () => {
    expect(parseDevProof("alles gut")).toEqual({
      verdict: "misslungen",
      findings: NO_VERDICT_REASON,
    });
    expect(parseDevProof("DEV-NACHWEIS: vielleicht").verdict).toBe("misslungen");
  });
});

describe("devProofText (req-059)", () => {
  it("AC2: folds the findings into one Verlauf line under a label", () => {
    expect(devProofText({ verdict: "gelungen", findings: "- a\n\n- b" })).toBe(
      "Nachweis in dev: - a - b",
    );
    expect(devProofText({ verdict: "misslungen", findings: "x" })).toBe(
      `${DEV_PROOF_FAILED_MESSAGE}: x`,
    );
    expect(devProofText({ verdict: "unerreichbar", findings: "" })).toBe(
      DEV_UNREACHABLE_MESSAGE,
    );
  });

  it("AC6: carries no key and no password", () => {
    const text = devProofText(
      {
        verdict: "gelungen",
        findings: [
          'Login mit password: "hunter2hunter"',
          "Kennwort=Sommer2026",
          "set-cookie: sid=abcdefgh12345",
          "curl -u admin:topsecret https://dev.appbaua.com",
          "Bearer-Header Authorization: Bearer abc.def.ghi",
          "token=xyz987654321",
          "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.signature",
          "held secret MYOWNSECRET42",
        ].join("\n"),
      },
      ["MYOWNSECRET42"],
    );
    for (const s of [
      "hunter2hunter",
      "Sommer2026",
      "abcdefgh12345",
      "topsecret",
      "abc.def.ghi",
      "xyz987654321",
      "eyJhbGciOiJIUzI1NiJ9",
      "MYOWNSECRET42",
    ]) {
      expect(text).not.toContain(s);
    }
    expect(text).toContain("Login mit password");
  });

  it("scrubProof leaves ordinary findings alone", () => {
    const plain = "GET /chat -> 200, Sitzung bleibt nach Reload erhalten";
    expect(scrubProof(plain)).toBe(plain);
  });
});

describe("probeDev (req-059)", () => {
  const sleep = vi.fn(async () => {});

  it("AC5: no dev URL -> unreachable with that reason, nothing fetched", async () => {
    const fetchImpl = vi.fn();
    expect(await probeDev(null, { fetchImpl: fetchImpl as unknown as typeof fetch })).toEqual({
      ok: false,
      reason: NO_DEV_URL_REASON,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("any real answer of the app counts — even a login wall", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 401 }));
    expect(await probeDev("https://dev.x", { fetchImpl, sleep })).toEqual({ ok: true });
  });

  it("waits for the deploy: retries until the app answers", async () => {
    const fetchImpl = vi
      .fn(async () => new Response("", { status: 200 }))
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValueOnce(new Response("", { status: 502 }));
    expect(await probeDev("https://dev.x", { fetchImpl, sleep, attempts: 5 })).toEqual({
      ok: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("AC5: gives up after the attempts and says why", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 530 }));
    const res = await probeDev("https://dev.x", { fetchImpl, sleep, attempts: 3 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toContain("HTTP 530");
      expect(res.reason).toContain("3 Versuch(e)");
    }
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("a network error is unreachable too", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("getaddrinfo ENOTFOUND");
    });
    const res = await probeDev("https://dev.x", { fetchImpl, sleep, attempts: 1 });
    expect(res).toEqual({
      ok: false,
      reason: "https://dev.x antwortet nicht (getaddrinfo ENOTFOUND) — 1 Versuch(e)",
    });
  });
});
