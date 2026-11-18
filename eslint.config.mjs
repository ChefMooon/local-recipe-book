import js from "@eslint/js";
import prettierConfig from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/.next/**",
      "**/dist/**",
      "**/out/**",
      "**/coverage/**",
      "**/node_modules/**",
      "**/prisma/generated/**",
      "**/next-env.d.ts",
      "**/.github/**",
      "src/renderer/public/**",
      // CANONICAL parser copy; keep byte-identical to the release skill template.
      "src/shared/release-notes-markdown.mjs",
      "scripts/release-lib.mjs",
      "scripts/release-notes-markdown.mjs",
      "scripts/release-notes-markdown.d.mts",
      "scripts/release-notes-markdown.corpus.mjs",
      "scripts/check-changelog.mjs",
      "scripts/extract-release-notes.mjs",
      "scripts/check-version-consistency.mjs",
      "scripts/release-prepare.mjs",
      "scripts/verify-release-draft.mjs",
      "scripts/wait-for-run.mjs",
      "scripts/release-scripts.test.mjs",
      "scripts/release-notes-markdown.test.mjs",
      "fixtures/release-notes-md-v1/",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    files: ["src/core/**/*.ts"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "no-console": "off",
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "no-console": "off",
    },
  },
  {
    files: [
      "src/main/**/*.ts",
      "src/preload/**/*.ts",
      "src/shared/**/*.ts",
      "electron.vite.config.ts",
      "tailwind.config.ts",
    ],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "no-console": "off",
    },
  },
  {
    files: ["src/renderer/**/*.{ts,tsx}"],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },
  {
    files: ["src/renderer/**/*.{ts,tsx}"],
    ignores: [
      "src/renderer/lib/platform/**",
      "src/renderer/**/*.test.ts",
      "src/renderer/**/*.test.tsx",
      "src/renderer/vite-env.d.ts",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.name='window'][property.name='api']",
          message: "Use the renderer platform adapter instead of direct window.api access.",
        },
      ],
    },
  },
  prettierConfig
);
