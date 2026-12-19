import frontend from "./frontend/eslint.config.js";
import backend from "./backend/eslint.config.js";
import { createRequire } from "node:module";

const fromFrontend = createRequire(
  new URL("./frontend/package.json", import.meta.url),
);
const js = fromFrontend("@eslint/js");
const globals = fromFrontend("globals");

const { defineConfig } = fromFrontend("eslint/config");

export default defineConfig([
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      "backend/src/generated/**",
      "**/playwright-report*/**",
      "**/test-results*/**",
      "**/blob-report/**",
      "**/megalinter-reports/**",
      "**/.sdk-probe/**",
    ],
  },
  ...frontend.map((entry) => ({ ...entry, basePath: "frontend" })),
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    ignores: ["frontend/**/*.{ts,tsx}"],
    extends: backend,
  },
  {
    files: ["**/*.{js,mjs,cjs,jsx}"],
    languageOptions: {
      globals: globals.node,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: js.configs.recommended.rules,
  },
  {
    files: ["**/*.{ts,tsx,cts,mts,js,jsx,cjs,mjs}"],
    rules: {
      "no-unreachable": "error",
      "no-ex-assign": "error",
      "no-useless-catch": "error",
      "no-unsafe-finally": "error",
      "no-throw-literal": "error",
      "no-empty": "error",
      "no-warning-comments": [
        "error",
        { terms: ["todo", "fixme", "unimplemented"], location: "start" },
      ],
      complexity: ["error", 15],
    },
  },
]);
