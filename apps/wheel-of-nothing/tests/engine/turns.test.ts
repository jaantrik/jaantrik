import { describe, expect, it } from "vitest";
import { Driver } from "./harness.ts";

function twoTeams() {
  const d = new Driver();
  const [a, b] = d.join("A", "B");
  d.send({ type: "start" }).setPuzzle("HELLO WORLD").clearFlash();
  return { d, a, b };
}

describe("wheel, letters and shields", () => {
  it("ignores actions while spinning or out of turn, and pays per letter", () => {
    const { d, a, b } = twoTeams();
    d.forceSpin(500);
    expect(d.state.phase).toBe("WHEEL_SPINNING");
    d.send({ type: "consonant", teamId: a, letter: "L" });
    expect(d.state.guessed).toEqual([]);

    d.advance(50);
    expect(d.state.phase).toBe("GUESS_CONSONANT");
    d.send({ type: "consonant", teamId: b, letter: "L" });
    expect(d.state.guessed).toEqual([]);

    d.send({ type: "consonant", teamId: a, letter: "L" });
    expect(d.team(a).roundBank).toBe(1500);
    expect(d.state.phase).toBe("TURN_IDLE");
    expect(d.cur.id).toBe(a);
  });

  it("hint costs 150 once per round; vowels cost 250", () => {
    const { d, a } = twoTeams();
    d.team(a).roundBank = 1500;
    d.send({ type: "hint", teamId: a });
    expect(d.team(a).roundBank).toBe(1350);
    expect(d.pub.board?.hint).toBe("a test hint");
    d.send({ type: "hint", teamId: a });
    expect(d.team(a).roundBank).toBe(1350);

    d.send({ type: "buyVowelStart", teamId: a }).send({ type: "vowel", teamId: a, letter: "O" });
    expect(d.team(a).roundBank).toBe(1100);
    expect(d.state.phase).toBe("TURN_IDLE");
    expect(d.cur.id).toBe(a);
  });

  it("FREE SPIN gives a shield that absorbs BANKRUPT; shields carry across rounds", () => {
    const { d, a } = twoTeams();
    d.team(a).roundBank = 1100;
    d.spinTo("FREE SPIN");
    expect(d.team(a).shields).toBe(1);
    expect(d.cur.id).toBe(a);

    d.spinTo("BANKRUPT");
    expect(d.team(a)).toMatchObject({ shields: 0, roundBank: 1100 });
    expect(d.cur.id).toBe(a);
    expect(d.fxTypes()).toContain("shield");
  });

  it("BANKRUPT without a shield empties the bank and passes; LOSE A TURN passes", () => {
    const { d, a, b } = twoTeams();
    d.team(a).roundBank = 1100;
    d.spinTo("BANKRUPT");
    expect(d.team(a).roundBank).toBe(0);
    expect(d.state.locked).toBe(true);
    d.advance(50);
    expect(d.cur.id).toBe(b);

    d.spinTo("LOSE A TURN").advance(50);
    expect(d.cur.id).toBe(a);
  });

  it("a missed letter passes the turn; a shield saves it", () => {
    const { d, a, b } = twoTeams();
    d.spinTo(100).send({ type: "consonant", teamId: a, letter: "Z" }).advance(50);
    expect(d.cur.id).toBe(b);

    d.team(b).shields = 1;
    d.spinTo(100).send({ type: "consonant", teamId: b, letter: "Q" });
    expect(d.cur.id).toBe(b);
    expect(d.team(b).shields).toBe(0);
    expect(d.state.spinValue).toBeNull();
  });

  it("blocks spinning with no consonants left and buying with no vowels left", () => {
    const d = new Driver();
    const [a] = d.join("A");
    d.send({ type: "start" }).setPuzzle("AEIOU").clearFlash();
    d.send({ type: "spin", teamId: a });
    expect(d.state.phase).toBe("TURN_IDLE");
    expect(d.pub.banner.text).toMatch(/Only vowels left/);

    d.setPuzzle("BCD");
    d.team(a).roundBank = 1000;
    d.send({ type: "buyVowelStart", teamId: a });
    expect(d.state.phase).toBe("TURN_IDLE");
  });

  it("an offline team's phone can't act, but the result of its spin still applies", () => {
    const { d, a } = twoTeams();
    d.forceSpin(500);
    d.send({ type: "disconnected", teamId: a });
    d.advance(50);
    expect(d.state.phase).toBe("GUESS_CONSONANT");
    expect(d.cur.id).toBe(a);
    d.send({ type: "consonant", teamId: a, letter: "L" });
    expect(d.state.guessed).toEqual([]);
  });

  it("host skip passes the turn at once", () => {
    const { d, b } = twoTeams();
    d.send({ type: "skipTurn" });
    expect(d.cur.id).toBe(b);
    expect(d.pub.flash?.text).toBe("Host skipped A.");
  });

  it("skips long-offline teams but not briefly offline ones", () => {
    const d = new Driver();
    const [a, b, c] = d.join("A", "B", "C");
    d.send({ type: "start" }).setPuzzle("HELLO");
    d.send({ type: "disconnected", teamId: b });
    d.send({ type: "pass", teamId: a }).advance(50);
    expect(d.cur.id).toBe(b); // only just offline

    d.send({ type: "skipTurn" });
    d.now += 60_000;
    d.send({ type: "pass", teamId: c }).advance(50);
    expect(d.cur.id).toBe(a);
    d.send({ type: "pass", teamId: a }).advance(50);
    expect(d.cur.id).toBe(c); // b is long gone
  });
});
