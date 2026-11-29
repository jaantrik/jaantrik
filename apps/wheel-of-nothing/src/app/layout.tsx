import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { DEFAULT_TAGLINE } from "../content/taglines.ts";
import { GAME_DESCRIPTION, GAME_NAME, GAME_URL, SITE_URL } from "./site.ts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${GAME_NAME}: ${DEFAULT_TAGLINE}`, template: `%s · ${GAME_NAME}` },
  description: GAME_DESCRIPTION,
  applicationName: GAME_NAME,
  alternates: { canonical: GAME_URL },
  openGraph: {
    type: "website",
    siteName: "Jaantrik",
    title: GAME_NAME,
    description: GAME_DESCRIPTION,
    url: GAME_URL,
  },
  twitter: { card: "summary_large_image", title: GAME_NAME, description: GAME_DESCRIPTION },
};

// Pinch zoom stays allowed (accessibility).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fff7ed",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
