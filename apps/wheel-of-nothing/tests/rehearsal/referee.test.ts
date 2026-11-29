// The referee has to fail on a broken room, or a clean rehearsal proves nothing.

import { describe, expect, it } from "vitest";
import { Referee } from "../../scripts/rehearsal/referee.ts";
import { createGame, toPublicState } from "../../src/engine/index.ts";
import type { PublicState, PublicTeam } from "../../src/protocol/types.ts";

function team(id: string, over: Partial<PublicTeam> = {}): PublicTeam {
  return {
    id,
    name: id.toUpperCase(),
    color: "#000000",
    connected: true,
    roundBank: 0,
    total: 0,
    shields: 0,
    inGame: true,
    inPlay: true,
    ...over,
  };
}

/** A turn in round 1 between teams a and b, with one letter showing. */
function playing(over: Partial<PublicState> = {}): PublicState {
  return {
    ...toPublicState(createGame(), 0),
    phase: "TURN_IDLE",
    round: 1,
    teams: [team("a"), team("b")],
    gameTeamIds: ["a", "b"],
    activeTeamIds: ["a", "b"],
    currentTeamId: "a",
    nextTeamId: "b",
    board: { category: "Phrase", words: [["A", null]], hint: null, hintRevealed: false },
    guessed: ["A"],
    spinsLeft: 3,
    ...over,
  };
}

const countdown = { label: "Next", remainingMs: 1000, totalMs: 1000 };

/** Round 1 solved by team a for `payout`. */
function solved(payout = 500, over: Partial<PublicState> = {}, phrase = "AB"): PublicState {
  return playing({
    phase: "ROUND_OVER",
    countdown,
    teams: [team("a", { total: payout }), team("b")],
    roundResult: { teamId: "a", payout, boosted: true, phrase, tieBreaker: false },
    ...over,
  });
}

function violations(...states: PublicState[]): string {
  const referee = new Referee(20);
  for (const s of states) referee.check(s);
  return referee.violations.join("\n");
}

describe("the rehearsal referee", () => {
  it("accepts a turn that passes and a round that is solved", () => {
    expect(
      violations(
        playing(),
        playing({ locked: true, countdown }),
        playing({ currentTeamId: "b", nextTeamId: "a" }),
        solved(500, {
          currentTeamId: "b",
          teams: [team("a"), team("b", { total: 500 })],
          roundResult: { teamId: "b", payout: 500, boosted: true, phrase: "AB", tieBreaker: false },
        }),
      ),
    ).toBe("");
  });

  it("accepts Play Again after a one-round game", () => {
    const standings = [
      { id: "a", name: "A", color: "#000000", total: 500, place: 1 },
      { id: "b", name: "B", color: "#000000", total: 0, place: 2 },
    ];
    const over = solved(500, { phase: "GAME_OVER", currentTeamId: null, standings });
    expect(violations(playing(), solved(), over, playing())).toBe("");
  });

  it.each<[string, PublicState[]]>([
    ["negative round bank", [playing({ teams: [team("a", { roundBank: -1 })] })]],
    ["negative total", [playing({ teams: [team("a", { total: -1 })] })]],
    ["is visible", [playing({ guessed: [] })]],
    [
      "hint is visible",
      [
        playing({
          board: { category: "Phrase", words: [[null]], hint: "psst", hintRevealed: false },
        }),
      ],
    ],
    ["answer is in the state", [playing({ roundResult: solved().roundResult })]],
    ["paused with no countdown", [playing({ locked: true })]],
    ["no countdown to the next round", [solved(500, { countdown: null })]],
    [
      "opened the round",
      [
        solved(),
        playing({ round: 2, teams: [team("a", { total: 500 }), team("b")], currentTeamId: "a" }),
      ],
    ],
    [
      "after reaching the spin cap",
      [playing({ spinsLeft: 0 }), playing({ phase: "WHEEL_SPINNING" })],
    ],
    [
      "not to NEXT UP",
      [
        playing({ teams: [team("a"), team("b"), team("c")] }),
        playing({ teams: [team("a"), team("b"), team("c")], currentTeamId: "c" }),
      ],
    ],
    ["total went 0 → 100", [playing(), playing({ teams: [team("a", { total: 100 }), team("b")] })]],
    ["expected 500", [playing(), solved(500, { teams: [team("a", { total: 600 }), team("b")] })]],
    ["outside their turn", [playing({ currentTeamId: "b", nextTeamId: "a" }), solved()]],
    ["below the minimum", [playing(), solved(100)]],
    [
      "on a bank of 900",
      [playing({ teams: [team("a", { roundBank: 900 }), team("b")] }), solved()],
    ],
    [
      "banks were not reset",
      [playing(), solved(500, { teams: [team("a", { total: 500 }), team("b", { roundBank: 9 })] })],
    ],
    ["repeated before the deck ran out", [playing(), solved(), playing({ round: 1 }), solved()]],
    [
      "standings are not sorted",
      [
        solved(),
        solved(500, {
          phase: "GAME_OVER",
          standings: [
            { id: "b", name: "B", color: "#000000", total: 0, place: 1 },
            { id: "a", name: "A", color: "#000000", total: 500, place: 2 },
          ],
        }),
      ],
    ],
    [
      "tie for first place",
      [
        solved(),
        solved(500, {
          phase: "GAME_OVER",
          standings: [
            { id: "a", name: "A", color: "#000000", total: 500, place: 1 },
            { id: "b", name: "B", color: "#000000", total: 500, place: 2 },
          ],
        }),
      ],
    ],
    ["standings list 0 of 2", [solved(), solved(500, { phase: "GAME_OVER", standings: [] })]],
  ])("reports: %s", (message, states) => {
    expect(violations(...states)).toContain(message);
  });

  it("allows a puzzle again once the deck has run out, but not straight away", () => {
    const referee = new Referee(2);
    const round = (phrase: string) => {
      referee.check(playing());
      return referee.check(solved(500, {}, phrase)).filter((v) => v.includes("repeated"));
    };
    expect(round("ONE")).toEqual([]);
    expect(round("TWO")).toEqual([]);
    expect(round("TWO")).toHaveLength(1);
    expect(round("ONE")).toEqual([]);
  });
});
