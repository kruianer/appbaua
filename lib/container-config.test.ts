import { describe, it, expect } from "vitest";
import {
  isSecretName,
  mapContainerConfig,
  maskCommand,
  maskConfig,
  type ContainerConfig,
} from "./container-config";

// req-055 AC9: "Given Claude sieht die Konfiguration eines fremden Dienstes
// an, when ich das Ergebnis lese, then steht dort KEIN Passwort und kein
// Zugangsschlüssel."

describe("mapContainerConfig", () => {
  it("liest das Nötige aus der Antwort von Docker", () => {
    const c = mapContainerConfig({
      Name: "/lgt-prod-app",
      RestartCount: 3,
      State: { Status: "running", StartedAt: "2026-12-01T03:00:00Z", Health: { Status: "healthy" } },
      Config: { Image: "lgt:1", Env: ["A=1", "B=x=y"], Entrypoint: ["docker-entrypoint.sh"], Cmd: ["node", "server.js"] },
      HostConfig: { RestartPolicy: { Name: "unless-stopped" }, Memory: 1024 },
      Mounts: [
        { Name: "lgt-prod_data", Source: "/var/lib/docker/volumes/x", Destination: "/data", RW: true },
        { Source: "/proc", Destination: "/host/proc", RW: false },
      ],
      NetworkSettings: { Ports: { "3000/tcp": [{ HostIp: "0.0.0.0", HostPort: "3001" }], "5432/tcp": null } },
    });
    expect(c).toEqual({
      name: "lgt-prod-app",
      image: "lgt:1",
      state: "running",
      startedAt: "2026-12-01T03:00:00Z",
      restartCount: 3,
      restartPolicy: "unless-stopped",
      health: "healthy",
      memoryLimitBytes: 1024,
      env: { A: "1", B: "x=y" },
      command: ["docker-entrypoint.sh", "node", "server.js"],
      mounts: [
        { source: "lgt-prod_data", destination: "/data", readOnly: false },
        { source: "/proc", destination: "/host/proc", readOnly: true },
      ],
      ports: ["0.0.0.0:3001 -> 3000/tcp", "5432/tcp (nur intern)"],
    });
  });
});

describe("maskConfig — AC9", () => {
  const base: ContainerConfig = {
    name: "x",
    image: "x",
    state: "running",
    startedAt: "",
    restartCount: 0,
    restartPolicy: "",
    health: "",
    memoryLimitBytes: 0,
    env: {},
    command: [],
    mounts: [],
    ports: [],
  };

  it.each([
    "POSTGRES_PASSWORD",
    "PGPASSWORD",
    "DB_PASS",
    "JWT_SECRET",
    "GITHUB_TOKEN",
    "TELEGRAM_BOT_TOKEN",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "AWS_SECRET_ACCESS_KEY",
    "SESSION_SECRET",
    "DATABASE_URL",
    "SENTRY_DSN",
    "MONGO_URI",
    "WEBAUTHN_PRIVATE_KEY",
    "BASIC_AUTH",
  ])("%s gilt als Geheimnis", (name) => {
    expect(isSecretName(name)).toBe(true);
    const masked = maskConfig({ ...base, env: { [name]: "irgendein-wert-123" } });
    expect(masked.env[name]).toBe("***");
  });

  it.each(["NODE_ENV", "PGHOST", "PORT", "APP_ORIGIN", "TZ", "HOME"])("%s bleibt lesbar", (name) => {
    expect(isSecretName(name)).toBe(false);
    expect(maskConfig({ ...base, env: { [name]: "production" } }).env[name]).toBe("production");
  });

  it("maskiert auch unter harmlosem Namen, was wie ein Schlüssel aussieht", () => {
    const masked = maskConfig({
      ...base,
      env: {
        UPSTREAM: "https://deploy:geheim@git.example.org/repo.git",
        WEIRD: "sk-ant-api03-AbCdEf0123456789XyZ",
        PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin",
      },
    });
    expect(masked.env.UPSTREAM).toBe("https://***@git.example.org/repo.git");
    expect(masked.env.WEIRD).toBe("***");
    expect(masked.env.PATH).toBe("/usr/local/sbin:/usr/local/bin:/usr/sbin");
  });

  it("maskiert Geheimnisse im Startbefehl — z.B. das Tunnel-Token von cloudflared", () => {
    expect(
      maskCommand(["tunnel", "--no-autoupdate", "run", "--token", "eyJhIjoiYWJjZGVm", "--api-key=xyz"]),
    ).toEqual(["tunnel", "--no-autoupdate", "run", "--token", "***", "--api-key=***"]);
    expect(maskCommand(["node", "server.js", "--port", "3000"])).toEqual([
      "node",
      "server.js",
      "--port",
      "3000",
    ]);
    // Ein Schlüssel, der ohne Flag dasteht, wird trotzdem erkannt.
    expect(maskCommand(["run", "abcdef0123456789ABCDEF0123456789"])).toEqual(["run", "***"]);
  });
});
