import { REDACTED, redact } from "./redact";

// Die Konfiguration eines Dienstes für den Systemblick (req-055 AC9): womit er
// gestartet wurde, was eingehängt ist, wie er neu startet — damit Claude etwa
// "ein Dienst ohne Werkzeug" oder "eine Datei am falschen Ort" erkennen kann.
//
// Was hier hinausgeht, liest danach jemand im Verlauf oder im Gespräch. Darum
// steht KEIN Passwort und KEIN Zugangsschlüssel darin: maskiert wird im
// health-agent (maskConfig), bevor die Antwort ihn verlässt — nicht erst beim
// Anzeigen. Lieber ein harmloser Wert zu viel hinter *** als ein Geheimnis zu
// wenig.

export type ContainerMount = { source: string; destination: string; readOnly: boolean };

export type ContainerConfig = {
  name: string;
  image: string;
  state: string;
  startedAt: string;
  restartCount: number;
  restartPolicy: string;
  /** "healthy"/"unhealthy"/"starting", "" ohne eigenen Healthcheck. */
  health: string;
  /** 0 = ohne Grenze. */
  memoryLimitBytes: number;
  env: Record<string, string>;
  command: string[];
  mounts: ContainerMount[];
  ports: string[];
};

/** Was Docker unter GET /containers/:id/json liefert — nur der genutzte Teil. */
export type RawContainerJson = {
  Name?: string;
  RestartCount?: number;
  State?: { Status?: string; StartedAt?: string; Health?: { Status?: string } };
  Config?: { Image?: string; Env?: string[]; Cmd?: string[] | null; Entrypoint?: string[] | null };
  HostConfig?: { RestartPolicy?: { Name?: string }; Memory?: number };
  Mounts?: { Source?: string; Name?: string; Destination?: string; RW?: boolean }[];
  NetworkSettings?: { Ports?: Record<string, { HostIp?: string; HostPort?: string }[] | null> };
};

export function mapContainerConfig(raw: RawContainerJson): ContainerConfig {
  const env: Record<string, string> = {};
  for (const line of raw.Config?.Env ?? []) {
    const idx = line.indexOf("=");
    if (idx > 0) env[line.slice(0, idx)] = line.slice(idx + 1);
  }
  const ports = Object.entries(raw.NetworkSettings?.Ports ?? {}).flatMap(([inner, bindings]) =>
    bindings && bindings.length > 0
      ? bindings.map((b) => `${b.HostIp ? `${b.HostIp}:` : ""}${b.HostPort} -> ${inner}`)
      : [`${inner} (nur intern)`],
  );
  return {
    name: (raw.Name ?? "").replace(/^\//, ""),
    image: raw.Config?.Image ?? "",
    state: raw.State?.Status ?? "",
    startedAt: raw.State?.StartedAt ?? "",
    restartCount: raw.RestartCount ?? 0,
    restartPolicy: raw.HostConfig?.RestartPolicy?.Name ?? "",
    health: raw.State?.Health?.Status ?? "",
    memoryLimitBytes: raw.HostConfig?.Memory ?? 0,
    env,
    command: [...(raw.Config?.Entrypoint ?? []), ...(raw.Config?.Cmd ?? [])],
    mounts: (raw.Mounts ?? []).map((m) => ({
      source: m.Name || m.Source || "",
      destination: m.Destination ?? "",
      readOnly: m.RW === false,
    })),
    ports,
  };
}

/**
 * Namen, hinter denen ein Geheimnis steht. Bewusst weit: DATABASE_URL trägt
 * das Passwort in der Adresse, *_DSN ebenso, ein "KEY" ist fast immer einer.
 */
const SECRET_NAME =
  /(PASS|PWD|SECRET|TOKEN|KEY|CREDENTIAL|AUTH|PRIVATE|COOKIE|SALT|SESSION|SIGNATURE|CERT|DSN|DATABASE_URL|CONNECTION_STRING|_URI$)/i;

export function isSecretName(name: string): boolean {
  return SECRET_NAME.test(name);
}

/**
 * Ein Wert, der wie ein Schlüssel aussieht, auch unter harmlosem Namen: lang,
 * ohne Leerzeichen, aus Buchstaben UND Ziffern gemischt (z.B. ein JWT, ein
 * base64-Blob, ein sk-…). Pfade und Adressen fallen nicht darunter.
 */
function looksLikeKey(value: string): boolean {
  return (
    value.length >= 24 &&
    !/[\s/]/.test(value) &&
    !/^https?:/i.test(value) &&
    /[A-Za-z]/.test(value) &&
    /[0-9]/.test(value)
  );
}

/** Ein einzelner Wert, bereinigt: Adressen mit Zugangsdaten, Token-Formen. */
function maskValue(name: string, value: string): string {
  if (!value) return value;
  if (isSecretName(name) || looksLikeKey(value)) return REDACTED;
  return redact(value);
}

/** Argument-Namen, deren Folgewert ein Geheimnis ist (`--token X`, `--password=X`). */
const SECRET_FLAG = /^-{1,2}[\w-]*(token|pass|password|secret|key|credential|auth)[\w-]*$/i;

export function maskCommand(command: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < command.length; i++) {
    const part = command[i];
    const eq = part.indexOf("=");
    if (eq > 0 && SECRET_FLAG.test(part.slice(0, eq))) {
      out.push(`${part.slice(0, eq)}=${REDACTED}`);
    } else if (SECRET_FLAG.test(part) && i + 1 < command.length) {
      out.push(part, REDACTED);
      i += 1;
    } else {
      out.push(looksLikeKey(part) ? REDACTED : redact(part));
    }
  }
  return out;
}

/** Die ganze Konfiguration, wie sie den health-agent verlassen darf. */
export function maskConfig(config: ContainerConfig): ContainerConfig {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(config.env)) env[name] = maskValue(name, value);
  return {
    ...config,
    image: redact(config.image),
    env,
    command: maskCommand(config.command),
    mounts: config.mounts.map((m) => ({ ...m, source: redact(m.source) })),
  };
}

function formatBytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

/** Die Konfiguration als Text für Claude. Erwartet eine bereits maskierte. */
export function formatContainerConfig(c: ContainerConfig): string {
  const lines = [
    `${c.name}`,
    `  Abbild:        ${c.image}`,
    `  Zustand:       ${c.state}${c.health ? ` (${c.health})` : ""}, gestartet ${c.startedAt}`,
    `  Neustarts:     ${c.restartCount} (Regel: ${c.restartPolicy || "keine"})`,
    `  Speichergrenze: ${c.memoryLimitBytes > 0 ? formatBytes(c.memoryLimitBytes) : "keine"}`,
    `  Befehl:        ${c.command.join(" ") || "-"}`,
    `  Ports:         ${c.ports.join(", ") || "-"}`,
    `  Eingehängt:`,
    ...(c.mounts.length > 0
      ? c.mounts.map((m) => `    ${m.source} -> ${m.destination}${m.readOnly ? " (nur lesend)" : ""}`)
      : ["    -"]),
    `  Umgebung:`,
    ...(Object.keys(c.env).length > 0
      ? Object.keys(c.env)
          .sort()
          .map((k) => `    ${k}=${c.env[k]}`)
      : ["    -"]),
  ];
  return lines.join("\n");
}
