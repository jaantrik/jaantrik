// The deck the Worker plays with. Worker-only: client code must never import this.
// `#puzzles` is the public sample (package.json "imports"), except in Wrangler builds, where
// wrangler.jsonc aliases it to the deck written by scripts/prepare-deck.ts.

import type { Puzzle } from "../engine/types.ts";
import puzzles from "#puzzles" with { type: "json" };
import { validateDeck } from "./puzzles.ts";

let deck: readonly Puzzle[] | null = null;

/** The validated deck, checked once per isolate. Throws (without puzzle text) if it is invalid. */
export function workerDeck(): readonly Puzzle[] {
  if (deck) return deck;
  const result = validateDeck(puzzles);
  if (!result.ok) throw new Error(`Puzzle deck is invalid:\n${result.errors.join("\n")}`);
  deck = result.deck;
  return deck;
}
