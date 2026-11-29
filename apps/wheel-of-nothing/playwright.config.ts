// End-to-end tests in real browsers (not part of `pnpm test`). Uses the system Chrome by
// default (PW_CHANNEL=chromium to use Playwright's own browser instead).
//
// - `pnpm test:e2e`: against `next dev` and the dev-only mock room server.
// - `pnpm test:e2e:worker`: the full game against the built pages and the real Worker in
//   `wrangler dev`. Needs `.dev.vars` (see `.dev.vars.example`) and network access for
//   Turnstile's test widget. Only the game specs run: the layout specs need the mock's
//   timer hooks.

import { defineConfig } from "@playwright/test";

export const WEB_PORT = 3210;
export const MOCK_PORT = 8790;
/** Game timers run this many times faster in the mock room. */
export const SPEED = 10;
export const WORKER_PORT = 8787;

const worker = process.env["E2E_TARGET"] === "worker";
const port = worker ? WORKER_PORT : WEB_PORT;
const gameUrl = `http://localhost:${port}/games/wheel-of-nothing/`;

export default defineConfig({
  testDir: "e2e",
  // The host specs would also run the Worker into its limit on new rooms per minute.
  testIgnore: worker ? ["layout.spec.ts", "host.spec.ts"] : [],
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: gameUrl,
    channel: process.env["PW_CHANNEL"] ?? "chrome",
    trace: "retain-on-failure",
  },
  webServer: worker
    ? {
        command: `pnpm run build && pnpm exec wrangler dev --port ${WORKER_PORT}`,
        url: gameUrl,
        timeout: 180_000,
        reuseExistingServer: false,
      }
    : [
        {
          command: `node --experimental-transform-types --disable-warning=ExperimentalWarning scripts/mock-room-server.ts --port ${MOCK_PORT} --speed ${SPEED}`,
          url: `http://localhost:${MOCK_PORT}/__mock/health`,
          reuseExistingServer: false,
        },
        {
          command: `next dev --port ${WEB_PORT}`,
          url: gameUrl,
          env: { NEXT_PUBLIC_ROOM_ORIGIN: `http://localhost:${MOCK_PORT}` },
          timeout: 180_000,
          reuseExistingServer: false,
        },
      ],
});
