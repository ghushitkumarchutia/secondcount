import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default defineConfig([
  globalIgnores(["**/dist/", "playwright-report/", "test-results/"]),
  {
    files: ["**/*.{js,jsx}"],
    extends: [js.configs.recommended],
  },
  {
    files: ["client/src/**/*.{js,jsx}"],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    files: [
      "*.js",
      "client/vite.config.js",
      "client/test/**/*.js",
      "server/**/*.js",
      "tests/**/*.js",
    ],
    languageOptions: { globals: globals.node },
  },
]);
