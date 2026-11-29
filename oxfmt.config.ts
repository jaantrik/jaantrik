import { defineConfig } from "oxfmt";

export default defineConfig({
  printWidth: 100,
  // public/ holds files served byte for byte.
  ignorePatterns: ["**/public/**", "pnpm-lock.yaml"],
});
