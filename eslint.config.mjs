// Catches what Herdr's own check can't: names used but never defined (a missing import only fails when that
// line runs) and imports left unused. Mods run in QuickJS with Herdr's globals below.
export default [
  { ignores: ["**/prism.js", "**/node_modules/**", "**/.state/**", "**/.cache/**"] },
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        localStorage: "readonly", console: "readonly", crypto: "readonly", globalThis: "readonly",
        process: "readonly", window: "readonly", URL: "readonly", TextEncoder: "readonly", TextDecoder: "readonly",
        fetch: "readonly",
      },
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["warn", { args: "none", varsIgnorePattern: "^_", caughtErrors: "none" }],
    },
  },
  {
    files: ["**/*.test.mjs", "tools/**/*.mjs"],
    languageOptions: { globals: { setTimeout: "readonly", setImmediate: "readonly", clearTimeout: "readonly" } },
  },
];
