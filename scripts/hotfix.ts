/**
 * Builds a hotfix on top of a release: checks out the release and applies commits from main, or
 * checks out a `release/*` branch where conflicts were resolved by hand. Used by hotfix.yml.
 *
 * Reads APP, and COMMITS or BRANCH. BASE defaults to the app's latest GitHub release. Leaves HEAD
 * detached at the hotfix, and writes `base`, `tag`, `tree` and `notes` to GITHUB_OUTPUT.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { basename } from "node:path";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function succeeds(...args: string[]): boolean {
  return spawnSync("git", args, { stdio: "ignore" }).status === 0;
}

function isAncestor(commit: string, of: string): boolean {
  return succeeds("merge-base", "--is-ancestor", commit, of);
}

function latestRelease(prefix: string): string {
  const jq = `[.[] | select(.tagName | startswith("${prefix}"))] | max_by(.publishedAt).tagName`;
  const tag = execFileSync(
    "gh",
    [
      "release",
      "list",
      "--exclude-drafts",
      "--limit",
      "100",
      "--json",
      "tagName,publishedAt",
    ].concat(["--jq", jq]),
    { encoding: "utf8" },
  ).trim();
  return tag || fail(`No release starts with "${prefix}".`);
}

const env = (name: string): string => (process.env[name] ?? "").trim();

const app = env("APP");
if (!/^apps\/[a-z0-9-]+$/.test(app)) {
  fail(`APP must look like "apps/site", got "${app}".`);
}
const commits = env("COMMITS")
  .split(/[\s,]+/)
  .filter(Boolean);
const branch = env("BRANCH");
if ((commits.length === 0) === (branch === "")) {
  fail("Give either commits or a branch.");
}
if (branch !== "" && !branch.startsWith("release/")) {
  fail(`The branch must start with "release/", got "${branch}".`);
}

const prefix = `${basename(app)}-v`;
const base = env("BASE") || latestRelease(prefix);
if (!base.startsWith(prefix) || !succeeds("rev-parse", "--verify", `refs/tags/${base}`)) {
  fail(`"${base}" isn't a release tag of ${app}.`);
}

// Hotfixes are numbered as build metadata (1.2.0+hotfix.1), so they never take a version that
// release-please will later choose on main.
const version = base.slice(prefix.length).replace(/\+.*$/, "");
const numbers = git("tag", "--list", `${prefix}${version}+hotfix.*`)
  .split("\n")
  .map((tag) => Number(tag.split("+hotfix.")[1] ?? 0));
const tag = `${prefix}${version}+hotfix.${Math.max(0, ...numbers) + 1}`;

if (branch !== "") {
  if (!isAncestor(`refs/tags/${base}`, `origin/${branch}`)) {
    fail(`${branch} doesn't contain ${base}.`);
  }
  git("checkout", "--quiet", "--detach", `origin/${branch}`);
} else {
  const picks = commits.map((commit) => {
    if (!succeeds("rev-parse", "--verify", `${commit}^{commit}`)) {
      fail(`Unknown commit "${commit}".`);
    }
    const sha = git("rev-parse", `${commit}^{commit}`);
    if (!isAncestor(sha, "origin/main")) {
      fail(`${commit} isn't on main. Merge the fix there first.`);
    }
    if (isAncestor(sha, `refs/tags/${base}`)) {
      fail(`${commit} is already in ${base}.`);
    }
    return { sha, depth: Number(git("rev-list", "--count", sha)) };
  });
  // Apply in the order they landed on main, however they were typed.
  const ordered = picks.toSorted((a, b) => a.depth - b.depth).map((pick) => pick.sha);

  git("checkout", "--quiet", "--detach", `refs/tags/${base}`);
  const picked = spawnSync("git", ["cherry-pick", "-x", ...ordered], { stdio: "inherit" });
  if (picked.status !== 0) {
    spawnSync("git", ["cherry-pick", "--abort"]);
    const name = `release/${tag.replace("+", "-")}`;
    fail(`
The commits don't apply cleanly to ${base}. Resolve them on a release branch:

  git fetch origin --tags
  git switch -c ${name} '${base}'
  git cherry-pick -x ${ordered.join(" ")}
  # fix the conflicts, then: git cherry-pick --continue
  git push -u origin ${name}
  gh workflow run hotfix.yml -f app=${app} -f base='${base}' -f branch=${name}
`);
  }
}

const changes = git("log", "--reverse", "--format=- %s (%h)", `refs/tags/${base}..HEAD`);
if (changes === "") {
  fail(`There is nothing new on top of ${base}.`);
}

const output = env("GITHUB_OUTPUT");
const results = `base=${base}
tag=${tag}
tree=${git("rev-parse", "HEAD^{tree}")}
notes<<END_OF_NOTES
Hotfix on ${base}.

${changes}
END_OF_NOTES
`;
if (output) {
  appendFileSync(output, results);
}
console.log(results);
