// Web Analytics belongs on the live site's landing, rules and privacy pages only, never on the
// host or phone screens. The pages come from the local server under the production address, with
// a stand-in for Cloudflare's script, so nothing leaves the machine. It needs the built pages
// (`next dev` doesn't start up under another address), so run it with `pnpm test:e2e:worker`.

import type { Page } from "@playwright/test";
import { GAME_PATH, SITE_URL } from "../src/app/site.ts";
import { BEACON_SRC } from "../src/client/analytics.ts";
import { expect, test } from "./fixtures.ts";

const LIVE = `${SITE_URL}${GAME_PATH}/`;

/** Serve the production address from the local server, and record each load of the beacon. */
async function asLiveSite(page: Page, localOrigin: string): Promise<string[]> {
  const loads: string[] = [];
  const context = page.context();
  await context.route(`${SITE_URL}/**`, async (route) => {
    const url = route.request().url().replace(SITE_URL, localOrigin);
    await route.fulfill({ response: await route.fetch({ url }) });
  });
  // No room exists here; keep the pages' sockets off the network.
  await context.routeWebSocket(/^wss:\/\/jaantrik\.dev\//, () => {});
  await context.route(BEACON_SRC, async (route) => {
    loads.push(page.url());
    await route.fulfill({
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: "",
    });
  });
  return loads;
}

const beacon = (page: Page) => page.locator(`script[src="${BEACON_SRC}"]`);

test("local and preview pages load no analytics", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("", { waitUntil: "networkidle" });
  const hosts = requests.map((url) => new URL(url).hostname);
  expect(hosts.filter((host) => /(^|\.)cloudflareinsights\.com$/.test(host))).toEqual([]);
});

test.describe("on the live site", () => {
  test.skip(process.env["E2E_TARGET"] !== "worker", "Needs the built pages.");

  test("the landing, rules and privacy pages load analytics", async ({ page, baseURL }) => {
    const loads = await asLiveSite(page, new URL(baseURL ?? "").origin);
    for (const path of ["", "how-to-play/", "privacy/"]) {
      await page.goto(`${LIVE}${path}`);
      await expect(beacon(page)).toHaveCount(1);
    }
    expect(loads).toHaveLength(3);
  });

  for (const screen of ["host", "play"]) {
    test(`the ${screen} screen loads no analytics, even from the landing page`, async ({
      page,
      baseURL,
    }) => {
      const loads = await asLiveSite(page, new URL(baseURL ?? "").origin);
      await page.goto(LIVE);
      await expect(beacon(page)).toHaveCount(1);
      await page.locator(`a[href="${GAME_PATH}/${screen}/"]`).first().click();
      await page.waitForURL(`${LIVE}${screen}/`);
      await page.waitForLoadState("networkidle");
      // A fresh document: the landing page's script didn't come along.
      await expect(beacon(page)).toHaveCount(0);
      expect(loads).toEqual([LIVE]);
    });
  }
});
