// Adds a results table to the GitHub Actions run summary: totals, each failed or flaky test
// with the first lines of its error, and how to open the HTML report with traces and videos.
// A run with failed or flaky tests also gets that how-to as an annotation. It also writes the
// totals and test names to `.e2e-summaries/`, which CI turns into the pull request comment.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { FullConfig, FullResult, Reporter, Suite, TestCase } from "@playwright/test/reporter";

const ERROR_LINES = 12;
const CAUTION =
  "These commands come from the pull request's code. Check that they match the app's README on `main` before running them.";

function title(test: TestCase, rootDir: string): string {
  return `${relative(rootDir, test.location.file)}:${test.location.line} › ${test.title}`;
}

/** Commands that download this run's `e2e-reports` artifact and open one target's report. */
function openReport(rootDir: string, target: string): string[] {
  const app = basename(dirname(rootDir));
  const run = process.env["GITHUB_RUN_ID"] ?? "<run id>";
  const folder = `e2e-reports-${run}`;
  return [
    `gh run download ${run} -n e2e-reports -D ${folder}`,
    `pnpm --filter "./apps/${app}" exec playwright show-report "$PWD/${folder}/${app}/playwright-report/${target}"`,
  ];
}

function firstError(test: TestCase): string {
  const message = test.results.find((r) => r.error)?.error?.message ?? "";
  return stripVTControlCharacters(message).split("\n").slice(0, ERROR_LINES).join("\n");
}

export default class SummaryReporter implements Reporter {
  private suite: Suite | undefined;
  private rootDir = "";
  private readonly errors: string[] = [];

  constructor(private readonly options: { target: string }) {}

  onBegin(config: FullConfig, suite: Suite): void {
    this.rootDir = config.rootDir;
    this.suite = suite;
  }

  /** Errors outside any test, such as a server that did not start. */
  onError(error: { message?: string }): void {
    this.errors.push(stripVTControlCharacters(error.message ?? "Unknown error"));
  }

  onEnd(result: FullResult): void {
    const file = process.env["GITHUB_STEP_SUMMARY"];
    if (!file) return;
    const tests = this.suite?.allTests() ?? [];
    const withOutcome = (outcome: ReturnType<TestCase["outcome"]>) =>
      tests.filter((t) => t.outcome() === outcome);
    const failed = withOutcome("unexpected");
    const flaky = withOutcome("flaky");
    const seconds = Math.round(result.duration / 1000);
    const icon = result.status === "passed" ? "✅" : "❌";
    const counts = [
      withOutcome("expected").length,
      failed.length,
      flaky.length,
      withOutcome("skipped").length,
      `${seconds} s`,
    ].join(" | ");
    this.writeCommentParts(icon, counts, failed, flaky);

    const lines = [
      `### ${icon} Browser tests: ${this.options.target}`,
      "",
      "| Passed | Failed | Flaky | Skipped | Time |",
      "| --- | --- | --- | --- | --- |",
      `| ${counts} |`,
      "",
    ];
    for (const [label, list] of [
      ["Failed", failed],
      ["Flaky", flaky],
    ] as const) {
      for (const test of list) {
        lines.push(`**${label}:** ${title(test, this.rootDir)}`, "");
        lines.push("```text", firstError(test), "```", "");
      }
    }
    for (const error of this.errors) lines.push("```text", error, "```", "");
    const commands = openReport(this.rootDir, this.options.target);
    lines.push("To open the full report, run from the repository root:", "");
    lines.push(`> [!CAUTION]\n> ${CAUTION}`, "");
    lines.push("```bash", ...commands, "```", "");
    appendFileSync(file, `${lines.join("\n")}\n`);
    if (result.status !== "passed" || flaky.length > 0) {
      // `%0A` is a line break in a workflow command.
      const message = [CAUTION, "Run from the repository root:", ...commands].join("%0A");
      process.stdout.write(
        `::notice title=Open the ${this.options.target} browser test report::${message}\n`,
      );
    }
  }

  /** A table row and the names of failed and flaky tests, for the pull request comment. */
  private writeCommentParts(
    icon: string,
    counts: string,
    failed: TestCase[],
    flaky: TestCase[],
  ): void {
    const app = basename(dirname(this.rootDir));
    const folder = join(this.rootDir, "../../../.e2e-summaries");
    const names = [
      ...failed.map((t) => `Failed: ${app}/${title(t, this.rootDir)}`),
      ...flaky.map((t) => `Flaky:  ${app}/${title(t, this.rootDir)}`),
    ];
    mkdirSync(folder, { recursive: true });
    const base = join(folder, `${app}-${this.options.target}`);
    writeFileSync(`${base}.row`, `| ${app} | ${this.options.target} | ${icon} | ${counts} |\n`);
    writeFileSync(`${base}.names`, names.map((n) => `${n}\n`).join(""));
  }
}
