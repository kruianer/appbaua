import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { appIconMetadata } from "./app-icon";

const PUBLIC = path.join(process.cwd(), "public");

describe("Icon für den Homebildschirm", () => {
  it("dev und prod haben eigene Icons und Namen", () => {
    expect(appIconMetadata("https://dev.appbaua.com")).toMatchObject({
      manifest: "/icons/dev/manifest.webmanifest",
      icons: { apple: { url: "/icons/dev/apple-touch-icon.png" } },
      appleWebApp: { title: "appbaua dev" },
    });
    for (const origin of ["https://app.appbaua.com", "", undefined]) {
      expect(appIconMetadata(origin)).toMatchObject({
        manifest: "/icons/prod/manifest.webmanifest",
        appleWebApp: { title: "appbaua" },
      });
    }
  });

  it.each(["dev", "prod"])("%s: jede genannte Datei gibt es", (env) => {
    const manifest = JSON.parse(
      readFileSync(path.join(PUBLIC, "icons", env, "manifest.webmanifest"), "utf8"),
    ) as { icons: { src: string }[] };
    const files = [
      ...manifest.icons.map((i) => i.src),
      `/icons/${env}/apple-touch-icon.png`,
      `/icons/${env}/favicon.svg`,
    ];
    expect(files).toHaveLength(5);
    for (const f of files) {
      expect(f.startsWith(`/icons/${env}/`)).toBe(true);
      expect(existsSync(path.join(PUBLIC, f)), f).toBe(true);
    }
  });

  it("das Image bringt den Ordner public mit", () => {
    const dockerfile = readFileSync(path.join(process.cwd(), "Dockerfile"), "utf8");
    expect(dockerfile).toContain("COPY --from=builder /app/public ./public");
  });
});
