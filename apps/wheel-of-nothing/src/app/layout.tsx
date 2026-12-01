import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Analytics } from "../components/Analytics.tsx";
import { DEFAULT_TAGLINE } from "../content/taglines.ts";
import { GAME_DESCRIPTION, GAME_NAME, GAME_PATH, GAME_URL, SITE_URL } from "./site.ts";
import "./globals.css";

const OG_IMAGE = {
  url: `${GAME_PATH}/og.png`,
  width: 1200,
  height: 630,
  alt: "Wheel of Nothing: Spin Big. Win Literally Nothing.",
};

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
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: GAME_NAME,
    description: GAME_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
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
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
