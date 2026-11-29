import { describe, expect, it } from "vitest";
import { fitTile } from "../../src/lib/fit-tile.ts";

/** Width of a word of `len` tiles, gaps included. */
const wordWidth = (len: number, tile: number) => len * tile + (len - 1) * tile * 0.1;

describe("fitTile", () => {
  const phone = { w: 320, h: 170 };

  it("keeps short words at the largest size", () => {
    expect(fitTile([3, 4], phone, 34)).toBe(34);
  });

  it("shrinks until every wrapped row fits the height", () => {
    const box = { w: 700, h: 120 };
    const tile = fitTile([19, 19, 19, 19], box, 110);
    expect(wordWidth(19, tile)).toBeLessThanOrEqual(box.w);
    // Each of these words needs a row to itself at this width.
    expect(wordWidth(19, tile) * 2).toBeGreaterThan(box.w);
    expect(4 * tile * 1.2 + 3 * tile * 0.22).toBeLessThanOrEqual(box.h);
  });

  it("shrinks below the usual minimum rather than clip a very long word", () => {
    const tile = fitTile([34], phone, 34);
    expect(wordWidth(34, tile)).toBeLessThanOrEqual(phone.w);
  });
});
