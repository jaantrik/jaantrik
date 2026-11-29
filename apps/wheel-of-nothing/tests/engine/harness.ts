// Test driver for the pure engine: fake clock, seeded RNG (no Math.random patching),
// and helpers to force wheel results and puzzles.

import { sampleDeck } from "../../src/content/puzzles.ts";
import { WHEEL_SEGMENTS } from "../../src/engine/constants.ts";
import { createGame, currentTeam, step } from "../../src/engine/engine.ts";
import { toPublicState } from "../../src/engine/public-state.ts";
import type { Settings } from "../../src/engine/settings.ts";
import type { GameEvent, GameState, Puzzle, Reply, Team } from "../../src/engine/types.ts";
import type { Fx, PublicState, Segment } from "../../src/protocol/types.ts";

/** Fast timers so tests read clearly; the clock is off unless a test turns it on. */
export const FAST: Partial<Settings> = {
  clock: "off",
  turnTimeLimitMs: 0,
  solveTimeLimitMs: 0,
  spinDurationMs: 50,
  spinSettleMs: 0,
  missDelayMs: 50,
  penaltyDelayMs: 50,
  roundOverAutoAdvanceMs: 100_000,
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export class Driver {
  state: GameState;
  now = 1_000_000;
  fx: Fx[] = [];
  lastReply: Reply | null = null;
  deck: Puzzle[];
  private queued: number[] = [];
  private seeded: () => number;

  constructor(opts: { settings?: Partial<Settings>; deck?: Puzzle[]; seed?: number } = {}) {
    this.state = createGame({ settings: { ...FAST, ...opts.settings } });
    this.deck = opts.deck ?? sampleDeck();
    this.seeded = mulberry32(opts.seed ?? 42);
  }

  private rng = (): number => this.queued.shift() ?? this.seeded();

  send(event: GameEvent): this {
    const r = step(this.state, event, { now: this.now, rng: this.rng, deck: this.deck });
    this.state = r.state;
    this.fx.push(...r.fx);
    this.lastReply = r.reply;
    return this;
  }

  /** Let time pass and fire any due alarm. */
  advance(ms: number): this {
    this.now += ms;
    return this.send({ type: "alarm" });
  }

  /** Add teams by name; returns their ids in the same order. */
  join<const N extends readonly string[]>(...names: N): { -readonly [K in keyof N]: string } {
    const ids = names.map((name) => {
      this.send({ type: "addTeam", name });
      if (this.lastReply?.type !== "teamAdded") throw new Error(`join failed: ${name}`);
      return this.lastReply.teamId;
    });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- map() keeps the tuple's length
    return ids as { -readonly [K in keyof N]: string };
  }

  /** Spin for the current team and force the slice. Throws if the engine rejects the spin. */
  forceSpin(seg: Segment): this {
    const index = WHEEL_SEGMENTS.indexOf(seg);
    if (index < 0) throw new Error(`no slice ${seg}`);
    this.queued.push((index + 0.5) / WHEEL_SEGMENTS.length, 0.5, 0);
    this.send({ type: "spin", teamId: this.cur.id });
    if (this.state.phase !== "WHEEL_SPINNING") {
      this.queued = []; // don't let the unused values steer a later spin
      throw new Error(`spin to ${seg} was rejected in ${this.state.phase}`);
    }
    return this;
  }

  /** Spin, land on `seg` and let the wheel stop. */
  spinTo(seg: Segment): this {
    this.forceSpin(seg);
    return this.advance(this.state.settings.spinDurationMs + this.state.settings.spinSettleMs);
  }

  setPuzzle(phrase: string, category = "Test", hint = "a test hint"): this {
    this.state = { ...this.state, puzzle: { index: 0, category, phrase, hint } };
    return this;
  }

  clearFlash(): this {
    this.state = { ...this.state, flash: null };
    return this;
  }

  get cur(): Team {
    const t = currentTeam(this.state);
    if (!t) throw new Error("no current team");
    return t;
  }

  team(id: string): Team {
    const t = this.state.teams.find((x) => x.id === id);
    if (!t) throw new Error(`no team ${id}`);
    return t;
  }

  get pub(): PublicState {
    return toPublicState(this.state, this.now);
  }

  fxTypes(): string[] {
    return this.fx.map((f) => f.type);
  }
}
