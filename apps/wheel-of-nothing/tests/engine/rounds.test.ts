import { describe, expect, it } from "vitest";
import { Driver } from "./harness.ts";

function solveAs(d: Driver, teamId: string) {
  d.state.turnIndex = d.state.activeTeamIds.indexOf(teamId);
  const phrase = d.state.puzzle?.phrase ?? "";
  d.send({ type: "solveStart", teamId }).send({ type: "solve", teamId, guess: phrase });
}

describe("solving, rounds, tie-breaker and play again", () => {
  it("a wrong solve keeps the bank and passes the turn", () => {
    const d = new Driver();
    const [a, b] = d.join("A", "B");
    d.send({ type: "start" });
    d.team(a).roundBank = 700;
    d.send({ type: "solveStart", teamId: a }).send({ type: "solve", teamId: a, guess: "nope" });
    expect(d.state.locked).toBe(true);
    expect(d.pub.flash?.text).toBe('❌ "NOPE" is not it! Turn passes.');
    d.advance(50);
    expect(d.team(a).roundBank).toBe(700);
    expect(d.cur.id).toBe(b);
  });

  it("an empty guess is ignored and stays in SOLVING", () => {
    const d = new Driver();
    const [a] = d.join("A");
    d.send({ type: "start" }).send({ type: "solveStart", teamId: a });
    d.send({ type: "solve", teamId: a, guess: " !?! " });
    expect(d.state.phase).toBe("SOLVING");
  });

  it("messy input solves; a low bank gets the 500 minimum; everyone's bank resets", () => {
    const d = new Driver();
    const [a, b] = d.join("A", "B");
    d.send({ type: "start" }).setPuzzle("DATE NIGHT");
    d.team(a).roundBank = 300;
    d.team(b).roundBank = 900;
    d.send({ type: "solveStart", teamId: a });
    d.send({ type: "solve", teamId: a, guess: "  date   night!! " });
    expect(d.state.phase).toBe("ROUND_OVER");
    expect(d.team(a).total).toBe(500);
    expect(d.state.roundResult).toMatchObject({ payout: 500, boosted: true, phrase: "DATE NIGHT" });
    expect(d.team(b).roundBank).toBe(0);
    expect(d.pub.countdown?.label).toBe("Round 2");
    expect(d.fxTypes()).toContain("solve");
  });

  it("joined words are wrong: spaces between words matter", () => {
    const d = new Driver();
    const [a] = d.join("A");
    d.send({ type: "start" }).setPuzzle("DATE NIGHT");
    d.send({ type: "solveStart", teamId: a }).send({
      type: "solve",
      teamId: a,
      guess: "DATENIGHT",
    });
    expect(d.state.phase).not.toBe("ROUND_OVER");
  });

  it("revealing every letter doesn't end the round: someone must solve", () => {
    const d = new Driver();
    const [a] = d.join("A");
    d.send({ type: "start" }).setPuzzle("BOB").clearFlash();
    d.team(a).roundBank = 1000;
    d.spinTo(100).send({ type: "consonant", teamId: a, letter: "B" });
    d.send({ type: "buyVowelStart", teamId: a }).send({ type: "vowel", teamId: a, letter: "O" });
    expect(d.pub.allRevealed).toBe(true);
    expect(d.state.phase).toBe("TURN_IDLE");
    expect(d.pub.banner.text).toMatch(/SOLVE IT/);
  });

  it("plays all rounds, breaks a tie with sudden death, then plays again", () => {
    const d = new Driver();
    const [a, b, c] = d.join("A", "B", "C");
    d.send({ type: "start" });
    const seen = new Set([d.state.puzzle?.index]);
    for (let r = 1; r <= 5; r++) {
      expect(d.state.round).toBe(r);
      solveAs(d, r === 5 ? c : d.cur.id);
      if (r < 5) {
        d.send({ type: "nextRound" });
        expect(seen.has(d.state.puzzle?.index)).toBe(false);
        seen.add(d.state.puzzle?.index);
      }
    }
    d.team(a).total = 100;
    d.team(b).total = 2000;
    d.team(c).total = 2000;
    d.send({ type: "nextRound" });
    expect(d.state.isTieBreaker).toBe(true);
    expect(d.state.activeTeamIds.toSorted()).toEqual([b, c].toSorted());
    expect(d.fxTypes()).toContain("tieBreaker");
    expect(d.pub.flash?.text).toMatch(/Sudden death/);
    expect(d.pub.teams.find((t) => t.id === a)?.inPlay).toBe(false);

    const winner = d.cur.id;
    solveAs(d, winner);
    expect(d.pub.countdown?.label).toBe("Final results");
    d.send({ type: "nextRound" });
    expect(d.state.phase).toBe("GAME_OVER");
    expect(d.state.standings?.[0]?.id).toBe(winner);
    expect(d.state.standings).toHaveLength(3);
    expect(d.fx.at(-1)).toMatchObject({ type: "gameOver", winnerId: winner });

    d.send({ type: "playAgain" });
    expect(d.state.round).toBe(1);
    expect(d.state.teams.every((t) => t.total === 0)).toBe(true);
    expect(seen.has(d.state.puzzle?.index)).toBe(false);
  });

  it("announces the game's size even if a reset arrives as the last round ends", () => {
    const d = new Driver({ settings: { totalRounds: 1 } });
    const [a] = d.join("A", "B");
    d.send({ type: "start" });
    solveAs(d, a);
    // The last round is due to end, but the reset gets there before the alarm.
    d.now += d.state.settings.roundOverAutoAdvanceMs;
    d.send({ type: "resetLobby" });
    expect(d.state.phase).toBe("LOBBY");
    expect(d.fx.at(-1)).toMatchObject({ type: "gameOver", teams: 2, rounds: 1 });
  });

  it("the sudden-death solver wins even when a 0 bonus leaves totals level", () => {
    const d = new Driver({ settings: { totalRounds: 1, minSolveBonus: 0 } });
    const [a, b] = d.join("A", "B");
    d.send({ type: "start" });
    d.team(a).total = 1000;
    d.team(b).total = 1000;
    d.state.phase = "ROUND_OVER";
    d.send({ type: "nextRound" });
    expect(d.state.isTieBreaker).toBe(true);
    solveAs(d, b); // pays 0: totals stay level
    d.send({ type: "nextRound" });
    expect(d.state.standings?.map((s) => s.id)).toEqual([b, a]);
  });

  it("round-over auto-advances after the countdown", () => {
    const d = new Driver({ settings: { roundOverAutoAdvanceMs: 1000 } });
    const [a] = d.join("A");
    d.send({ type: "start" });
    solveAs(d, a);
    d.advance(999);
    expect(d.state.round).toBe(1);
    d.advance(1);
    expect(d.state.round).toBe(2);
  });

  it("a unique leader after the last round ends the game", () => {
    const d = new Driver({ settings: { totalRounds: 1 } });
    const [a] = d.join("A", "B");
    d.send({ type: "start" });
    solveAs(d, a);
    expect(d.pub.countdown?.label).toBe("Final results");
    d.send({ type: "nextRound" });
    expect(d.state.phase).toBe("GAME_OVER");
  });
});

describe("puzzle deck", () => {
  it("never repeats until the deck runs out, and never repeats the last puzzle on reshuffle", () => {
    const d = new Driver({ settings: { totalRounds: 10 } });
    d.join("A");
    const n = d.deck.length;
    let last = -1;
    const firstLap = new Set<number>();
    d.send({ type: "start" });
    for (let i = 0; i < n * 3; i++) {
      const idx = d.state.puzzle?.index ?? -1;
      expect(idx).not.toBe(last);
      if (i < n) firstLap.add(idx);
      last = idx;
      d.send({ type: "resetLobby" }).send({ type: "start" });
    }
    expect(firstLap.size).toBe(n);
  });
});
