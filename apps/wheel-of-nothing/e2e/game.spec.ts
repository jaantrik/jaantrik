// A whole short game in real browsers: the host creates a room, phones join by link and by
// code, a lost phone reclaims its team, and the game is played to the podium. Along the way:
// Wi-Fi details never leave the host's browser and no puzzle text ships in a script.

import type { BrowserContext, Page } from "@playwright/test";
import { STALE_SOCKET_MS } from "../src/protocol/messages.ts";
import { expect, test } from "./fixtures.ts";
import { candidates, createRoom, readBoard, sampleDeck } from "./helpers.ts";

const WIFI_SSID = "E2E-Lounge-7731";
const WIFI_PASSWORD = "pw-e2e-9154-secret";

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

/** Every URL, request body and WebSocket frame a context sends, for the leak checks. */
function recordTraffic(context: BrowserContext, sent: string[]): void {
  context.on("request", (req) => {
    sent.push(req.url());
    const body = req.postData();
    if (body) sent.push(body);
  });
  context.on("page", (page) => watchSockets(page, sent));
}

function watchSockets(page: Page, sent: string[]): void {
  page.on("websocket", (ws) => {
    sent.push(ws.url());
    ws.on("framesent", (frame) => sent.push(String(frame.payload)));
  });
}

/** Effects the room announces once a spin has landed, whatever it landed on. */
const SPIN_RESULT = /"type":"fx","fx":\{"type":"(landed|freeSpin|bankrupt|loseTurn|shield)"/;

/** Every frame a page receives from the room, including after a reload. */
function recordReceived(page: Page, received: string[]): void {
  page.on("websocket", (ws) => {
    ws.on("framereceived", (frame) => received.push(String(frame.payload)));
  });
}

/** Script bodies served to a page, for the puzzle-leak check. */
function recordScripts(page: Page, scripts: Promise<string>[]): void {
  page.on("response", (res) => {
    if (res.request().resourceType() === "script") scripts.push(res.text().catch(() => ""));
  });
}

async function joinWithName(phone: Page, name: string): Promise<void> {
  await phone.getByLabel("Name your team").fill(name);
  await phone.getByRole("button", { name: /join the game/i }).click();
  await expect(phone.getByRole("heading", { name: "You're in!" })).toBeVisible();
}

/** The phone whose turn it is and that can act now, or null. */
async function phoneToAct(phones: Page[]): Promise<Page | null> {
  for (const p of phones) {
    const solve = p.getByRole("button", { name: /solve puzzle/i });
    if ((await solve.isVisible()) && (await solve.isEnabled())) return p;
  }
  return null;
}

test("host and two phones play a short game to the podium", async ({ newDevice }) => {
  const sent: string[] = [];
  const scripts: Promise<string>[] = [];

  // ── Host creates a room ──
  const hostContext = await newDevice("Host", { viewport: { width: 1440, height: 900 } });
  recordTraffic(hostContext, sent);
  const host = await hostContext.newPage();
  // The real Worker sends a content security policy; nothing the pages do may break it.
  const blocked: string[] = [];
  host.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) blocked.push(message.text());
  });
  watchSockets(host, sent);
  recordScripts(host, scripts);
  const received: string[] = [];
  recordReceived(host, received);
  const code = await createRoom(host);

  // ── Optional Wi-Fi QR: drawn locally, password hidden by default ──
  await host.getByRole("button", { name: /add wi-fi qr/i }).click();
  await host.getByLabel("Network name").fill(WIFI_SSID);
  await host.getByLabel("Password", { exact: true }).fill(WIFI_PASSWORD);
  await host.getByRole("button", { name: "Show QR" }).click();
  await expect(host.getByRole("img", { name: `Wi-Fi QR code for ${WIFI_SSID}` })).toBeVisible();
  await expect(host.getByTestId("wifi-password")).not.toHaveText(WIFI_PASSWORD);
  await host.getByRole("button", { name: "Show password" }).click();
  await expect(host.getByTestId("wifi-password")).toHaveText(WIFI_PASSWORD);

  // ── Settings: no clock (timers run 10× faster here) and a single round ──
  await host.getByRole("button", { name: "Game settings" }).click();
  const dialog = host.getByRole("dialog", { name: /game settings/i });
  await dialog.getByText("Off", { exact: true }).click();
  await dialog.getByRole("spinbutton", { name: "Rounds" }).fill("1");
  await dialog.getByRole("spinbutton", { name: "Rounds" }).press("Enter");
  await expect(dialog.getByRole("spinbutton", { name: "Rounds" })).toHaveValue("1");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(host.getByText("No turn clock")).toBeVisible();

  // ── Phone 1 joins by link, phone 2 by typing the code ──
  const p1Context = await newDevice("Phone 1", PHONE);
  recordTraffic(p1Context, sent);
  const p1 = await p1Context.newPage();
  recordScripts(p1, scripts);
  await p1.goto(`play/#${code}`);
  await joinWithName(p1, "Alpha Pack");

  const p2Context = await newDevice("Phone 2", PHONE);
  recordTraffic(p2Context, sent);
  const p2 = await p2Context.newPage();
  await p2.goto("play/");
  await p2.getByLabel(/room code/i).fill(code.toLowerCase());
  await p2.getByRole("button", { name: /join →/i }).click();
  await joinWithName(p2, "Beta Team");

  await expect(host.locator(".lobby-team")).toHaveCount(2);

  // ── A refreshed host screen resumes as host ──
  await host.reload();
  await expect(host.locator(".room-code")).toHaveText(code);
  await expect(host.locator(".lobby-team")).toHaveCount(2);

  // ── Alpha's phone is "lost": a new phone reclaims the team, the host approves ──
  const p3Context = await newDevice("Phone 3", PHONE);
  recordTraffic(p3Context, sent);
  const p3 = await p3Context.newPage();
  await p3.goto(`play/#${code}`);
  await p3.getByRole("button", { name: "Reclaim Alpha Pack" }).click();
  await p3.getByRole("button", { name: /yes, it's us/i }).click();
  await expect(host.getByText(/wants to take over/)).toContainText("Alpha Pack");
  // Still waiting once the request has reached the host.
  await p3.waitForTimeout(500);
  await expect(p3.getByText("Asking the host…")).toBeVisible();
  await host.getByRole("button", { name: "Allow" }).click();
  await expect(p3.getByRole("heading", { name: "You're in!" })).toBeVisible();
  await expect(p3.getByRole("heading", { name: "Alpha Pack" })).toBeVisible();
  // The old phone is told, instead of keeping buttons that do nothing (B11).
  await expect(p1.getByRole("heading", { name: "Another device took over" })).toBeVisible();

  // ── Start: settings lock for the game ──
  await host.getByRole("button", { name: /start game \(2 teams\)/i }).click();
  await expect(host.locator(".team-card")).toHaveCount(2);
  await expect(host.getByRole("button", { name: "Game settings" })).toHaveCount(0);

  const phones = [p3, p2];
  let spun = false;
  const tried = new Set<string>();
  const deadline = Date.now() + 90_000;
  while (!(await host.getByRole("heading", { name: /final results/i }).isVisible())) {
    expect(Date.now(), "game should finish").toBeLessThan(deadline);
    const phone = await phoneToAct(phones);
    if (!phone) {
      await host.waitForTimeout(100);
      continue;
    }
    if (!spun) {
      // One spin and a consonant, as a real turn would start.
      spun = true;
      await phone.getByRole("button", { name: /spin wheel/i }).click();
      // The messages about a spin flash by at this speed, so wait for the room's own result.
      const result = () => received.map((frame) => SPIN_RESULT.exec(frame)?.[1]).find(Boolean);
      await expect.poll(result).toBeDefined();
      if (result() === "landed") {
        await expect(phone.getByRole("heading", { name: /pick a consonant/i })).toBeVisible();
        await phone.locator(".letter-btn:not([disabled])").first().click();
      }
      continue;
    }
    const { category, words } = await readBoard(host);
    const guess = candidates(category, words).find((c) => !tried.has(c));
    expect(guess, `a sample phrase fits the ${category} board`).toBeDefined();
    if (!guess) break;
    tried.add(guess);
    await phone.getByRole("button", { name: /solve puzzle/i }).click();
    const box = phone.getByLabel("Type the full answer");
    await expect(box).toBeFocused();
    await box.fill(guess.toLowerCase());
    await phone.getByRole("button", { name: /submit answer/i }).click();
    await expect(
      host
        .getByText("Puzzle solved!")
        .or(host.getByText(/is not it/))
        .first(),
    ).toBeVisible();
  }

  // ── Podium on the TV, places on the phones ──
  await expect(host.getByRole("list", { name: "Podium" })).toBeVisible();
  await expect(p2.getByRole("heading", { name: /you finished #[12]/i })).toBeVisible();
  await expect(p3.getByRole("heading", { name: /you finished #[12]/i })).toBeVisible();

  // The podium's confetti starts shortly after.
  await host.waitForTimeout(1500);
  expect(blocked, "blocked by the content security policy").toEqual([]);

  // Play Again keeps the teams; Reset to Lobby goes back.
  await host.getByRole("button", { name: /play again/i }).click();
  await expect(host.locator(".team-card")).toHaveCount(2);
  await host.getByRole("button", { name: "Lobby ↺" }).click();
  await host.getByRole("button", { name: "Yes, reset" }).click();
  await expect(host.getByRole("button", { name: /start game/i })).toBeVisible();

  // ── Wi-Fi details never left the host's browser ──
  const traffic = sent.join("\n");
  expect(traffic).not.toContain(WIFI_SSID);
  expect(traffic).not.toContain(WIFI_PASSWORD);
  expect(traffic).not.toContain(encodeURIComponent(WIFI_SSID));

  // ── No puzzle text in any script the browser loaded ──
  const bundles = (await Promise.all(scripts)).join("\n");
  expect(bundles.length).toBeGreaterThan(0);
  for (const p of sampleDeck()) {
    if (p.phrase.includes(" ")) expect(bundles, "phrase in a script").not.toContain(p.phrase);
    expect(bundles, "hint in a script").not.toContain(p.hint);
  }

  await Promise.all([hostContext, p1Context, p2Context, p3Context].map((c) => c.close()));
});

test("a phone with an unknown code is told so", async ({ page }) => {
  await page.goto("play/#ZZZZZZ");
  await expect(page.getByRole("heading", { name: "No game with that code" })).toBeVisible();
});

test("a phone resumes after a refresh or a dropped connection", async ({ newDevice }) => {
  const hostContext = await newDevice("Host");
  const host = await hostContext.newPage();
  const code = await createRoom(host);
  const phoneContext = await newDevice("Phone", PHONE);
  const phone = await phoneContext.newPage();
  // Pass the room socket through, keeping a handle to cut it.
  const cuts: (() => Promise<void>)[] = [];
  let down = false;
  await phone.routeWebSocket(/\/api\/rooms\/[A-Z0-9]+\/ws$/, async (socket) => {
    if (down) {
      await socket.close();
      return;
    }
    socket.connectToServer();
    cuts.push(() => socket.close());
  });
  await phone.goto(`play/#${code}`);
  await joinWithName(phone, "Comeback Kids");

  await phone.reload();
  await expect(phone.getByRole("heading", { name: "Comeback Kids" })).toBeVisible();

  down = true;
  await cuts.at(-1)?.();
  await expect(phone.getByText("Reconnecting…")).toBeVisible();
  await expect(host.getByText("📵 Reconnecting")).toBeVisible();
  down = false;
  await expect(phone.getByText("Reconnecting…")).toBeHidden();
  await expect(host.getByText("✅ Ready")).toBeVisible();
  await expect(phone.getByRole("heading", { name: "Comeback Kids" })).toBeVisible();

  await Promise.all([hostContext.close(), phoneContext.close()]);
});

// Only the real room closes silent sockets, so this needs the worker target.
test("an idle phone stays online", async ({ newDevice }) => {
  test.skip(process.env["E2E_TARGET"] !== "worker", "needs the real room");
  const hostContext = await newDevice("Host");
  const host = await hostContext.newPage();
  const code = await createRoom(host);
  const first = await newDevice("Phone 1", PHONE);
  const p1 = await first.newPage();
  // A dropped phone reconnects within a second, so count sockets rather than rely on the list.
  let sockets = 0;
  p1.on("websocket", () => sockets++);
  await p1.goto(`play/#${code}`);
  await joinWithName(p1, "Quiet Ones");

  await host.waitForTimeout(STALE_SOCKET_MS + 5000);
  // The room only drops silent sockets when something else happens: a second phone joins.
  const second = await newDevice("Phone 2", PHONE);
  const p2 = await second.newPage();
  await p2.goto(`play/#${code}`);
  await joinWithName(p2, "Late Comers");

  await expect(host.locator(".lobby-team")).toHaveCount(2);
  await expect(host.getByText("✅ Ready")).toHaveCount(2);
  // Time for a socket the room had just closed to be replaced.
  await p1.waitForTimeout(2000);
  expect(sockets, "the idle phone kept its first socket").toBe(1);

  await Promise.all([hostContext, first, second].map((c) => c.close()));
});

test("pages are not indexed", async ({ page }) => {
  for (const path of ["host/", "play/"]) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  }
});
