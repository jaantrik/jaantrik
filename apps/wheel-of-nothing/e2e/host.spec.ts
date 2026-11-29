// Host screen details that don't need a game.

import { expect, test } from "@playwright/test";
import { createRoom } from "./helpers.ts";

test("the settings dialog keeps keyboard focus until it closes", async ({ page }) => {
  await createRoom(page);
  const open = page.getByRole("button", { name: "Game settings" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: /game settings/i });
  const done = dialog.getByRole("button", { name: "Done" });
  await expect(done).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(done).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
});

test("a network name keeps its spaces", async ({ page }) => {
  await createRoom(page);
  await page.getByRole("button", { name: /add wi-fi qr/i }).click();
  await page.getByLabel("Network name").fill("Guest ");
  await page.getByRole("button", { name: "Show QR" }).click();
  // A pattern, because string matching ignores the very space being checked.
  await expect(page.locator(".wifi-card svg title")).toHaveText(/^Wi-Fi QR code for Guest $/);
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByLabel("Network name")).toHaveValue("Guest ");
});

test("a room that arrives after the host has left is ignored", async ({ page }) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  await page.route(/\/api\/rooms$/, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await page.goto("host/");
  const create = page.getByRole("button", { name: /create a room/i });
  await expect(create).toBeEnabled({ timeout: 60_000 });
  await create.click();
  await page.getByRole("link", { name: "Enter a code" }).click();
  await expect(page.getByRole("heading", { name: "Join a game" })).toBeVisible();
  const answered = page.waitForResponse(
    (res) => res.url().endsWith("/api/rooms") && res.request().method() === "POST",
  );
  release();
  await answered;
  await page.waitForTimeout(500);
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByRole("heading", { name: "Join a game" })).toBeVisible();
});

test("blocked storage still lets a host run a room", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get: () => {
        throw new Error("blocked");
      },
    });
  });
  await createRoom(page);
  await expect(page.getByRole("button", { name: /start game/i })).toBeVisible();
});
