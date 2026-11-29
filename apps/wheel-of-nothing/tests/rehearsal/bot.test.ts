import { describe, expect, it } from "vitest";
import { Bot } from "../../scripts/rehearsal/bot.ts";
import { createGame, toPublicState } from "../../src/engine/index.ts";
import type { ClockPreset, PublicState } from "../../src/protocol/types.ts";

function turn(clock: ClockPreset): PublicState {
  return {
    ...toPublicState(createGame({ settings: { clock } }), 0),
    phase: "TURN_IDLE",
    currentTeamId: "t1",
    board: { category: "Phrase", words: [[null]], hint: null, hintRevealed: false },
    consonantsLeft: true,
  };
}

describe("a rehearsal bot", () => {
  const alwaysIdle = new Bot({ idle: 1 });

  it("leaves a turn to the clock", () => {
    expect(alwaysIdle.decide(turn("relaxed"))).toBeNull();
  });

  it("never idles when there is no clock to move the turn on", () => {
    expect(alwaysIdle.decide(turn("off"))).not.toBeNull();
  });
});
