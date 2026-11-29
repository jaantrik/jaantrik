import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const app = join(import.meta.dirname, "..");

function filesUnder(dir: string): string[] {
  return readdirSync(join(app, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(app, join(entry.parentPath, entry.name)));
}

/** Files whose text matches `pattern`, as app-relative paths. */
function offenders(dirs: readonly string[], pattern: RegExp): string[] {
  return dirs
    .flatMap(filesUnder)
    .filter((file) => pattern.test(readFileSync(join(app, file), "utf8")));
}

describe("brand", () => {
  // Built from pieces so this file doesn't trip its own check.
  const banned: readonly [label: string, pattern: RegExp][] = [
    ["the old game name", new RegExp(["spin", "2", "win"].join(""), "i")],
    ["the old wordmark", new RegExp(["Spin", "<span>", "2"].join(""))],
    ["a TV show's name", new RegExp(["wheel", "of", "fortune"].join("\\s+"), "i")],
  ];

  it.each(banned)("no file in src/ or scripts/ mentions %s", (_label, pattern) => {
    expect(offenders(["src", "scripts"], pattern)).toEqual([]);
  });

  it("puzzles never reach the browser bundle", () => {
    // `import … from`, `export … from`, side-effect `import "…"`, `import("…")` and `require("…")`.
    const imports =
      /\b(?:from|import|require)\s*\(?\s*["'](?:#puzzles|[^"']*(?:content\/(?:puzzles|deck)|sample-puzzles\.json))/;
    expect(offenders(["src/app", "src/components", "src/lib"], imports)).toEqual([]);
  });
});
