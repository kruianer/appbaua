import { describe, it, expect, vi } from "vitest";
import {
  DEV_PROOF_FAILED_MESSAGE,
  DEV_UNREACHABLE_MESSAGE,
  NO_DEV_URL_REASON,
  NO_VERDICT_REASON,
  WORKER_PROOF_DEFERRED_MESSAGE,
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

  // bug-054: ein Requirement über den Worker selbst lässt sich in dev nicht
  // nachweisen — dort läuft kein Worker, und der bauende Lauf läuft noch mit
  // der alten Fassung. Es bekommt eine eigene Einstufung statt failed/.
  it("bug-054: Worker -> no proof in dev, but its own classification", () => {
    expect(runtimeBehaviour("fertig\nLAUFZEITVERHALTEN: Worker\n")).toBe("worker");
    expect(runtimeBehaviour("**LAUFZEITVERHALTEN:** worker")).toBe("worker");
    expect(needsDevProof(`LAUFZEITVERHALTEN: Worker\n${RELEASE_INFO_MARKER}\nx`)).toBe(false);
    expect(WORKER_PROOF_DEFERRED_MESSAGE).toContain("nächsten echten Lauf");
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

// bug-045: ein Nachweis, der nur am fehlenden Zugang scheitert, ist kein
// Fehlschlag; und der Worker erfährt, welcher Stand in dev läuft.
import {
  COMMIT_ATTEMPTS,
  COMMIT_WAIT_MS,
  DEV_PROOF_NO_ACCESS_LABEL,
  awaitDevCommit,
  oldStateText,
  proofCounts,
  reportedCommit,
  sameCommit,
} from "./dev-proof";

describe("Nachweis ohne Zugang (bug-045)", () => {
  it("liest 'ohne Zugang' als eigenes Ergebnis, auch fett oder mit Doppelpunkt", () => {
    for (const r of [
      "DEV-NACHWEIS: ohne Zugang\n- Seite X: nicht geprüft",
      "**DEV-NACHWEIS:** **ohne Zugang**: - Seite X: nicht geprüft",
      "DEV-NACHWEIS: Ohne  Zugang — - Seite X: nicht geprüft",
    ]) {
      const p = parseDevProof(r);
      expect(p.verdict).toBe("ohne Zugang");
      expect(p.findings).toContain("Seite X: nicht geprüft");
    }
  });

  it("zählt als erbracht wie 'gelungen' — 'misslungen' und 'unerreichbar' nicht", () => {
    expect(proofCounts({ verdict: "gelungen", findings: "" })).toBe(true);
    expect(proofCounts({ verdict: "ohne Zugang", findings: "" })).toBe(true);
    expect(proofCounts({ verdict: "misslungen", findings: "" })).toBe(false);
    expect(proofCounts({ verdict: "unerreichbar", findings: "" })).toBe(false);
  });

  it("der Verlauf sagt, dass Teile ohne Zugang blieben, und nennt sie", () => {
    const t = devProofText({ verdict: "ohne Zugang", findings: "- Einstellungen iPad: nicht geprüft" });
    expect(t).toBe(`${DEV_PROOF_NO_ACCESS_LABEL}: - Einstellungen iPad: nicht geprüft`);
  });
});

describe("sameCommit (bug-045)", () => {
  it("kurze und lange Kennung desselben Stands sind gleich", () => {
    expect(sameCommit("282a765", "282a765f00aa")).toBe(true);
    expect(sameCommit("282A765F00", "282a765")).toBe(true);
  });
  it("andere Stände und zu kurze Kennungen nicht", () => {
    expect(sameCommit("282a765", "ef77799")).toBe(false);
    expect(sameCommit("282a", "282a765")).toBe(false);
  });
});

describe("reportedCommit (bug-059)", () => {
  it("liest commit, und auch eine Commit-Kennung unter version oder sha", () => {
    expect(reportedCommit({ commit: " 282a765f00 " })).toBe("282a765f00");
    expect(reportedCommit({ version: "07b3e9a" })).toBe("07b3e9a");
    expect(reportedCommit({ sha: "282A765F00AA" })).toBe("282A765F00AA");
  });
  it("eine Versionsnummer, leere oder fremde Antworten sind kein Stand", () => {
    expect(reportedCommit({ version: "1.4.2" })).toBeNull();
    expect(reportedCommit({ version: "dev" })).toBeNull();
    expect(reportedCommit({ commit: "" })).toBeNull();
    expect(reportedCommit(null)).toBeNull();
    expect(reportedCommit("07b3e9a")).toBeNull();
  });
});

describe("awaitDevCommit (bug-045)", () => {
  it("wartet auch bei einer App, die ihren Stand unter version meldet (bug-059)", async () => {
    const res = (v: string) =>
      new Response(JSON.stringify({ version: v }), { status: 200, headers: { "content-type": "application/json" } });
    const fetchImpl = vi
      .fn(async (_u: string | URL | Request, _i?: RequestInit) => res("ca80170"))
      .mockImplementationOnce(async () => res("ee1c492"))
      .mockImplementationOnce(async () => res("ee1c492"));
    const r = await awaitDevCommit("https://dev.livinggardentwin.com", "ca80170aa1", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: vi.fn(async () => {}),
      attempts: 10,
    });
    expect(r).toEqual({ state: "läuft", running: "ca80170" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const sleep = vi.fn(async () => {});

  it("fragt /api/version der dev-Adresse ab und meldet 'läuft', sobald der neue Stand dort steht", async () => {
    const fetchImpl = vi
      .fn(async (_u: string | URL | Request, _i?: RequestInit) => json(200, { commit: "282a765f00" }))
      .mockImplementationOnce(async () => json(200, { commit: "ef77799aaa" }))
      .mockImplementationOnce(async () => {
        throw new Error("ECONNREFUSED");
      })
      .mockImplementationOnce(async () => json(530, {}));
    const r = await awaitDevCommit("https://dev.appbaua.com/", "282a765", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep,
      attempts: 10,
    });
    expect(r).toEqual({ state: "läuft", running: "282a765f00" });
    expect(String(fetchImpl.mock.calls[0][0])).toBe("https://dev.appbaua.com/api/version");
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("steht nach allen Versuchen noch ein anderer Stand dort: 'alt' mit dessen Kennung", async () => {
    const fetchImpl = vi.fn(async () => json(200, { commit: "ef77799aaa" }));
    const r = await awaitDevCommit("https://dev.appbaua.com", "282a765", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep,
      attempts: 3,
    });
    expect(r).toEqual({ state: "alt", running: "ef77799aaa" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(oldStateText("282a765", "ef77799aaa")).toContain("dort läuft ef77799aaa statt 282a765");
  });

  it("meldet die App keinen Stand (kein /api/version, keine Kennung): sofort 'unbekannt', kein Warten", async () => {
    for (const res of [json(404, {}), json(200, { commit: null }), new Response("", { status: 307 })]) {
      const fetchImpl = vi.fn(async () => res.clone());
      const r = await awaitDevCommit("https://dev.example.com", "282a765", {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        sleep,
        attempts: 10,
      });
      expect(r).toEqual({ state: "unbekannt" });
      // einmal /api/version, einmal /api/health — und kein zweiter Versuch
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    }
  });

  it("verlangt /api/version eine Anmeldung, zählt der Stand unter /api/health — und es wird gewartet (bug-060)", async () => {
    let round = 0;
    const fetchImpl = vi.fn(async (u: string | URL | Request) => {
      if (String(u).endsWith("/api/version")) return json(401, { error: "unauthenticated" });
      return json(200, { ok: true, commit: ++round < 3 ? "8f522844aa" : "4124176c0d" });
    });
    const r = await awaitDevCommit("https://dev.mitdenka.com", "4124176", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep,
      attempts: 10,
    });
    expect(r).toEqual({ state: "läuft", running: "4124176c0d", path: "/api/health" });
    expect(round).toBe(3);
  });

  it("startet die App beim ersten Blick gerade neu, wird weiter gewartet statt 'unbekannt' gemeldet (bug-060)", async () => {
    let health = 0;
    const fetchImpl = vi.fn(async (u: string | URL | Request) => {
      if (String(u).endsWith("/api/version")) return json(401, {});
      return ++health === 1 ? json(502, {}) : json(200, { commit: "4124176c0d" });
    });
    const r = await awaitDevCommit("https://dev.mitdenka.com", "4124176", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep,
      attempts: 5,
    });
    expect(r.state).toBe("läuft");
  });

  it("hat Geduld für einen Deploy von 40 Minuten (bug-060)", () => {
    expect((COMMIT_ATTEMPTS - 1) * COMMIT_WAIT_MS).toBeGreaterThanOrEqual(40 * 60_000);
  });

  it("ohne eigene Kennung gibt es nichts zu vergleichen", async () => {
    const fetchImpl = vi.fn();
    expect(await awaitDevCommit("https://dev.appbaua.com", null, { fetchImpl })).toEqual({
      state: "unbekannt",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("dev antwortet die ganze Zeit nicht: 'unbekannt' — die Erreichbarkeit prüft probeDev", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("timeout");
    });
    expect(
      await awaitDevCommit("https://dev.appbaua.com", "282a765", {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        sleep,
        attempts: 2,
      }),
    ).toEqual({ state: "unbekannt" });
  });
});

import {
  NO_ACCESS_SECTION_REASON,
  NO_DEV_URL_REASON as NO_URL,
  NO_PROOF_KEY_REASON,
  MISSING_PREREQUISITE_LABEL,
  checkProofPrerequisites,
  devNeedsLogin,
  hasProofAccessSection,
  oldStateFailedText,
  proofSkippedText,
} from "./dev-proof";

describe("Voraussetzungen des Nachweises (req-080)", () => {
  const res = (status: number, body = "", headers: Record<string, string> = {}) =>
    new Response(status === 204 || (status >= 300 && status < 400) ? null : body, { status, headers });
  const fetchOf = (r: () => Response) => vi.fn(async () => r()) as unknown as typeof fetch;

  it("devNeedsLogin: 401, Weiterleitung zur Anmeldung oder „nicht angemeldet“ heißen ja", async () => {
    expect(await devNeedsLogin("https://dev.x", { fetchImpl: fetchOf(() => res(401)) })).toBe(true);
    expect(
      await devNeedsLogin("https://dev.x", {
        fetchImpl: fetchOf(() => res(307, "", { location: "https://dev.x/login" })),
      }),
    ).toBe(true);
    expect(
      await devNeedsLogin("https://dev.x", {
        fetchImpl: fetchOf(() => res(200, JSON.stringify({ error: "nicht angemeldet" }))),
      }),
    ).toBe(true);
  });

  it("devNeedsLogin: fragt /api/health ab; freie Antwort, 404 oder Netzfehler heißen nein", async () => {
    const fetchImpl = vi.fn(async () => res(200, '{"ok":true}'));
    expect(await devNeedsLogin("https://dev.x/", { fetchImpl: fetchImpl as unknown as typeof fetch })).toBe(false);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe("https://dev.x/api/health");
    expect(await devNeedsLogin("https://dev.x", { fetchImpl: fetchOf(() => res(404)) })).toBe(false);
    const broken = vi.fn(async () => {
      throw new Error("fetch failed");
    }) as unknown as typeof fetch;
    expect(await devNeedsLogin("https://dev.x", { fetchImpl: broken })).toBe(false);
  });

  it("hasProofAccessSection erkennt den Abschnitt „Nachweis-Zugang“", () => {
    expect(hasProofAccessSection("# A\n\n## Nachweis-Zugang (bug-045)\n\nx")).toBe(true);
    expect(hasProofAccessSection("# A\n\nkein Zugang")).toBe(false);
    expect(hasProofAccessSection(null)).toBe(false);
  });

  const base = {
    devops: "## Nachweis-Zugang\n",
    hasKey: true,
    probeDev: vi.fn(async () => ({ ok: true }) as const),
    needsLogin: vi.fn(async () => false),
  };

  it("ohne dev-URL: fehlt, ohne dev zu fragen", async () => {
    const probeDev = vi.fn(async () => ({ ok: true }) as const);
    expect(await checkProofPrerequisites({ ...base, devUrl: null, probeDev })).toEqual({
      state: "fehlt",
      missing: [NO_URL],
    });
    expect(probeDev).not.toHaveBeenCalled();
  });

  it("dev antwortet nicht: unerreichbar", async () => {
    expect(
      await checkProofPrerequisites({
        ...base,
        devUrl: "https://dev.x",
        probeDev: vi.fn(async () => ({ ok: false as const, reason: "aus" })),
      }),
    ).toEqual({ state: "unerreichbar", reason: "aus" });
  });

  it("Anmeldung: Schlüssel UND Abschnitt nötig; fehlen beide, werden beide genannt", async () => {
    const login = { ...base, devUrl: "https://dev.x", needsLogin: vi.fn(async () => true) };
    expect(await checkProofPrerequisites(login)).toEqual({ state: "bereit", devUrl: "https://dev.x" });
    expect(await checkProofPrerequisites({ ...login, hasKey: false, devops: "# A" })).toEqual({
      state: "fehlt",
      missing: [NO_PROOF_KEY_REASON, NO_ACCESS_SECTION_REASON],
    });
    expect(await checkProofPrerequisites({ ...login, devops: "# A" })).toEqual({
      state: "fehlt",
      missing: [NO_ACCESS_SECTION_REASON],
    });
  });

  it("ohne Anmeldung genügt eine antwortende dev-Umgebung — auch ohne Zugang", async () => {
    expect(
      await checkProofPrerequisites({ ...base, devUrl: "https://dev.x", hasKey: false, devops: null }),
    ).toEqual({ state: "bereit", devUrl: "https://dev.x" });
  });

  it("proofSkippedText nennt jede fehlende Voraussetzung einzeln; oldStateFailedText urteilt misslungen", () => {
    const t = proofSkippedText(["a", "b"]);
    expect(t).toContain(`${MISSING_PREREQUISITE_LABEL}: a`);
    expect(t).toContain(`${MISSING_PREREQUISITE_LABEL}: b`);
    expect(oldStateFailedText("282a765", "ef77799aaaa")).toMatch(/^Nachweis in dev misslungen: .*ef77799aaaa.*282a765/);
  });
});
