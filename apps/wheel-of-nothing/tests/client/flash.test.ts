import { describe, expect, it } from "vitest";
import { activeBanner, flashExpiresAt } from "../../src/client/flash.ts";
import { DEFAULT_SETTINGS, WHEEL_SEGMENTS } from "../../src/engine/index.ts";
import type { PublicState } from "../../src/protocol/types.ts";

function state(flash: PublicState["flash"]): PublicState {
  return {
    phase: "TURN_IDLE",
    round: 1,
    totalRounds: 5,
    isTieBreaker: false,
    settings: { ...DEFAULT_SETTINGS },
    teams: [],
    gameTeamIds: [],
    activeTeamIds: [],
    currentTeamId: null,
    nextTeamId: null,
    locked: false,
    countdown: null,
    turnClock: null,
    board: null,
    guessed: [],
    lastLetter: null,
    consonantsLeft: true,
    vowelsLeft: true,
    allRevealed: false,
    spinValue: null,
    spinsLeft: 3,
    wheel: { segments: WHEEL_SEGMENTS, spin: null },
    banner: { text: "default", tone: "go" },
    flash,
    roundResult: null,
    standings: null,
  };
}

describe("flash", () => {
  const s = state({ text: "✅ 2 × T!", tone: "go", remainingMs: 3000 });

  it("shows the flash until its remaining time runs out", () => {
    expect(activeBanner(s, 1000, 1000)).toEqual({ text: "✅ 2 × T!", tone: "go" });
    expect(activeBanner(s, 1000, 3999)).toEqual({ text: "✅ 2 × T!", tone: "go" });
  });

  it("falls back to the phase banner afterwards", () => {
    expect(activeBanner(s, 1000, 4000)).toEqual({ text: "default", tone: "go" });
  });

  it("counts from when the state arrived, not from the server's clock", () => {
    expect(flashExpiresAt(s, 50_000)).toBe(53_000);
  });

  it("shows the banner when there is no flash", () => {
    expect(activeBanner(state(null), 0, 0)).toEqual({ text: "default", tone: "go" });
    expect(flashExpiresAt(state(null), 0)).toBeNull();
  });
});
