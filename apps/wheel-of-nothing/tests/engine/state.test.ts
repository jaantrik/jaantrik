import { describe, expect, it } from "vitest";
import { sampleDeck, validateDeck } from "../../src/content/puzzles.ts";
import { createGame, step } from "../../src/engine/engine.ts";
import { applyHostSettings, DEFAULT_SETTINGS } from "../../src/engine/settings.ts";
import { Driver } from "./harness.ts";

describe("state handling", () => {
  it("never mutates its input and round-trips through JSON", () => {
    const d = new Driver();
    d.join("A", "B");
    d.send({ type: "start" });
    const before = JSON.stringify(d.state);
    const r = step(d.state, { type: "skipTurn" }, { now: d.now, rng: () => 0.5, deck: d.deck });
    expect(JSON.stringify(d.state)).toBe(before);
    expect(JSON.parse(JSON.stringify(r.state))).toEqual(r.state);
  });

  it("reports no change for rejected actions, so the room can skip the write", () => {
    const d = new Driver();
    const [a, b] = d.join("A", "B");
    d.send({ type: "start" });
    const ctx = { now: d.now, rng: () => 0.5, deck: d.deck };
    expect(step(d.state, { type: "spin", teamId: b }, ctx).changed).toBe(false);
    expect(step(d.state, { type: "alarm" }, ctx).changed).toBe(false);
    expect(step(d.state, { type: "spin", teamId: a }, ctx).changed).toBe(true);
  });

  it("a duplicate or early alarm is harmless", () => {
    const d = new Driver();
    const [a] = d.join("A", "B");
    d.send({ type: "start" }).send({ type: "pass", teamId: a });
    const snapshot = JSON.stringify(d.state);
    d.advance(10);
    expect(JSON.stringify(d.state)).toBe(snapshot);
  });

  it("ignores an action while a long gap is still being caught up", () => {
    const d = new Driver({ settings: { turnTimeLimitMs: 40_000, missDelayMs: 3000 } });
    const [a] = d.join("A", "B");
    d.send({ type: "start" });
    d.now += 12 * 60 * 60 * 1000; // far more timeouts than one call processes
    d.send({ type: "spin", teamId: a });
    expect(d.state.phase).not.toBe("WHEEL_SPINNING");
    expect(d.state.deadline?.at).toBeLessThanOrEqual(d.now); // still overdue: the room re-alarms
  });

  it("catches up on several overdue timers in order", () => {
    const d = new Driver({ settings: { turnTimeLimitMs: 100 } });
    const [a, b] = d.join("A", "B");
    d.send({ type: "start" });
    d.advance(100 + 50 + 100 + 50); // A times out, B times out
    expect(d.fxTypes().filter((t) => t === "timeUp")).toHaveLength(2);
    expect(d.cur.id).toBe(a);
    expect(d.state.teams.map((t) => t.id)).toEqual([a, b]);
  });
});

describe("secrecy of public state", () => {
  it("hides the phrase and the hint until they are earned", () => {
    const d = new Driver();
    const [a] = d.join("A");
    d.send({ type: "start" }).setPuzzle("SECRET PHRASE", "Test", "unbought hint text");
    const json = JSON.stringify(d.pub);
    expect(json).not.toContain("SECRET");
    expect(json).not.toContain("unbought hint text");
    expect(d.pub.board?.words.flat().every((ch) => ch === null)).toBe(true);

    d.send({ type: "solveStart", teamId: a }).send({
      type: "solve",
      teamId: a,
      guess: "secret phrase",
    });
    expect(JSON.stringify(d.pub)).toContain("SECRET PHRASE");
    expect(d.pub.board?.hint).toBe("unbought hint text");
  });

  it("reveals only guessed letters", () => {
    const d = new Driver();
    const [a] = d.join("A");
    d.send({ type: "start" }).setPuzzle("HELLO");
    d.spinTo(100).send({ type: "consonant", teamId: a, letter: "L" });
    expect(d.pub.board?.words).toEqual([[null, null, "L", "L", null]]);
  });
});

describe("lobby settings", () => {
  it("applies presets and rejects out-of-range values as a whole", () => {
    const relaxed = applyHostSettings(DEFAULT_SETTINGS, { clock: "normal", totalRounds: 3 });
    expect(relaxed).toMatchObject({ clock: "normal", turnTimeLimitMs: 20_000, totalRounds: 3 });
    expect(applyHostSettings(DEFAULT_SETTINGS, { totalRounds: 11 })).toBeNull();
    expect(applyHostSettings(DEFAULT_SETTINGS, { maxConsonantsPerTurn: 7 })).toBeNull();
    expect(applyHostSettings(DEFAULT_SETTINGS, { vowelCost: 125 })).toBeNull();
    expect(applyHostSettings(DEFAULT_SETTINGS, { totalRounds: 4, vowelCost: -1 })).toBeNull();
  });

  it("can change in the lobby and after a game, not during one", () => {
    const d = new Driver();
    d.join("A");
    d.send({ type: "updateSettings", settings: { totalRounds: 1 } });
    expect(d.pub.totalRounds).toBe(1);
    d.send({ type: "start" }).send({ type: "updateSettings", settings: { totalRounds: 7 } });
    expect(d.pub.totalRounds).toBe(1);
  });

  it("a new game uses the chosen clock preset", () => {
    expect(createGame({ settings: { clock: "off" } }).settings.turnTimeLimitMs).toBe(0);
    expect(createGame({ settings: { clock: "normal" } }).settings).toMatchObject({
      turnTimeLimitMs: 20_000,
      solveTimeLimitMs: 45_000,
    });
  });

  it("defaults to a relaxed clock", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ clock: "relaxed", turnTimeLimitMs: 40_000 });
  });
});

function longEntry(n: number) {
  return { category: "Word", phrase: "A".repeat(n), hint: "long" };
}

describe("sample deck", () => {
  it("is valid", () => {
    expect(sampleDeck().length).toBeGreaterThanOrEqual(20);
  });

  it("reports entry numbers and rules, never the text", () => {
    const r = validateDeck([
      { category: "Word", phrase: "GOOD ONE", hint: "fine" },
      { category: "Word", phrase: "bad one!", hint: "lower case" },
      { category: "Word", phrase: "GOOD ONE", hint: "again" },
      { phrase: "NO CATEGORY", hint: "x" },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual([
      "entry 2: phrase must be A-Z words separated by single spaces",
      "entry 3: phrase is a duplicate",
      "entry 4: category is missing",
    ]);
    expect(r.errors.join(" ")).not.toMatch(/GOOD|bad one|lower case/);
  });

  it("rejects phrases longer than an answer can be", () => {
    expect(validateDeck([longEntry(80)]).ok).toBe(true);
    expect(validateDeck([longEntry(81)])).toEqual({
      ok: false,
      errors: ["entry 1: phrase is longer than 80 characters"],
    });
  });

  it("can require a minimum size for the real deck", () => {
    const r = validateDeck(sampleDeck(), { minEntries: 100 });
    expect(r.ok).toBe(false);
  });
});
