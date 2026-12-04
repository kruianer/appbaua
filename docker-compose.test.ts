import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

// bug-005: Der App-Container — der einzige internetzugewandte Prozess — hatte
// das GESAMTE Host-Dateisystem read-only gemountet (`/:/host/root:ro`), und das
// nur für ein statfs. Damit lagen u.a. ~/appbaua-env/*.env mit GITHUB_TOKEN und
// DB-Passwort in seinem Lesebereich. Dieser Test hält das Mount-Set klein; er
// prüft die Deploy-Konfiguration, weil sich die Angriffsfläche nur dort ergibt.

const COMPOSE = readFileSync(
  path.join(process.cwd(), "docker-compose.yml"),
  "utf8",
);

/**
 * Alle Bind-Mounts der Compose-Datei als `host:container[:mode]`. Benannte
 * Volumes (`db-data:/var/lib/...`) sind keine Bind-Mounts und fallen weg, weil
 * ihre linke Seite nicht mit "/" oder "." beginnt.
 */
function bindMounts(yaml: string): string[] {
  return yaml
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^- (\/|\.)/.test(line))
    .map((line) => line.slice(2).trim());
}

/** Host-Seite eines Mounts (`/proc:/host/proc:ro` -> `/proc`). */
const hostSide = (mount: string): string => mount.split(":")[0];

/** Der Block eines Dienstes bis zum nächsten Dienst auf gleicher Ebene. */
function serviceBlock(name: string): string {
  const lines = COMPOSE.split("\n");
  const start = lines.findIndex((l) => l.trim() === `${name}:`);
  expect(start).toBeGreaterThan(-1);
  const next = lines.findIndex((l, i) => i > start && /^  \S/.test(l));
  return lines.slice(start, next === -1 ? undefined : next).join("\n");
}

describe("docker-compose.yml — Mounts in den Containern", () => {
  it("AC: kein Container mountet das Host-Wurzelverzeichnis", () => {
    const roots = bindMounts(COMPOSE).filter((m) => hostSide(m) === "/");
    expect(roots).toEqual([]);
  });

  it("AC: freier Speicherplatz wird ohne Host-Mount ermittelt", () => {
    // statfs läuft auf dem eigenen Wurzel-Dateisystem des Containers.
    expect(COMPOSE).toContain('HOST_DISK: "/"');
    expect(COMPOSE).not.toContain("/host/root");
  });

  it("das Host-/proc bleibt gemountet — CPU- und RAM-Kacheln (req-009)", () => {
    expect(bindMounts(COMPOSE)).toContain("/proc:/host/proc:ro");
    expect(COMPOSE).toContain("HOST_PROC: /host/proc");
  });

  it("kein Docker-Socket im App-Container", () => {
    // req-032 braucht die Docker-Engine (Container-Prüfung und Neustart auf
    // Klick) — aber nicht HIER. Sie gehört dem health-agent, einem eigenen
    // Dienst ohne veröffentlichten Port; der internetzugewandte App-Container
    // bleibt so klein, wie bug-005 ihn gemacht hat. Deshalb prüft dieser Test
    // seit req-032 den app-Block statt der ganzen Datei.
    const sockets = bindMounts(serviceBlock("app")).filter((m) =>
      hostSide(m).endsWith("docker.sock"),
    );
    expect(sockets).toEqual([]);
  });

  it("auch der worker-Container bekommt den Socket nicht", () => {
    // Der Worker führt aus, was Claude Code schreibt. Von allen Containern ist
    // er der letzte, der auf dem Host praktisch root sein sollte.
    const sockets = bindMounts(serviceBlock("worker")).filter((m) =>
      hostSide(m).endsWith("docker.sock"),
    );
    expect(sockets).toEqual([]);
  });
});

