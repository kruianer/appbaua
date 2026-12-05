import { describe, it, expect, beforeEach } from "vitest";
import type { Repo } from "./repos";
import {
  clearHealthMdCache,
  fetchHealthMd,
  fetchRepoFile,
  HEALTH_MD_TTL_MS,
} from "./health-md-source";

// req-032: woher die health.md eines überwachten Repos kommt. Der
// App-Container hat keine Arbeitskopien der fremden Repos, also wird die eine
// Datei über die Contents-API von GitHub gelesen.

const repo: Repo = {
  id: "r1",
  name: "LivingGardenTwin",
  url: "github.com/kruianer/livinggardentwin",
  active: true,
  model: "sonnet",
  monitored: true,
};

function stub(byRef: Record<string, string | null>) {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => {
    urls.push(String(url));
    const ref = new URL(String(url)).searchParams.get("ref") ?? "";
    const body = byRef[ref];
    return body === undefined || body === null
      ? { ok: false, status: 404, text: async () => "" }
      : { ok: true, status: 200, text: async () => body };
  }) as unknown as typeof fetch;
  return { fetchImpl, urls };
}

beforeEach(() => {
  clearHealthMdCache();
});

describe("fetchHealthMd", () => {
  it("liest zuerst den dev-Branch — dort legt setup-health die Datei an", async () => {
    const { fetchImpl, urls } = stub({ dev: "# Health-Checks\n" });
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl })).toBe("# Health-Checks\n");
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain(
      "repos/kruianer/livinggardentwin/contents/delivery/health.md?ref=dev",
    );
  });

  it("fällt auf den Standard-Branch zurück, wenn es kein dev gibt", async () => {
    const { fetchImpl, urls } = stub({ dev: null, "": "# vom main\n" });
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl })).toBe("# vom main\n");
    expect(urls).toHaveLength(2);
  });

  it("gibt null zurück, wenn das Repo keine health.md hat", async () => {
    const { fetchImpl } = stub({});
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl })).toBeNull();
  });

  it("ohne Token wird gar nicht erst gefragt", async () => {
    const { fetchImpl, urls } = stub({ dev: "x" });
    expect(await fetchHealthMd(repo, { token: "", fetchImpl })).toBeNull();
    expect(urls).toEqual([]);
  });

  it("merkt sich die Antwort für die nächsten Prüfrunden", async () => {
    const { fetchImpl, urls } = stub({ dev: "# Health-Checks\n" });
    await fetchHealthMd(repo, { token: "t", fetchImpl, nowMs: 0 });
    await fetchHealthMd(repo, { token: "t", fetchImpl, nowMs: 1000 });
    expect(urls).toHaveLength(1);
  });

  it("fragt nach Ablauf der Frist erneut — eine neue health.md wirkt", async () => {
    const { fetchImpl, urls } = stub({ dev: "# Health-Checks\n" });
    await fetchHealthMd(repo, { token: "t", fetchImpl, nowMs: 0 });
    await fetchHealthMd(repo, { token: "t", fetchImpl, nowMs: HEALTH_MD_TTL_MS + 1 });
    expect(urls).toHaveLength(2);
  });

  it("merkt sich einen Netzfehler NICHT als Antwort", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      throw new Error("ECONNRESET");
    }) as unknown as typeof fetch;
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl, nowMs: 0 })).toBeNull();
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl, nowMs: 1 })).toBeNull();
    expect(calls).toBe(2);
  });
});

