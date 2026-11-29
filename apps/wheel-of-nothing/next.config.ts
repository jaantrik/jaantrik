import type { NextConfig } from "next";

/** Served at jaantrik.dev/games/wheel-of-nothing by a Cloudflare Worker (static assets). */
export const BASE_PATH = "/games/wheel-of-nothing";

const config: NextConfig = {
  output: "export",
  basePath: BASE_PATH,
  trailingSlash: true,
  reactStrictMode: true,
  // `next dev` would otherwise write an AGENTS.md into the app.
  agentRules: false,
  images: { unoptimized: true },
  // Type checking runs separately with the repo's TypeScript (`pnpm typecheck`).
  typescript: { ignoreBuildErrors: true },
  env: { NEXT_PUBLIC_BASE_PATH: BASE_PATH },
};

export default config;
