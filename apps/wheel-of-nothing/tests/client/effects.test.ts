import { describe, expect, it } from "vitest";
import { vibrationFor } from "../../src/lib/effects.ts";

describe("phone vibration", () => {
  it("buzzes only for the phone's own team", () => {
    expect(vibrationFor({ type: "turn", teamId: "t1" }, "t1")).toEqual([40, 40, 40]);
    expect(vibrationFor({ type: "turn", teamId: "t2" }, "t1")).toBeNull();
    expect(vibrationFor({ type: "turn", teamId: "t1" }, null)).toBeNull();
  });

  it("follows the effect table", () => {
    const me = "t1";
    expect(vibrationFor({ type: "correct", letter: "T", count: 2, teamId: me }, me)).toBe(60);
    expect(vibrationFor({ type: "freeSpin", teamId: me }, me)).toBe(60);
    expect(vibrationFor({ type: "solve", teamId: me, payout: 900 }, me)).toBe(60);
    for (const type of ["bankrupt", "loseTurn", "timeUp"] as const) {
      expect(vibrationFor({ type, teamId: me }, me)).toEqual([80, 60, 160]);
    }
    expect(vibrationFor({ type: "wrong", teamId: me, solve: true }, me)).toEqual([80, 60, 160]);
    expect(vibrationFor({ type: "shield", teamId: me }, me)).toBeNull();
    expect(vibrationFor({ type: "hint", teamId: me }, me)).toBeNull();
    expect(vibrationFor({ type: "gameOver", winnerId: me, teams: 2, rounds: 3 }, me)).toBeNull();
  });
});