// Gefunden am 08.09. im Betrieb: Die Zustandsseite meldete "kein Abschnitt
// ## Datenbank in der health.md", obwohl die Datei einwandfrei im Repo lag.
// Ursache war ein einzelner fehlgeschlagener Aufruf — bei einer stockenden
// Leitung reicht einer. Er wurde wie "Datei existiert nicht" behandelt UND
// zehn Minuten zwischengespeichert, also war die Überwachung so lange blind
// und schob es dem Betreiber in die Schuhe.
describe("health.md — nicht lesbar ist nicht dasselbe wie nicht vorhanden", () => {
  /** Antwortet mit einem Serverfehler statt mit 404. */
  function stubFailing(status: number) {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return { ok: false, status, text: async () => "" };
    }) as unknown as typeof fetch;
    return { fetchImpl, calls: () => calls };
  }

  it("AC: ein Serverfehler wird NICHT als 'keine Datei' zwischengespeichert", async () => {
    const fail = stubFailing(502);
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl: fail.fetchImpl })).toBeNull();

    // Der zweite Aufruf muss es erneut versuchen — käme die Antwort aus dem
    // Zwischenspeicher, bliebe die Überwachung zehn Minuten blind.
    const ok = stub({ dev: "# Health-Checks\n\n## Datenbank\n" });
    const text = await fetchHealthMd(repo, { token: "t", fetchImpl: ok.fetchImpl });
    expect(text).toContain("## Datenbank");
  });

  it("AC: ein 404 heisst wirklich 'keine Datei' und wird gespeichert", async () => {
    // Der Unterschied zum Fall darüber: Hier hat GitHub belastbar geantwortet.
    const nichts = stub({});
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl: nichts.fetchImpl })).toBeNull();
    const vorher = nichts.urls.length;

    await fetchHealthMd(repo, { token: "t", fetchImpl: nichts.fetchImpl });
    expect(nichts.urls.length).toBe(vorher); // aus dem Zwischenspeicher
  });

  it("auch ein 403 (Token-Problem) gilt als 'nicht nachsehen koennen'", async () => {
    const fail = stubFailing(403);
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl: fail.fetchImpl })).toBeNull();

    const ok = stub({ dev: "# Health-Checks\n\n## Web\n" });
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl: ok.fetchImpl })).toContain(
      "## Web",
    );
  });

  it("eine abgerissene Verbindung wird ebenfalls nicht gespeichert", async () => {
    const fetchImpl = (async () => {
      throw new Error("fetch failed");
    }) as unknown as typeof fetch;
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl })).toBeNull();

    const ok = stub({ dev: "# Health-Checks\n\n## Datenbank\n" });
    expect(await fetchHealthMd(repo, { token: "t", fetchImpl: ok.fetchImpl })).toContain(
      "## Datenbank",
    );
  });
});

// req-054: die Abbild-Prüfung liest die stack.md jedes Repos auf demselben Weg.
describe("fetchRepoFile", () => {
  it("liest die Datei zuerst von dev — so, wie der Worker sie nach dem Klonen sieht", async () => {
    const { fetchImpl, urls } = stub({ dev: "# Stack\n" });
    expect(await fetchRepoFile(repo, "delivery/stack.md", { token: "t", fetchImpl })).toBe(
      "# Stack\n",
    );
    expect(urls[0]).toContain("/contents/delivery/stack.md?ref=dev");
  });

  it("fällt nur bei 404 auf den Standard-Branch zurück", async () => {
    const { fetchImpl } = stub({ dev: null, "": "# vom main\n" });
    expect(await fetchRepoFile(repo, "delivery/stack.md", { token: "t", fetchImpl })).toBe(
      "# vom main\n",
    );
  });

  it("null, wenn die Datei nirgends liegt", async () => {
    const { fetchImpl } = stub({});
    expect(await fetchRepoFile(repo, "delivery/stack.md", { token: "t", fetchImpl })).toBeNull();
  });

  it("verschluckt einen Leitungsfehler NICHT — wer fragt, soll ihn nennen können", async () => {
    const fetchImpl = (async () => ({ ok: false, status: 502, text: async () => "" })) as unknown as typeof fetch;
    await expect(
      fetchRepoFile(repo, "delivery/stack.md", { token: "t", fetchImpl }),
    ).rejects.toThrow(/HTTP 502/);
  });

  it("ohne Token: Fehler statt stiller Leere", async () => {
    const { fetchImpl } = stub({ dev: "x" });
    await expect(
      fetchRepoFile(repo, "delivery/stack.md", { token: "", fetchImpl }),
    ).rejects.toThrow(/GITHUB_TOKEN/);
  });
});
