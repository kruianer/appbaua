import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { RunLog } from "./RunLog";
import { type RunLogEntry, RECURRING_MD } from "@/lib/run-log";
import { defaultRepoColor, toneCss } from "@/lib/repo-color";

// Verlauf tab (req-015): every entry names the .md the run worked off, right
// under "Task-Typ × Repo". The entries come from /api/run-log, so the component
// is driven against a stubbed fetch here.

function entry(over: Partial<RunLogEntry> = {}): RunLogEntry {
  const at = new Date(2026, 6, 26, 10, 30).toISOString();
  return {
    id: 1,
    startedAt: at,
    endedAt: new Date(2026, 6, 26, 10, 42).toISOString(),
    repo: "appbaua",
    taskType: "Requirements",
    status: "success",
    message: "erledigt — auf dev gepusht",
    ...over,
  };
}

function stubLog(entries: RunLogEntry[]) {
  vi.stubGlobal("fetch", async () => ({
    ok: true,
    json: async () => ({
      entries,
      total: entries.length,
      page: 0,
      hasMore: false,
    }),
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Verlauf — .md-Name am Eintrag (req-015)", () => {
  it("AC: shows the .md of the run under 'Task-Typ × Repo'", async () => {
    stubLog([entry({ md: "req-020-beispiel.md" })]);
    const { container } = render(<RunLog />);

    expect(
      await screen.findByText("Requirements × appbaua"),
    ).toBeInTheDocument();
    const name = screen.getByText("req-020-beispiel.md");
    expect(name).toBeInTheDocument();

    // Second line means second line: directly below the title row.
    const card = container.querySelector(".card")!;
    expect(card.children[1]).toBe(name);
  });

  it("AC: a recurring task shows 'wiederkehrende Aufgabe' instead", async () => {
    stubLog([
      entry({ taskType: "Code-Review", md: RECURRING_MD, message: "ok" }),
    ]);
    render(<RunLog />);

    expect(await screen.findByText("Code-Review × appbaua")).toBeInTheDocument();
    expect(screen.getByText("wiederkehrende Aufgabe")).toBeInTheDocument();
  });

  it("AC: an entry from before req-015 shows no second line at all", async () => {
    // entry() stores no md — exactly what the old rows look like.
    stubLog([entry()]);
    const { container } = render(<RunLog />);

    expect(
      await screen.findByText("Requirements × appbaua"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("wiederkehrende Aufgabe"),
    ).not.toBeInTheDocument();
    // Titelzeile, Zeitraum, Meldung — und nichts dazwischen.
    const card = container.querySelector(".card")!;
    expect(card.children).toHaveLength(3);
  });

  it("an idle row ('nichts zu tun') gets no second line either", async () => {
    stubLog([
      entry({
        repo: null,
        taskType: null,
        status: "idle",
        message: "nichts zu tun gefunden",
        md: null,
      }),
    ]);
    const { container } = render(<RunLog />);

    expect(await screen.findByText("—")).toBeInTheDocument();
    expect(
      screen.queryByText("wiederkehrende Aufgabe"),
    ).not.toBeInTheDocument();
    expect(container.querySelector(".card")!.children).toHaveLength(3);
  });
});

// req-044: ein aufgebrauchtes Wochenbudget steht als eigene Zeile im
// Verlauf — mit Repo-Namen, nicht als anonymes "—" wie die Leerlauf-Zeile.
describe("Verlauf — Wochenbudget aufgebraucht (req-044)", () => {
  it("AC: die Zeile nennt das Repo und den Grund", async () => {
    stubLog([
      entry({
        repo: "Forschung",
        taskType: null,
        status: "idle",
        message:
          "Wochenbudget aufgebraucht (3/3) — Bugs und Requirements werden übersprungen, bis die Woche vorbei ist.",
        md: null,
      }),
    ]);
    render(<RunLog />);

    expect(await screen.findByText("Forschung")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Wochenbudget aufgebraucht (3/3) — Bugs und Requirements werden übersprungen, bis die Woche vorbei ist.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Leerlauf")).toBeInTheDocument();
  });
});

// bug-021: Der Verlauf ließ sich nicht nur nach oben und unten scrollen,
// sondern auch seitlich verschieben. Fehlermeldungen enthalten lange
// Zeichenketten ohne Leerzeichen — Dateipfade, JSON, Sitzungs-IDs —, und ohne
// Umbruchregel wächst die Karte über die Bildschirmbreite hinaus. Der Fix
// gehört an den Inhalt, nicht an den Rahmen: Ein overflowX: hidden am Container
// würde das Verschieben zwar unterbinden, aber den Text unlesbar abschneiden.
describe("Verlauf — passt in die Bildschirmbreite (bug-021)", () => {
  /** Eine Fehlermeldung, wie sie der Worker tatsächlich schreibt. */
  const LANGE_MELDUNG =
    'Claude-Lauf: Timeout (60 min) — zuletzt: 17-4ef1-99f5-bb3c975e0f8c",' +
    '"uuid":"c837d4f6-eb1e-4f0a-ab78-162d50784695"}{"type":"system",' +
    '"subtype":"api_retry","attempt":4,"session_id":"628b9105-8b17-4ef1"}';

  it("AC: eine lange Fehlermeldung bricht um, statt die Karte aufzuschieben", async () => {
    stubLog([entry({ status: "error", message: LANGE_MELDUNG })]);
    render(<RunLog />);

    const text = await screen.findByText(LANGE_MELDUNG);
    // overflowWrap bricht auch dort, wo es keine Leerzeichen gibt — genau der
    // Fall bei Pfaden und JSON. wordBreak allein reicht in Safari nicht.
    expect(text.style.overflowWrap).toBe("anywhere");
  });

  it("auch der .md-Name bricht um", async () => {
    const langerName = "req-036-etappenweise-arbeiten-und-fortsetzen.md";
    stubLog([entry({ md: langerName })]);
    render(<RunLog />);

    const text = await screen.findByText(langerName);
    expect(text.style.overflowWrap).toBe("anywhere");
  });

  it("AC: der Verlauf scrollt vertikal, laesst sich aber nicht seitlich verschieben", async () => {
    stubLog([entry({ status: "error", message: LANGE_MELDUNG })]);
    const { container } = render(<RunLog />);
    await screen.findByText(LANGE_MELDUNG);

    const scroller = container.querySelector<HTMLElement>("[data-runlog-scroll]");
    expect(scroller).not.toBeNull();
    expect(scroller!.style.overflowY).toBe("auto");
    // Nicht "hidden": Das würde überstehenden Inhalt abschneiden. "clip" hält
    // die Breite, ohne eine Scroll-Möglichkeit anzubieten — der Inhalt passt
    // durch die Umbruchregeln oben ohnehin hinein.
    expect(scroller!.style.overflowX).toBe("clip");
  });
});

// req-037: Woran es lag, soll am Eintrag stehen — nicht in der Meldung
// versteckt, wo man es nur durch Lesen findet.
describe("Verlauf — Fehlerart und Messwerte am Eintrag (req-037)", () => {
  it("AC: ein Netzwerkfehler ist als solcher gekennzeichnet", async () => {
    stubLog([
      entry({
        status: "error",
        message: "Failed to connect to github.com:443 after 134549 ms",
        errorKind: "network",
      }),
    ]);
    render(<RunLog />);

    expect(await screen.findByText("Netzwerk")).toBeInTheDocument();
  });

  it("AC: ein erfolgreicher Lauf traegt KEINE Fehlerart", async () => {
    stubLog([entry({ status: "success", errorKind: null })]);
    render(<RunLog />);

    await screen.findByText("Erfolg");
    for (const label of ["Netzwerk", "Rate-Limit", "Sonstiges"]) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it("AC: die Messwerte nach einem Fehler stehen am Eintrag", async () => {
    stubLog([
      entry({
        status: "error",
        message: "Failed to connect to github.com:443",
        errorKind: "network",
        diagnostics: [
          "github.com:443 danach erreichbar in 34 ms",
          "DNS: 140.82.121.4 in 39 ms",
        ],
      }),
    ]);
    render(<RunLog />);

    expect(
      await screen.findByText("github.com:443 danach erreichbar in 34 ms"),
    ).toBeInTheDocument();
    expect(screen.getByText("DNS: 140.82.121.4 in 39 ms")).toBeInTheDocument();
  });

  it("Eintraege von vor req-037 zeigen weder Fehlerart noch Messwerte", async () => {
    // Alte Zeilen haben die Felder gar nicht. Sie duerfen deswegen weder
    // anders aussehen noch einen Fehler ausloesen.
    stubLog([entry({ status: "error", message: "irgendwas ging schief" })]);
    render(<RunLog />);

    expect(await screen.findByText("irgendwas ging schief")).toBeInTheDocument();
    expect(screen.queryByText("Sonstiges")).not.toBeInTheDocument();
  });
});

describe("Verlauf — gleichzeitige Läufe (req-061)", () => {
  const t = (h: number, m: number) => new Date(2026, 11, 4, h, m).toISOString();

  it("AC12: drei überlappende Läufe nennen einander — ein späterer nicht", async () => {
    stubLog([
      entry({ id: 4, repo: "D", startedAt: t(11, 0), endedAt: t(11, 20) }),
      entry({ id: 3, repo: "C", startedAt: t(10, 10), endedAt: t(10, 40) }),
      entry({ id: 2, repo: "B", startedAt: t(10, 5), endedAt: t(10, 30) }),
      entry({ id: 1, repo: "A", startedAt: t(10, 0), endedAt: t(10, 50) }),
    ]);
    const { container } = render(<RunLog />);
    await screen.findByText("Requirements × D");

    // req-078: die Nachbarn stehen als einzelne Marken, nicht als Wortkette.
    const lines = [...container.querySelectorAll("[data-concurrent]")].map((n) =>
      [...n.querySelectorAll<HTMLElement>("[data-concurrent-repo]")].map(
        (p) => p.dataset.concurrentRepo,
      ),
    );
    expect(lines).toEqual([
      ["A", "B"],
      ["A", "C"],
      ["B", "C"],
    ]);
    for (const n of container.querySelectorAll("[data-concurrent]")) {
      expect(n).toHaveTextContent(/^gleichzeitig mit/);
    }
    // D lief allein — keine Zeile.
    const d = screen.getByText("Requirements × D").closest(".card");
    expect(d?.querySelector("[data-concurrent]")).toBeNull();
  });
});

describe("Verlauf — Farbe je Repo (req-078)", () => {
  const t = (h: number, m: number) => new Date(2026, 11, 16, h, m).toISOString();
  const colors = {
    appbaua: "lavendel",
    uftischa: "rosa",
    knipsa: "blau",
    ischenka: "tuerkis",
  } as const;

  it("AC8: die Karte eines appbaua-Laufs trägt links einen Streifen in der Farbe von appbaua", async () => {
    stubLog([entry({ repo: "appbaua", taskType: "Code-Review" })]);
    const { container } = render(<RunLog repoColors={{ ...colors }} />);
    await screen.findByText("Code-Review × appbaua");
    const card = container.querySelector<HTMLElement>(".card")!;
    expect(card.dataset.repoStripe).toBe(toneCss("lavendel"));
    expect(card.style.borderLeftWidth).toBe("3px");
    expect(card.style.borderLeftStyle).toBe("solid");
  });

  it("AC9/AC12: gleichzeitig mit uftischa und knipsa — zwei einzelne Marken, jede in ihrer Farbe und mit ihrem Namen", async () => {
    stubLog([
      entry({ id: 3, repo: "knipsa", startedAt: t(8, 55), endedAt: t(9, 5) }),
      entry({ id: 2, repo: "uftischa", startedAt: t(8, 52), endedAt: t(9, 0) }),
      entry({ id: 1, repo: "ischenka", startedAt: t(8, 51), endedAt: t(9, 13) }),
    ]);
    render(<RunLog repoColors={{ ...colors }} />);
    const card = (await screen.findByText("Requirements × ischenka")).closest(".card")!;
    const pills = [...card.querySelectorAll<HTMLElement>("[data-concurrent-repo]")];
    expect(pills.map((p) => p.textContent).sort()).toEqual(["knipsa", "uftischa"]);
    for (const p of pills) {
      expect(p.dataset.repoColor).toBe(toneCss(colors[p.textContent as "knipsa" | "uftischa"]));
    }
    // Keine Wortkette mehr.
    expect(card).not.toHaveTextContent("uftischa, knipsa");
  });

  it("AC11: ein gescheiterter uftischa-Lauf — Streifen in der Farbe von uftischa, rot ist allein die Statusmarke", async () => {
    stubLog([
      entry({ repo: "uftischa", status: "error", message: "Nachweis misslungen" }),
    ]);
    const { container } = render(<RunLog repoColors={{ ...colors }} />);
    const badge = await screen.findByText("Fehler");
    const card = container.querySelector<HTMLElement>(".card")!;
    expect(card.dataset.repoStripe).toBe(toneCss("rosa"));
    // Die Karte selbst bekommt keine Fehlerfarbe — weder Rahmen noch Hintergrund.
    const style = card.getAttribute("style") ?? "";
    expect(style).not.toMatch(/f0a3a3|color-bad|240, 163, 163/);
    expect(badge).toHaveStyle({ color: "#f0a3a3" });
    // Kein Repo-Ton ist das Rot der Statusmarke.
    expect(Object.values(colors).map(toneCss)).not.toContain("#f0a3a3");
  });

  it("AC12: jeder Farbstreifen steht neben dem Repo-Namen", async () => {
    stubLog([
      entry({ id: 2, repo: "knipsa" }),
      entry({ id: 1, repo: "appbaua" }),
    ]);
    const { container } = render(<RunLog repoColors={{ ...colors }} />);
    await screen.findByText("Requirements × knipsa");
    for (const card of container.querySelectorAll<HTMLElement>("[data-repo-stripe]")) {
      const name = Object.entries(colors).find(
        ([, c]) => toneCss(c) === card.dataset.repoStripe,
      )![0];
      expect(card).toHaveTextContent(name);
    }
  });

  it("ein Repo ohne bekannten Ton bekommt den aus seinem Namen — ein Eintrag ohne Repo keinen Streifen", async () => {
    stubLog([
      entry({ id: 2, repo: "frischling" }),
      entry({ id: 1, repo: undefined, taskType: undefined, status: "idle", message: "nichts zu tun" }),
    ]);
    const { container } = render(<RunLog />);
    await screen.findByText("Requirements × frischling");
    const cards = container.querySelectorAll<HTMLElement>(".card");
    expect(cards[0].dataset.repoStripe).toBe(toneCss(defaultRepoColor("frischling")));
    expect(cards[1].dataset.repoStripe).toBeUndefined();
  });
});
