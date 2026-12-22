import type { Metadata, Viewport } from "next";
import { appIconMetadata } from "../lib/app-icon";
import "./nocturne.css";

// dev und prod laufen aus demselben Build; Icon und Name hängen an APP_ORIGIN
// und müssen deshalb je Anfrage bestimmt werden, nicht beim Bauen.
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return {
    title: "appbaua — Coding-Worker",
    description: "Repos verwalten, die der autonome Worker bearbeitet.",
    ...appIconMetadata(process.env.APP_ORIGIN),
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#161826",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
