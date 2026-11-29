/**
 * Writes the puzzle deck that Wrangler bundles into the Worker: `.generated/puzzles.json`
 * (gitignored), which wrangler.jsonc aliases to `#puzzles`. Runs as Wrangler's build command,
 * so `wrangler dev`, `wrangler preview` and deploys all go through it. Tests, type checks and
 * plain Node resolve `#puzzles` to the public sample through package.json instead.
 *
 *   PUZZLES_FILE=path/to/puzzles.json      use this deck (otherwise: the public sample)
 *   REQUIRE_PRIVATE_CONTENT=true           fail unless PUZZLES_FILE is set, readable, valid and
 *                                          has at least 100 entries (production deploys)
 *
 * Real puzzles are private (plan 4.6). Nothing here prints a phrase or a hint: errors name only
 * the entry number and the rule, and success prints a count.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { validateDeck } from "../src/content/puzzles.ts";

const MIN_PRIVATE_ENTRIES = 100;

const app = join(import.meta.dirname, "..");
const output = join(app, ".generated", "puzzles.json");
const file = process.env["PUZZLES_FILE"]?.trim() || undefined;
const required = process.env["REQUIRE_PRIVATE_CONTENT"] === "true";

function fail(message: string): never {
  console.error(`prepare-deck: ${message}`);
  process.exit(1);
}

let source: string;
let input: unknown;

if (file) {
  source = "PUZZLES_FILE";
  let text: string;
  try {
    text = readFileSync(resolve(process.cwd(), file), "utf8");
  } catch {
    fail("PUZZLES_FILE can't be read.");
  }
  try {
    input = JSON.parse(text);
  } catch {
    // The parser's message can quote the file's contents, so it isn't shown.
    fail("PUZZLES_FILE is not valid JSON.");
  }
} else if (required) {
  fail("REQUIRE_PRIVATE_CONTENT is set but PUZZLES_FILE is not.");
} else {
  source = "the public sample";
  input = JSON.parse(readFileSync(join(app, "src", "content", "sample-puzzles.json"), "utf8"));
}

const result = validateDeck(input, { minEntries: required ? MIN_PRIVATE_ENTRIES : 1 });
if (!result.ok) fail(`the deck is invalid:\n  ${result.errors.join("\n  ")}`);

mkdirSync(join(app, ".generated"), { recursive: true });
writeFileSync(output, `${JSON.stringify(result.deck)}\n`);
console.log(`prepare-deck: ${result.deck.length} puzzles from ${source}.`);