describe("docker-compose.yml — Health-Agent (req-032)", () => {
  it("AC: genau ein Dienst hält den Docker-Socket, und das ist der health-agent", () => {
    const withSocket = bindMounts(serviceBlock("health-agent")).filter((m) =>
      hostSide(m).endsWith("docker.sock"),
    );
    expect(withSocket).toHaveLength(1);
    // Und sonst niemand in der ganzen Datei.
    const all = bindMounts(COMPOSE).filter((m) =>
      hostSide(m).endsWith("docker.sock"),
    );
    expect(all).toHaveLength(1);
  });

  it("req-056: das Merkbuch der Geheimnisse liegt in einem Volume nur des Agenten", () => {
    expect(serviceBlock("health-agent")).toContain("HEALTH_AGENT_DATA_DIR: /agent-data");
    expect(serviceBlock("health-agent")).toMatch(/- health-agent-data:\/agent-data\s*$/m);
    for (const other of ["app", "worker", "db", "cloudflared"]) {
      expect(serviceBlock(other)).not.toContain("health-agent-data");
    }
  });

  it("req-056: die Home-Verzeichnisse sieht nur der Agent, und nur lesend", () => {
    const homes = bindMounts(COMPOSE).filter((m) => hostSide(m) === "/home");
    expect(homes).toEqual(["/home:/host/home:ro"]);
    expect(bindMounts(serviceBlock("health-agent"))).toContain("/home:/host/home:ro");
    expect(serviceBlock("health-agent")).toContain("HEALTH_AGENT_HOST_ROOT: /host");
  });

  it("AC: der Agent veröffentlicht keinen Port am Host", () => {
    // Erreichbar nur über das Compose-Netz, also aus der App heraus.
    expect(serviceBlock("health-agent")).not.toContain("ports:");
  });

  it("AC: die App spricht über den Agenten mit Docker, nicht selbst", () => {
    expect(serviceBlock("app")).toContain("HEALTH_AGENT_URL: http://health-agent:3100");
  });
});

describe("docker-compose.yml — PID 1 im Worker (bug-018)", () => {
  it("AC: der worker-Dienst laeuft mit einem echten init als PID 1", () => {
    // Ohne das ist PID 1 `npm run worker` — ein Node-Prozess, der geerbte
    // Kinder nie mit wait() abholt. git-Enkelkinder von Claude Code bleiben
    // dann als Zombies stehen, bis der Container nicht mehr forken kann.
    expect(serviceBlock("worker")).toMatch(/^\s*init:\s*true\s*$/m);
  });
});

describe("docker-compose.yml — Cloudflare Tunnel (req-024)", () => {
  it("AC: der Tunnel-Dienst ist konfiguriert und haengt am app-Dienst", () => {
    expect(COMPOSE).toContain("cloudflared:");
    expect(COMPOSE).toContain("cloudflare/cloudflared");
  });

  it("AC: der Tunnel-Token kommt aus der env-Datei, steht nie im Klartext im Repo", () => {
    expect(COMPOSE).toContain("${CLOUDFLARE_TUNNEL_TOKEN}");
    // A real token is a long opaque string; this file only ever names the var.
    expect(COMPOSE).not.toMatch(/CLOUDFLARE_TUNNEL_TOKEN\s*[:=]\s*[A-Za-z0-9._-]{20,}/);
  });

  it("AC: kein zusaetzlicher Port fuer den Tunnel-Dienst wird am Host geoeffnet", () => {
    const lines = COMPOSE.split("\n");
    const start = lines.findIndex((l) => l.trim() === "cloudflared:");
    const next = lines.findIndex(
      (l, i) => i > start && /^  \S/.test(l), // next top-level service/key
    );
    const block = lines.slice(start, next === -1 ? undefined : next).join("\n");
    expect(block).not.toContain("ports:");
  });
});

describe("docker-compose.yml — Telegram (req-033)", () => {
  it("Bot-Schluessel und Chat-Kennung kommen aus der env-Datei, nie aus dem Repo", () => {
    const app = serviceBlock("app");
    expect(app).toContain("TELEGRAM_BOT_TOKEN: ${TELEGRAM_BOT_TOKEN:-}");
    expect(app).toContain("TELEGRAM_CHAT_ID: ${TELEGRAM_CHAT_ID:-}");
    // Ein echter Schluessel ist "<zahlen>:<opaker string>"; hier steht nur der
    // Name der Variablen.
    expect(COMPOSE).not.toMatch(/TELEGRAM_BOT_TOKEN\s*[:=]\s*\d+:[A-Za-z0-9._-]{20,}/);
  });

  it("beide sind optional — ohne sie startet der Stack unveraendert", () => {
    // Der `:-`-Nachsatz ist der Unterschied zwischen "nicht eingerichtet" und
    // einem Compose, das ohne die Variablen gar nicht erst hochkommt.
    expect(COMPOSE).toContain("${TELEGRAM_BOT_TOKEN:-}");
    expect(COMPOSE).toContain("${TELEGRAM_CHAT_ID:-}");
  });
});

