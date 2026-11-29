import { describe, expect, it } from "vitest";
import { Driver } from "./harness.ts";

function clocked() {
  const d = new Driver({ settings: { turnTimeLimitMs: 1000, solveTimeLimitMs: 3000 } });
  const ids = d.join("A", "B");
  d.send({ type: "start" }).setPuzzle("HELLO");
  return { d, a: ids[0], b: ids[1] };
}

function solveAs(d: Driver, id: string) {
  d.state.turnIndex = d.state.activeTeamIds.indexOf(id);
  d.send({ type: "solveStart", teamId: id });
  d.send({ type: "solve", teamId: id, guess: d.state.puzzle?.phrase ?? "" });
}

describe("countdowns and next up", () => {
  it("announces who's next and counts down the pause", () => {
    const d = new Driver();
    const [a, b] = d.join("A", "B");
    d.send({ type: "start" }).setPuzzle("HELLO");
    expect(d.pub.nextTeamId).toBe(b);
    expect(d.pub.countdown).toBeNull();

    d.spinTo(500).send({ type: "consonant", teamId: a, letter: "Z" });
    expect(d.pub.countdown).toEqual({ label: "Next up: B", remainingMs: 50, totalMs: 50 });
    d.advance(50);
    expect(d.pub.countdown).toBeNull();
    expect(d.cur.id).toBe(b);
  });

  it("the announced next team is the one that plays, even if a phone reconnects meanwhile (B4)", () => {
    const d = new Driver();
    const [a, b, c] = d.join("A", "B", "C");
    d.send({ type: "start" }).setPuzzle("HELLO");
    d.send({ type: "disconnected", teamId: b });
    d.now += 60_000;
    d.send({ type: "pass", teamId: a });
    expect(d.pub.nextTeamId).toBe(c);
    d.send({ type: "connected", teamId: b });
    d.advance(50);
    expect(d.cur.id).toBe(c);
  });

  it("a flash never outlasts the pause it belongs to (B6)", () => {
    const d = new Driver();
    const [a] = d.join("A", "B");
    d.send({ type: "start" }).setPuzzle("HELLO");
    d.send({ type: "pass", teamId: a });
    d.advance(50);
    expect(d.pub.flash).toBeNull();
  });
});

describe("turn clock", () => {
  it("runs on decisions, pauses while spinning, and is fresh for the letter pick", () => {
    const { d } = clocked();
    expect(d.pub.turnClock).toMatchObject({ remainingMs: 1000, totalMs: 1000 });
    d.forceSpin(500);
    expect(d.pub.turnClock).toBeNull();
    d.advance(50);
    expect(d.state.phase).toBe("GUESS_CONSONANT");
    expect(d.pub.turnClock).toMatchObject({ remainingMs: 1000 });
  });

  it("time's up passes the turn, clears the spin value, and never uses a shield", () => {
    const { d, a, b } = clocked();
    d.team(a).shields = 1;
    d.spinTo(500).advance(1000);
    expect(d.fxTypes()).toContain("timeUp");
    expect(d.state).toMatchObject({ locked: true, phase: "TURN_IDLE", spinValue: null });
    expect(d.pub.turnClock).toBeNull();
    expect(d.pub.countdown?.label).toBe("Next up: B");
    expect(d.team(a).shields).toBe(1);
    d.advance(50);
    expect(d.cur.id).toBe(b);
  });

  it("solving gets the longer limit, and stops the clock when solved", () => {
    const { d, a } = clocked();
    d.send({ type: "solveStart", teamId: a });
    expect(d.pub.turnClock?.remainingMs).toBe(3000);
    d.advance(2000);
    expect(d.cur.id).toBe(a);
    d.send({ type: "solve", teamId: a, guess: "hello" });
    expect(d.state.phase).toBe("ROUND_OVER");
    expect(d.pub.turnClock).toBeNull();
  });

  it("backing out of Buy Vowel or Solve doesn't restart the clock (B3)", () => {
    const { d, a, b } = clocked();
    d.team(a).roundBank = 1000;
    d.advance(600);
    d.send({ type: "buyVowelStart", teamId: a }).send({ type: "cancel", teamId: a });
    expect(d.pub.turnClock?.remainingMs).toBe(400);

    d.send({ type: "solveStart", teamId: a });
    d.advance(2000);
    d.send({ type: "cancel", teamId: a }); // decision time already used up
    expect(d.fxTypes()).toContain("timeUp");
    d.advance(50);
    expect(d.cur.id).toBe(b);
  });

  it("buying the hint doesn't reset the clock", () => {
    const { d, a } = clocked();
    d.team(a).roundBank = 1000;
    d.advance(300);
    d.send({ type: "hint", teamId: a });
    expect(d.pub.turnClock?.remainingMs).toBe(700);
  });

  it("is off when the host picks Off", () => {
    const d = new Driver({ settings: { clock: "relaxed", turnTimeLimitMs: 40_000 } });
    d.join("A");
    d.send({ type: "updateSettings", settings: { clock: "off" } }).send({ type: "start" });
    expect(d.pub.turnClock).toBeNull();
  });
});

