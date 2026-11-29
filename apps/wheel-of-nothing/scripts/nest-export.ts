/**
 * Next's static export lands in out/ with links already prefixed by the base path. The Worker
 * serves dist/ as-is, so move the export under games/wheel-of-nothing/ and add the root-level
 * _headers and _redirects files.
 */
import { cpSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const app = join(import.meta.dirname, "..");
const out = join(app, "out");
const dist = join(app, "dist");

if (!existsSync(out)) {
  console.error("out/ is missing: run `next build` first.");
  process.exit(1);
}

rmSync(dist, { recursive: true, force: true });
cpSync(out, join(dist, "games", "wheel-of-nothing"), { recursive: true });
cpSync(join(app, "assets-root"), dist, { recursive: true });
console.log("Static export nested at dist/games/wheel-of-nothing/");
