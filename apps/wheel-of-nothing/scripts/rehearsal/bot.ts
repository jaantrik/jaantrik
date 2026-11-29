// A scripted player for rehearsals and room tests (plan 12.3). It sees only public state, plus
// the public sample deck to work out the answer.

import { sampleDeck } from "../../src/content/puzzles.ts";
import { CONSONANTS, VOWELS } from "../../src/engine/constants.ts";
import type { ClientMessage } from "../../src/protocol/messages.ts";
import type { PublicState } from "../../src/protocol/types.ts";

const deck = sampleDeck();

export const WRONG_GUESS = "NOT IT AT ALL";

/** Sample puzzles that fit what the board shows. */
export function candidates(s: PublicState): string[] {
  const board = s.board;
  if (!board) return [];
  return deck
    .filter((p) => p.category === board.category)
    .map((p) => p.phrase)
    .filter((phrase) => {
      const words = phrase.split(" ");
      if (words.length !== board.words.length) return false;
      return words.every((word, i) => {
        const shown = board.words[i];
        if (!shown || shown.length !== word.length) return false;
        return word.split("").every((ch, j) => {
          const tile = shown[j];
          return tile === null ? !s.guessed.includes(ch) : tile === ch;
        });
      });
    });
}

/** The answer if the board leaves exactly one candidate. */
export function answer(s: PublicState): string {
  const found = candidates(s);
  if (found.length !== 1 || !found[0]) {
    throw new Error(`board matches ${found.length} sample puzzles`);
  }
  return found[0];
}

function hiddenShare(s: PublicState): number {
  const tiles = s.board?.words.flat() ?? [];
  return tiles.length ? tiles.filter((t) => t === null).length / tiles.length : 1;
}

export interface BotOptions {
  /** Chance of letting the turn clock run out instead of acting. */
  idle?: number;
  /** Chance of a wrong solve attempt. */
  wrongSolve?: number;
  rng?: () => number;
}

/** One team's brain. It remembers only whether the solve it started is meant to fail. */
export class Bot {
  private bluffing = false;
  private readonly idle: number;
  private readonly wrongSolve: number;
  private readonly rng: () => number;

  constructor({ idle = 0.03, wrongSolve = 0.06, rng = Math.random }: BotOptions = {}) {
    this.idle = idle;
    this.wrongSolve = wrongSolve;
    this.rng = rng;
  }

  /**
   * The message to send as the current team, or null when there is nothing to do (a timer is
   * running, or the turn is being left to the clock).
   */
  decide(s: PublicState): ClientMessage | null {
    if (s.locked || !s.currentTeamId || !s.board) return null;
    const found = candidates(s);
    const phrase = found[0] ?? "";
    const bank = s.teams.find((t) => t.id === s.currentTeamId)?.roundBank ?? 0;
    switch (s.phase) {
      case "GUESS_CONSONANT": {
        const letter = this.pick(CONSONANTS, phrase, s, 0.7);
        return letter ? { type: "consonant", letter } : null;
      }
      case "BUY_VOWEL": {
        const letter = this.pick(VOWELS, phrase, s, 0.6);
        return letter ? { type: "vowel", letter } : { type: "cancel" };
      }
      case "SOLVING": {
        const guess = this.bluffing || !phrase ? WRONG_GUESS : phrase;
        this.bluffing = false;
        return { type: "solve", guess };
      }
      case "TURN_IDLE":
        return this.turn(s, found.length, bank);
      default:
        return null;
    }
  }

  private turn(s: PublicState, matches: number, bank: number): ClientMessage | null {
    // With the clock off nothing would ever move an idle turn on.
    if (s.settings.turnTimeLimitMs > 0 && this.rng() < this.idle) return null;
    this.bluffing = false;
    const confident = matches === 1 && hiddenShare(s) < 0.45;
    if (confident || s.allRevealed) return { type: "solveStart" };
    if (this.rng() < this.wrongSolve) {
      this.bluffing = true;
      return { type: "solveStart" };
    }
    if (!s.board?.hintRevealed && bank >= s.settings.hintCost && this.rng() < 0.15) {
      return { type: "hint" };
    }
    const canBuy = s.vowelsLeft && bank >= s.settings.vowelCost;
    if (s.consonantsLeft && s.spinsLeft === 0) {
      // Out of spins this turn: buy a vowel, take a shot, or pass.
      if (canBuy && this.rng() < 0.5) return { type: "buyVowelStart" };
      return matches > 0 && matches <= 2 ? { type: "solveStart" } : { type: "pass" };
    }
    if (canBuy && (this.rng() < 0.3 || !s.consonantsLeft)) return { type: "buyVowelStart" };
    return s.consonantsLeft ? { type: "spin" } : { type: "solveStart" };
  }

  /** An unguessed letter: one in the phrase with chance `hitRate`, otherwise a miss. */
  private pick(
    letters: readonly string[],
    phrase: string,
    s: PublicState,
    hitRate: number,
  ): string | null {
    const open = letters.filter((l) => !s.guessed.includes(l));
    const hits = open.filter((l) => phrase.includes(l));
    const misses = open.filter((l) => !phrase.includes(l));
    const wantHit = this.rng() < hitRate;
    const pool = (wantHit && hits.length) || !misses.length ? hits : misses;
    return pool[Math.floor(this.rng() * pool.length)] ?? null;
  }
}
