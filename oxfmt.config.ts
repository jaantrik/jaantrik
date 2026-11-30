import { defineConfig } from "oxfmt";

export default defineConfig({
  printWidth: 100,
  // public/ holds files served byte for byte. release-please writes the changelogs and manifest.
  ignorePatterns: [
    "**/public/**",
    "pnpm-lock.yaml",
    "**/CHANGELOG.md",
    ".release-please-manifest.json",
  ],
});
