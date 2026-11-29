// Puzzle deck loading and validation. Worker-only: client code must never import this.
// The public sample deck lives here; the real deck is injected at deploy time (plan 4.6).

import { MAX_GUESS } from "../engine/constants.ts";
import type { Puzzle } from "../engine/types.ts";
import sample from "./sample-puzzles.json" with { type: "json" };

export const PHRASE_PATTERN = /^[A-Z]+( [A-Z]+)*$/;

export type DeckResult = { ok: true; deck: Puzzle[] } | { ok: false; errors: string[] };

const isNonEmptyString = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/**
 * Check a deck. Errors name the entry number and the rule, never the phrase or hint,
 * so they are safe to print in CI logs.
 */
export function validateDeck(input: unknown, { minEntries = 1 } = {}): DeckResult {
  if (!Array.isArray(input)) return { ok: false, errors: ["deck: must be a JSON array"] };
  const errors: string[] = [];
  const deck: Puzzle[] = [];
  const seen = new Set<string>();
  input.forEach((entry: unknown, i) => {
    const at = `entry ${i + 1}`;
    if (typeof entry !== "object" || entry === null) {
      errors.push(`${at}: must be an object`);
      return;
    }
    const category = "category" in entry ? entry.category : undefined;
    const phrase = "phrase" in entry ? entry.phrase : undefined;
    const hint = "hint" in entry ? entry.hint : undefined;
    if (!isNonEmptyString(category)) errors.push(`${at}: category is missing`);
    if (!isNonEmptyString(hint)) errors.push(`${at}: hint is missing`);
    if (typeof phrase !== "string" || !PHRASE_PATTERN.test(phrase)) {
      errors.push(`${at}: phrase must be A-Z words separated by single spaces`);
    } else if (phrase.length > MAX_GUESS) {
      errors.push(`${at}: phrase is longer than ${MAX_GUESS} characters`);
    } else if (seen.has(phrase)) {
      errors.push(`${at}: phrase is a duplicate`);
    } else {
      seen.add(phrase);
    }
    if (isNonEmptyString(category) && isNonEmptyString(hint) && typeof phrase === "string") {
      deck.push({ category, phrase, hint });
    }
  });
  if (input.length < minEntries) {
    errors.push(`deck: needs at least ${minEntries} entries, has ${input.length}`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, deck };
}

/** The public sample deck: about 20 made-up puzzles, none shared with the real deck. */
export function sampleDeck(): Puzzle[] {
  const result = validateDeck(sample);
  if (!result.ok) throw new Error(`Sample deck is invalid:\n${result.errors.join("\n")}`);
  return result.deck;
}