describe("docker-compose.yml — Speicherlimit fuer den Worker (bug-026)", () => {
  it("AC: der worker-Dienst hat ein Speicherlimit, nicht nur die anderen", () => {
    // Ohne Limit darf der Dienst den ganzen Host-Speicher nehmen — genau das
    // riss den Rechner am 14.10. an die Grenze (global_oom).
    expect(serviceBlock("worker")).toMatch(/^\s*mem_limit:\s*\S+/m);
  });

  it("AC: kein zusaetzliches Swapping ueber das Limit hinaus", () => {
    // memswap_limit = mem_limit: ein entgleister Lauf endet am Limit, statt
    // sich ins Swapping zu retten und den ganzen Host zu bremsen.
    const worker = serviceBlock("worker");
    const mem = worker.match(/^\s*mem_limit:\s*(\S+)/m);
    const swap = worker.match(/^\s*memswap_limit:\s*(\S+)/m);
    expect(mem).toBeTruthy();
    expect(swap).toBeTruthy();
    expect(swap![1]).toBe(mem![1]);
  });
});

describe("docker-compose.yml — Claude-Code-Anmeldung im App-Container (bug-028, Schreibzugriff seit bug-037)", () => {
  // Der Chat (req-040) laeuft im App-Container und braucht dieselbe
  // Abo-Anmeldung wie der Worker, die im Volume claude-home unter /claude-home
  // liegt. bug-028 hatte das Volume nur lesend eingehaengt; bug-037 hat das
  // zurueckgenommen, siehe die Tests dort.

  it("AC: HOME des App-Containers zeigt auf /claude-home, nicht auf /home/nextjs", () => {
    expect(serviceBlock("app")).toContain("HOME: /claude-home");
  });
});

describe("docker-compose.yml — Chat kann seinen Token erneuern (bug-037)", () => {
  // Ein OAuth-Zugangstoken ist kurzlebig und wird bei jedem normalen Lauf per
  // Refresh-Token erneuert — das schreibt die Anmeldedatei neu. Nur lesend
  // (bug-028) verhinderte genau das im App-Container: jede Erneuerung
  // schlug fehl, der Chat verlangte praktisch taeglich eine neue Anmeldung.

  it("AC: das claude-home-Volume ist im App-Container schreibbar eingehaengt", () => {
    const app = serviceBlock("app");
    expect(app).toMatch(/^\s*-\s*claude-home:\/claude-home\s*$/m);
  });

  it("der App-Container haengt das Volume NICHT mehr nur lesend ein", () => {
    const app = serviceBlock("app");
    expect(app).not.toMatch(/^\s*-\s*claude-home:\/claude-home:ro\s*$/m);
  });
});

describe("docker-compose.yml — Arbeitskopien ueberleben einen Deploy (req-062-Verlust)", () => {
  function serviceBlockLocal(name: string): string {
    const lines = COMPOSE.split("\n");
    const start = lines.findIndex((l) => l.trim() === `${name}:`);
    expect(start).toBeGreaterThan(-1);
    const next = lines.findIndex((l, i) => i > start && /^  \S/.test(l));
    return lines.slice(start, next === -1 ? undefined : next).join("\n");
  }

  it("AC: /work liegt in einem Volume, nicht im Container", () => {
    // Seit req-036 kann dort Arbeit liegen, die noch nicht gepusht ist —
    // fertige Etappen eines Laufs, dessen Push am weitergezogenen Branch
    // scheiterte. Ohne Volume ersetzt jeder Deploy den Container und damit die
    // Arbeitskopien: Am 11.09. kostete das sieben Etappen an req-062.
    expect(serviceBlock("worker")).toMatch(/^\s*-\s*worker-work:\/work\s*$/m);
  });

  it("das Volume ist auch deklariert", () => {
    // Ein Mount auf einen nicht deklarierten Namen legt bei Compose ein
    // anonymes Volume an — das ueberlebt ein `down` nicht.
    expect(COMPOSE).toMatch(/^\s{2}worker-work:\s*$/m);
  });
});

