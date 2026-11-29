// The host screen at every viewport from plan 8.6: lobby (with and without the Wi-Fi card),
// active game, round over and podium. No two cards may overlap, nothing may stick out or
// scroll sideways, and only the lobby may scroll vertically. Players are lightweight bots
// on the room socket, so a full room (8 teams) is cheap.

import { expect, test, type Page } from "@playwright/test";
import { WebSocket } from "ws";
import { parseServerMessage } from "../src/client/server-message.ts";
import { MAX_TEAM_NAME } from "../src/engine/constants.ts";
import { MAX_CLIENT_FRAME, type ClientMessage } from "../src/protocol/messages.ts";
import type { PublicState } from "../src/protocol/types.ts";
import { candidates, createRoom, expectCleanLayout, holdTimers, MOCK } from "./helpers.ts";

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  // A 16:10 laptop once browser chrome takes its share (the owner's screenshot, D2).
  { width: 1440, height: 760 },
] as const;

const NAMES = [
  "The Spinners",
  "Vowel Movement",
  "Grandma's Gang",
  "Consonant Crew",
  "Quiz in My Pocket",
  "Free Spinners",
  "Wordy Birds",
  "Last Place Legends",
];

class Bot {
  state: PublicState | null = null;
  teamId: string | null = null;
  closed = false;
  private constructor(private readonly ws: WebSocket) {
    ws.on("close", () => (this.closed = true));
    ws.on("message", (data: Buffer) => {
      const m = parseServerMessage(data.toString("utf8"));
      if (m?.type === "state") this.state = m.state;
      if (m?.type === "you") this.teamId = m.teamId;
    });
  }

  static async join(code: string, name: string): Promise<Bot> {
    const bot = await Bot.connect(code);
    bot.send({ type: "join", teamName: name });
    return bot;
  }

  /** A phone that has said hello but has no team. */
  static async connect(code: string): Promise<Bot> {
    const ws = new WebSocket(
      `${MOCK.replace("http", "ws")}/games/wheel-of-nothing/api/rooms/${code}/ws`,
    );
    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    const bot = new Bot(ws);
    bot.send({ type: "hello", v: 1, role: "player" });
    return bot;
  }

  sendRaw(frame: string): void {
    this.ws.send(frame);
  }

  send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message));
  }

  get myTurn(): boolean {
    const s = this.state;
    return !!s && s.currentTeamId === this.teamId && s.phase === "TURN_IDLE" && !s.locked;
  }

  close(): void {
    this.ws.close();
  }
}

async function eachViewport(page: Page, what: string, mayScroll: boolean): Promise<void> {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    // Retried while ResizeObservers and fitted text settle.
    await expect(async () => {
      await expectCleanLayout(page, `${what} at ${vp.width}×${vp.height}`, { mayScroll });
    }).toPass({ timeout: 5000 });
  }
}

async function until(check: () => boolean, what: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

// The mock is a dev tool, but one bad frame mustn't take every room (and `dev:mock`) down.
test("the mock survives an oversized frame", async ({ page }) => {
  const code = await createRoom(page);
  const rude = await Bot.join(code, "Rude");
  rude.sendRaw("x".repeat(MAX_CLIENT_FRAME + 1));
  await until(() => rude.closed, "the socket to close");
  const polite = await Bot.join(code, "Polite");
  await until(() => polite.teamId !== null, "another team to join");
  polite.close();
});

// A reclaim the phone gave up on by joining another team can no longer be approved.
test("the mock drops a reclaim once the phone joins a team", async ({ page }) => {
  const code = await createRoom(page);
  const owner = await Bot.join(code, "Owls");
  await until(() => owner.teamId !== null, "the first team");
  const asker = await Bot.connect(code);
  asker.send({ type: "reclaim", teamId: owner.teamId ?? "" });
  await expect(page.getByText(/wants to take over/)).toBeVisible();
  asker.send({ type: "join", teamName: "Bats" });
  await expect(page.getByText(/wants to take over/)).toBeHidden();
  owner.close();
  asker.close();
});

for (const teams of [3, 8]) {
  test(`host screen layout with ${teams} teams`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS[0]);
    // Stable screens for measuring.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const code = await createRoom(page);

    // Long names on purpose: they must truncate, not push cards into each other.
    const bots = await Promise.all(
      NAMES.slice(0, teams).map((n, i) =>
        Bot.join(code, i === 0 ? `${n} Extraordinaire`.slice(0, MAX_TEAM_NAME) : n),
      ),
    );
    await expect(page.locator(".lobby-team")).toHaveCount(teams);
    await eachViewport(page, "lobby", true);

    await page.setViewportSize(VIEWPORTS[0]);
    await page.getByRole("button", { name: /add wi-fi qr/i }).click();
    await page.getByLabel("Network name").fill("Layout Test Network");
    await page.getByRole("button", { name: "Show QR" }).click();
    await eachViewport(page, "lobby with Wi-Fi", true);

    // One round keeps the test short; the clock is off so bots never time out.
    await page.getByRole("button", { name: "Game settings" }).click();
    const dialog = page.getByRole("dialog", { name: /game settings/i });
    await dialog.getByText("Off", { exact: true }).click();
    await dialog.getByRole("spinbutton", { name: "Rounds" }).fill("1");
    await dialog.getByRole("spinbutton", { name: "Rounds" }).press("Enter");
    await dialog.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: /start game/i }).click();
    await expect(page.locator(".team-card")).toHaveCount(teams);
    await eachViewport(page, "game", false);

    // Solve, holding the room's timers so the short round-over screen can be measured.
    const current = () => bots.find((b) => b.myTurn);
    await until(() => current() !== undefined, "a turn");
    const first = current();
    if (!first?.state?.board) throw new Error("no board");
    const guesses = candidates(first.state.board.category, first.state.board.words);
    expect(guesses.length).toBeGreaterThan(0);

    for (const guess of guesses) {
      await until(
        () => current() !== undefined || bots[0]?.state?.phase === "ROUND_OVER",
        "a turn",
      );
      const bot = current();
      if (!bot) break;
      bot.send({ type: "solveStart" });
      await until(() => bot.state?.phase === "SOLVING", "solving");
      await holdTimers(code, true);
      bot.send({ type: "solve", guess });
      await until(
        () => bot.state?.phase === "ROUND_OVER" || bot.state?.locked === true,
        "the answer",
      );
      if (bot.state?.phase === "ROUND_OVER") break;
      await holdTimers(code, false);
    }
    await expect(page.getByText("Puzzle solved!")).toBeVisible();
    await eachViewport(page, "round over", false);
    await holdTimers(code, false);

    await expect(page.getByRole("heading", { name: /final results/i })).toBeVisible();
    await page.waitForTimeout(1500); // podium rise animation (reduced, but let it land)
    await eachViewport(page, "podium", false);

    for (const b of bots) b.close();
  });
}
