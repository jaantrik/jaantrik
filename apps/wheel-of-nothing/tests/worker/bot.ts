// Scripted players for room tests. They see only public state, plus the public sample deck to
// work out the answer (like the rehearsal bots in plan 12.3).

import { sampleDeck } from "../../src/content/puzzles.ts";
import { CONSONANTS, VOWELS } from "../../src/engine/constants.ts";
import type { PublicState } from "../../src/protocol/types.ts";
import type { Client } from "./helpers.ts";

const deck = sampleDeck();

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

function revealedShare(s: PublicState): number {
  const tiles = s.board?.words.flat() ?? [];
  return tiles.length ? tiles.filter((t) => t !== null).length / tiles.length : 0;
}

function pick(
  letters: readonly string[],
  phrase: string,
  s: PublicState,
  hitRate: number,
): string | null {
  const open = letters.filter((l) => !s.guessed.includes(l));
  const hits = open.filter((l) => phrase.includes(l));
  const misses = open.filter((l) => !phrase.includes(l));
  const pool = (Math.random() < hitRate && hits.length) || !misses.length ? hits : misses;
  return pool[Math.floor(Math.random() * pool.length)] ?? null;
}

export interface BotOptions {
  /** Chance of letting the turn clock run out instead of acting. */
  idle?: number;
  /** Chance of a wrong solve attempt. */
  wrongSolve?: number;
}

/**
 * Decide and send one action for the current team. Returns false when there is nothing to do
 * (a timer is running, or the turn is being left to the clock).
 */
export function act(s: PublicState, phone: Client, options: BotOptions = {}): boolean {
  if (s.locked || !s.currentTeamId || !s.board) return false;
  const phrase = candidates(s)[0] ?? "";
  const team = s.teams.find((t) => t.id === s.currentTeamId);
  const bank = team?.roundBank ?? 0;
  switch (s.phase) {
    case "GUESS_CONSONANT": {
      const letter = pick(CONSONANTS, phrase, s, 0.7);
      if (letter) phone.send({ type: "consonant", letter });
      return letter !== null;
    }
    case "BUY_VOWEL": {
      const letter = pick(VOWELS, phrase, s, 0.6);
      phone.send(letter ? { type: "vowel", letter } : { type: "cancel" });
      return true;
    }
    case "SOLVING":
      phone.send({
        type: "solve",
        guess: Math.random() < (options.wrongSolve ?? 0) ? "NOT IT AT ALL" : phrase,
      });
      return true;
    case "TURN_IDLE": {
      if (Math.random() < (options.idle ?? 0)) return false;
      const canSpin = s.consonantsLeft && s.spinsLeft !== 0;
      const canBuy = s.vowelsLeft && bank >= s.settings.vowelCost;
      if (s.allRevealed || revealedShare(s) >= 0.6 || (!canSpin && !canBuy)) {
        phone.send({ type: "solveStart" });
        return true;
      }
      if (!s.board.hintRevealed && bank >= s.settings.hintCost && Math.random() < 0.15) {
        phone.send({ type: "hint" });
        return true;
      }
      if (canBuy && (Math.random() < 0.3 || !canSpin)) {
        phone.send({ type: "buyVowelStart" });
        return true;
      }
      phone.send(canSpin ? { type: "spin" } : { type: "pass" });
      return true;
    }
    default:
      return false;
  }
}
