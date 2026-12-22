import type { Metadata } from "next";
import { isDevOrigin } from "./proof-access";

// Icon und Name am Homebildschirm. Die Dateien liegen je Umgebung unter
// public/icons/ und entstehen mit scripts/make-icons.mjs.

/** Die Icon-Angaben für den Seitenkopf: dev an einer dev-Adresse, sonst prod. */
export function appIconMetadata(
  origin: string | null | undefined,
): Pick<Metadata, "manifest" | "icons" | "appleWebApp"> {
  const dev = isDevOrigin(origin);
  const base = `/icons/${dev ? "dev" : "prod"}`;
  return {
    manifest: `${base}/manifest.webmanifest`,
    icons: {
      icon: { url: `${base}/favicon.svg`, type: "image/svg+xml" },
      apple: { url: `${base}/apple-touch-icon.png`, sizes: "180x180" },
    },
    // Der Name unter dem Icon am iPhone.
    appleWebApp: { capable: true, title: dev ? "appbaua dev" : "appbaua", statusBarStyle: "default" },
  };
}
