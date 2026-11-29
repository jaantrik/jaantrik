import { defineConfig } from "oxlint";

export default defineConfig({
  options: {
    typeAware: true,
    denyWarnings: true,
  },
  plugins: ["typescript", "unicorn", "oxc", "import"],
  categories: {
    correctness: "error",
    suspicious: "error",
  },
  rules: {
    "typescript/no-explicit-any": "error",
    "typescript/consistent-type-imports": "error",
    "import/no-unassigned-import": "off",
  },
  ignorePatterns: ["**/public/**"],
});
