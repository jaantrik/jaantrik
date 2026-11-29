/**
 * Deletes the current app's pull request preview. Run from an app directory through its
 * `delete:preview` script. Succeeds when there is nothing to delete.
 */
import { spawnSync } from "node:child_process";

// "Preview not found" and "This Worker does not exist": the app never had this preview.
const NOTHING_TO_DELETE = /\[code: (?:10025|10007)\]/;

const name = process.env["PREVIEW_NAME"] ?? "";

// Deletion skips confirmation, so only ever accept pull request previews.
if (!/^pr-\d+$/.test(name)) {
  console.error(`PREVIEW_NAME must look like "pr-123", got "${name}".`);
  process.exit(1);
}

const result = spawnSync("wrangler", ["preview", "delete", "--name", name, "--skip-confirmation"], {
  encoding: "utf8",
});

if (result.error) {
  throw result.error;
}

const output = `${result.stdout}${result.stderr}`;
process.stdout.write(output);

if (result.status !== 0) {
  if (!NOTHING_TO_DELETE.test(output)) {
    process.exit(1);
  }
  console.log(`No preview "${name}" to delete.`);
}
