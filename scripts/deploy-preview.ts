/**
 * Deploys the current app's pull request preview and records its URL in `.preview-links/` for the
 * pull request comment. Run from an app directory through its `deploy:preview` script.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

interface PreviewResult {
  preview: { urls: unknown[] };
}

function isPreviewResult(value: unknown): value is PreviewResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "preview" in value &&
    typeof value.preview === "object" &&
    value.preview !== null &&
    "urls" in value.preview &&
    Array.isArray(value.preview.urls)
  );
}

const name = process.env["PREVIEW_NAME"] ?? "";

if (!/^pr-\d+$/.test(name)) {
  console.error(`PREVIEW_NAME must look like "pr-123", got "${name}".`);
  process.exit(1);
}

const result = spawnSync("wrangler", ["preview", "--name", name, "--json"], {
  encoding: "utf8",
  stdio: ["inherit", "pipe", "inherit"],
});

if (result.error) {
  throw result.error;
}

// Progress messages come first, then the JSON document on its own lines.
const jsonStart = result.stdout.search(/^\{/m);

if (result.status !== 0 || jsonStart === -1) {
  process.stdout.write(result.stdout);
  process.exit(result.status || 1);
}

const parsed: unknown = JSON.parse(result.stdout.slice(jsonStart));

if (!isPreviewResult(parsed)) {
  console.error("Wrangler's preview output has an unexpected shape.");
  process.exit(1);
}

// Only the URL is printed: the full document includes the author's email address.
const url = parsed.preview.urls[0];

if (typeof url !== "string") {
  console.error(`Preview "${name}" has no URL. Check that preview URLs are enabled.`);
  process.exit(1);
}

console.log(`Preview URL: ${url}`);

const app = basename(process.cwd());
const directory = join(import.meta.dirname, "..", ".preview-links");

mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, `${app}.md`), `| \`${app}\` | ${url} |\n`);