describe("docker-compose.yml — Chat-Arbeitskopie ueberlebt einen Deploy (bug-029)", () => {
  it("AC: CHAT_WORKDIR liegt in einem eigenen Volume, nicht im Container", () => {
    // Ohne Volume ersetzt jeder Deploy den App-Container und damit die
    // Chat-Arbeitskopie — die laufende Claude-Sitzung zeigt danach ins Leere.
    expect(serviceBlock("app")).toMatch(/^\s*-\s*chat-work:\/chat-work\s*$/m);
  });

  it("das Volume ist auch deklariert", () => {
    expect(COMPOSE).toMatch(/^\s{2}chat-work:\s*$/m);
  });
});

describe("docker-compose.yml — Chat-Sitzungen koennen gespeichert werden (bug-032)", () => {
  // Claude legt seine Sitzungen unter $HOME/.claude/projects ab — also im
  // claude-home-Volume, das im App-Container seit bug-028 nur lesend
  // eingehaengt ist. Ohne ein eigenes, schreibbares Volume genau fuer diesen
  // Unterpfad konnte NIE eine Sitzung geschrieben werden, nicht erst nach
  // einem Neustart.

  it("AC: ein eigenes Volume macht genau den Sitzungs-Unterpfad schreibbar", () => {
    expect(serviceBlock("app")).toMatch(
      /^\s*-\s*chat-sessions:\/claude-home\/\.claude\/projects\s*$/m,
    );
  });

  it("das Volume ist auch deklariert", () => {
    expect(COMPOSE).toMatch(/^\s{2}chat-sessions:\s*$/m);
  });

  it("der Sitzungs-Unterpfad bleibt ein eigenes Volume, auch nachdem bug-037 claude-home insgesamt schreibbar gemacht hat", () => {
    // bug-037 hat die :ro-Auflage aus bug-028 fuer das ganze claude-home-
    // Volume aufgehoben (siehe dort). Das eigene Volume fuer den
    // Sitzungs-Unterpfad bleibt trotzdem bestehen — es ist seither nicht
    // mehr die einzige schreibbare Stelle, aber unveraendert vorhanden.
    expect(serviceBlock("app")).toMatch(
      /^\s*-\s*chat-sessions:\/claude-home\/\.claude\/projects\s*$/m,
    );
  });
});

describe("docker-compose.yml — Systemblick (req-055)", () => {
  it("AC1: der Worker sieht über den LESENDEN Zugang des Agenten nach", () => {
    expect(serviceBlock("worker")).toContain("SYSTEM_INSPECT_URL: http://health-agent:3101");
    expect(serviceBlock("health-agent")).toContain('HEALTH_AGENT_INSPECT_PORT: "3101"');
  });

  it("AC2: auch der Chat im App-Container sieht über den lesenden Zugang nach", () => {
    expect(serviceBlock("app")).toContain("SYSTEM_INSPECT_URL: http://health-agent:3101");
  });

  it("AC8: den Schlüssel zum Steuerungs-Port haben nur Agent und App — die App nur lesend", () => {
    expect(serviceBlock("health-agent")).toContain("HEALTH_AGENT_KEY_FILE: /agent-key/key");
    expect(serviceBlock("health-agent")).toMatch(/- health-agent-key:\/agent-key\s*$/m);
    expect(serviceBlock("app")).toContain("HEALTH_AGENT_KEY_FILE: /agent-key/key");
    expect(serviceBlock("app")).toContain("- health-agent-key:/agent-key:ro");
    expect(serviceBlock("worker")).not.toContain("agent-key");
  });

  it("der Worker bekommt weder den Socket noch den Steuerungs-Zugang", () => {
    expect(serviceBlock("worker")).not.toContain("docker.sock");
    expect(serviceBlock("worker")).not.toContain("health-agent:3100");
  });
});
