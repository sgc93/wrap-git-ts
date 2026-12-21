import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", ".packed"] },
  js.configs.recommended,
  { languageOptions: { globals: { process: "readonly", console: "readonly", URL: "readonly", Response: "readonly" } } },
  {
    files: ["**/*.ts"],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      // An index known to be in range is written with `!`, as noUncheckedIndexedAccess asks.
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/no-floating-promises": ["error", { allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test"] }] }]
    }
  },
  {
    // Fake fetches answer without waiting, and reject with whatever reason they were given.
    files: ["test/**"],
    rules: { "@typescript-eslint/require-await": "off", "@typescript-eslint/prefer-promise-reject-errors": "off" }
  }
);