describe("spin cap", () => {
  it("blocks spinning after N correct consonants; vowels, solving and passing still work", () => {
    const d = new Driver({ settings: { maxConsonantsPerTurn: 2 } });
    const [a, b] = d.join("A", "B");
    d.send({ type: "start" }).setPuzzle("HELLO WORLD").clearFlash();
    expect(d.pub.spinsLeft).toBe(2);

    d.spinTo("FREE SPIN");
    expect(d.pub.spinsLeft).toBe(2);
    d.spinTo(100).send({ type: "consonant", teamId: a, letter: "L" });
    d.spinTo(100).send({ type: "consonant", teamId: a, letter: "H" });
    expect(d.pub.spinsLeft).toBe(0);
    expect(d.pub.flash?.text).toMatch(/That's 2 in a row/);
    expect(d.cur.id).toBe(a);

    d.send({ type: "spin", teamId: a });
    expect(d.state.phase).toBe("TURN_IDLE");
    d.clearFlash();
    expect(d.pub.banner.text).toMatch(/no more spins/);

    const before = d.team(a).roundBank;
    d.send({ type: "buyVowelStart", teamId: a }).send({ type: "vowel", teamId: a, letter: "O" });
    expect(d.team(a).roundBank).toBe(before - 250);
    expect(d.state.guessed).toContain("O");
    expect(d.cur.id).toBe(a);

    d.send({ type: "pass", teamId: b });
    expect(d.state.locked).toBe(false);
    const bank = d.team(a).roundBank;
    d.send({ type: "pass", teamId: a });
    expect(d.pub.countdown?.label).toBe("Next up: B");
    d.advance(50);
    expect(d.cur.id).toBe(b);
    expect(d.team(a).roundBank).toBe(bank);
    expect(d.pub.spinsLeft).toBe(2);

    d.spinTo(100).send({ type: "consonant", teamId: b, letter: "W" });
    d.spinTo(100).send({ type: "consonant", teamId: b, letter: "R" });
    d.send({ type: "solveStart", teamId: b }).send({
      type: "solve",
      teamId: b,
      guess: "hello world",
    });
    expect(d.state.phase).toBe("ROUND_OVER");
  });

  it("0 means unlimited", () => {
    const d = new Driver({ settings: { maxConsonantsPerTurn: 0 } });
    d.join("A");
    d.send({ type: "start" });
    expect(d.pub.spinsLeft).toBeNull();
  });
});

describe("catch-up start", () => {
  it("lowest total opens each round; ties for last rotate; level scores just rotate", () => {
    const d = new Driver({ settings: { totalRounds: 10 } });
    const [a, b, c] = d.join("A", "B", "C");
    d.send({ type: "start" });
    expect(d.cur.id).toBe(a);

    solveAs(d, a); // 500 / 0 / 0
    d.send({ type: "nextRound" });
    expect(d.cur.id).toBe(b);
    expect(d.pub.flash?.text).toMatch(/lowest score goes first/);

    solveAs(d, b); // 500 / 500 / 0
    d.send({ type: "nextRound" });
    expect(d.cur.id).toBe(c);

    for (const t of d.state.teams) t.total = 1000;
    solveAs(d, c);
    d.team(c).total = 1000; // everyone level again
    d.send({ type: "nextRound" });
    expect(d.cur.id).toBe(a); // next in rotation after c
    expect(d.pub.flash?.text).toMatch(/you go first/);
  });

  it("passes over a long-offline trailing team", () => {
    const d = new Driver();
    const [a, b, c] = d.join("A", "B", "C");
    d.send({ type: "start" });
    solveAs(d, a);
    d.send({ type: "disconnected", teamId: b });
    d.now += 60_000;
    d.send({ type: "nextRound" });
    expect(d.cur.id).toBe(c);
  });

  it("doesn't call it a catch-up start when the lowest team is only offline", () => {
    const d = new Driver();
    const [a, b, c] = d.join("A", "B", "C");
    d.send({ type: "start" });
    solveAs(d, b); // B on 500, A and C on 0
    d.team(c).total = 500; // only A trails, and A is long gone
    d.send({ type: "disconnected", teamId: a });
    d.now += 60_000;
    d.send({ type: "nextRound" });
    expect(d.cur.id).not.toBe(a);
    expect(d.pub.flash?.text).toMatch(/you go first/);
  });

  it("round 1 skips a long-offline first seat (B10)", () => {
    const d = new Driver();
    const [a, b] = d.join("A", "B");
    d.send({ type: "disconnected", teamId: a });
    d.now += 60_000;
    d.send({ type: "start" });
    expect(d.cur.id).toBe(b);
  });

  it("can be switched off for plain rotation", () => {
    const d = new Driver({ settings: { trailingTeamStarts: false } });
    const [a, b] = d.join("A", "B", "C");
    d.send({ type: "start" });
    solveAs(d, a);
    d.team(b).total = 99_999;
    d.send({ type: "nextRound" });
    expect(d.cur.id).toBe(b);
  });
});
