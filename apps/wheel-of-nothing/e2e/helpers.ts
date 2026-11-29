import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { MOCK_PORT } from "../playwright.config.ts";

export const MOCK = `http://localhost:${MOCK_PORT}`;

export interface SamplePuzzle {
  category: string;
  phrase: string;
  hint: string;
}

function isPuzzle(v: unknown): v is SamplePuzzle {
  return (
    typeof v === "object" &&
    v !== null &&
    "category" in v &&
    "phrase" in v &&
    "hint" in v &&
    typeof v.category === "string" &&
    typeof v.phrase === "string" &&
    typeof v.hint === "string"
  );
}

/** The public sample deck the mock room deals from (tests may read it; browsers never do). */
export function sampleDeck(): SamplePuzzle[] {
  const raw: unknown = JSON.parse(
    readFileSync(join(import.meta.dirname, "../src/content/sample-puzzles.json"), "utf8"),
  );
  if (!Array.isArray(raw)) throw new Error("sample deck is not an array");
  return raw.filter(isPuzzle);
}

/** Phrases that fit a board: same category, word lengths and revealed letters. */
export function candidates(category: string, words: (string | null)[][]): string[] {
  return sampleDeck()
    .filter((p) => p.category === category)
    .map((p) => p.phrase)
    .filter((phrase) => {
      const ws = phrase.split(" ");
      return (
        ws.length === words.length &&
        ws.every(
          (w, i) =>
            w.length === words[i]?.length &&
            w.split("").every((ch, j) => {
              const shown = words[i]?.[j];
              return shown === null || shown === undefined || shown === ch;
            }),
        )
      );
    });
}

/** Read the host board back from its accessible label. */
export async function readBoard(
  host: Page,
): Promise<{ category: string; words: (string | null)[][] }> {
  const label = (await host.getByTestId("board").getAttribute("aria-label")) ?? "";
  const body = label.slice(label.indexOf(": ") + 2);
  const words = body
    .split(", next word: ")
    .map((w) => w.split(" ").map((ch) => (ch === "blank" ? null : ch)));
  const category = ((await host.locator(".category-badge").textContent()) ?? "").trim();
  return { category, words };
}

/** Create a room from the host page (Turnstile test key) and return its code. */
export async function createRoom(host: Page): Promise<string> {
  await host.goto("host/");
  const create = host.getByRole("button", { name: /create a room/i });
  await expect(create).toBeEnabled({ timeout: 60_000 });
  await create.click();
  await host.waitForFunction(() => /^#[A-Z0-9]{6}$/.test(window.location.hash));
  const code = (await host.evaluate(() => window.location.hash)).slice(1);
  await expect(host.locator(".room-code")).toHaveText(code);
  return code;
}

export async function holdTimers(code: string, hold: boolean): Promise<void> {
  const res = await fetch(`${MOCK}/__mock/rooms/${code}/${hold ? "freeze" : "unfreeze"}`, {
    method: "POST",
  });
  expect(res.ok).toBe(true);
}

export interface LayoutReport {
  overlaps: string[];
  clipped: string[];
  horizontalScroll: boolean;
  verticalScroll: boolean;
}

/**
 * Check every [data-card] block: no two (that aren't nested) overlap, none sticks out of
 * the viewport (or of its own scrolling row), and the page doesn't scroll sideways.
 */
export async function inspectLayout(page: Page): Promise<LayoutReport> {
  return page.evaluate(() => {
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, so it must be self-contained
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}` +
      (el.textContent ? ` "${el.textContent.trim().slice(0, 24)}"` : "");
    const cards = [...document.querySelectorAll("[data-card]")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    });
    const rects = cards.map((el) => ({ el, r: el.getBoundingClientRect() }));
    const overlaps: string[] = [];
    const TOLERANCE = 1;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        if (!a || !b || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > TOLERANCE && h > TOLERANCE) overlaps.push(`${name(a.el)} × ${name(b.el)}`);
      }
    }
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const pageScrolls = document.documentElement.scrollHeight > vh + TOLERANCE;
    const clipped: string[] = [];
    for (const { el, r } of rects) {
      // Cards in a sideways-scrolling row (portrait team cards) only need to fit vertically.
      const row = el.closest(".team-row");
      const scrollsSideways = row !== null && row.scrollWidth > row.clientWidth;
      const out =
        r.top < -TOLERANCE ||
        (!pageScrolls && r.bottom > vh + TOLERANCE) ||
        (!scrollsSideways && (r.left < -TOLERANCE || r.right > vw + TOLERANCE));
      if (out) clipped.push(name(el));
      // Content cut off inside the card itself.
      if (el.scrollHeight > el.clientHeight + 2 && getComputedStyle(el).overflowY === "hidden") {
        clipped.push(`${name(el)} (content cut off)`);
      }
    }
    return {
      overlaps,
      clipped,
      horizontalScroll: document.documentElement.scrollWidth > vw + TOLERANCE,
      verticalScroll: pageScrolls,
    };
  });
}

export async function expectCleanLayout(
  page: Page,
  what: string,
  { mayScroll }: { mayScroll: boolean },
): Promise<void> {
  const report = await inspectLayout(page);
  expect(report.overlaps, `${what}: overlapping cards`).toEqual([]);
  expect(report.clipped, `${what}: clipped cards`).toEqual([]);
  expect(report.horizontalScroll, `${what}: scrolls sideways`).toBe(false);
  if (!mayScroll) expect(report.verticalScroll, `${what}: scrolls vertically`).toBe(false);
}
