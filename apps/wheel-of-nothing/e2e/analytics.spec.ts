// Runs the real Web Analytics beacon, as the live site would, and reads everything it tries to
// send. The pages come from the local server under the production address, and nothing reaches
// Cloudflare's collector. The beacon script is downloaded from Cloudflare, so the check is
// skipped, not failed, when that isn't possible. It needs the built pages (`next dev` doesn't
// start up under another address), so run it with `pnpm test:e2e:worker`.

import type { APIRequestContext, Page } from "@playwright/test";
import { GAME_PATH, SITE_URL } from "../src/app/site.ts";
import { BEACON_SRC } from "../src/client/analytics.ts";
import { expect, test } from "./fixtures.ts";

const CODE = "QXZ739";
const COLLECTOR = "https://cloudflareinsights.com/";
const LIVE = `${SITE_URL}${GAME_PATH}/`;

/** The real beacon script, or null if Cloudflare can't serve it right now. */
async function downloadBeacon(request: APIRequestContext) {
  try {
    const response = await request.get(BEACON_SRC, { timeout: 10_000 });
    return response.ok() ? await response.text() : null;
  } catch {
    return null;
  }
}

/** Serve the production address from the local server, and catch what the beacon sends. */
async function asLiveSite(page: Page, localOrigin: string): Promise<string[]> {
  const sent: string[] = [];
  const context = page.context();
  await context.route(`${SITE_URL}/**`, async (route) => {
    const url = route.request().url().replace(SITE_URL, localOrigin);
    await route.fulfill({ response: await route.fetch({ url }) });
  });
  // No room exists here; keep the pages' sockets off the network.
  await context.routeWebSocket(/^wss:\/\/jaantrik\.dev\//, () => {});
  await context.route(`${COLLECTOR}**`, async (route) => {
    const request = route.request();
    if (request.method() === "POST") sent.push(`${request.url()} ${request.postData() ?? ""}`);
    await route.fulfill({
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": SITE_URL,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "content-type",
      },
    });
  });
  return sent;
}

test("local and preview pages load no analytics", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("", { waitUntil: "networkidle" });
  const hosts = requests.map((url) => new URL(url).hostname);
  expect(hosts.filter((host) => /(^|\.)cloudflareinsights\.com$/.test(host))).toEqual([]);
});

for (const screen of ["play", "host"]) {
  test(`analytics never receives the room code from the ${screen} screen`, async ({
    page,
    baseURL,
    request,
  }) => {
    test.skip(process.env["E2E_TARGET"] !== "worker", "Needs the built pages.");
    const script = await downloadBeacon(request);
    test.skip(script === null, "Cloudflare's beacon script is unreachable.");
    const sent = await asLiveSite(page, new URL(baseURL ?? "").origin);
    // The page gets the copy just downloaded, so it can't fail to load halfway through.
    await page.context().route(BEACON_SRC, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: script ?? "",
      }),
    );
    await page.goto(`${LIVE}${screen}/#${CODE}`);
    // Wait for each page's report before moving on: the beacon loads after the page does. Moving
    // from inside the page, as a link would, makes the address with the code the next referrer.
    const reported = () => expect.poll(() => sent.join("\n"));
    await reported().toContain(`"location":"${LIVE}${screen}/"`);
    await page.evaluate((url) => window.location.assign(url), `${LIVE}privacy/`);
    await reported().toContain(`"location":"${LIVE}privacy/"`);
    await reported().toContain(`"referrer":"${LIVE}${screen}/"`);
    expect(sent.join("\n").toUpperCase()).not.toContain(CODE);
  });
}
