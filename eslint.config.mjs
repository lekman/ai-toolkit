import js from "@eslint/js";
import jsdoc from "eslint-plugin-jsdoc";
import perfectionist from "eslint-plugin-perfectionist";
import tseslint from "typescript-eslint";

export default [
  // `.ua/` holds generated knowledge-graph data and the scratch scripts the
  // analysis writes. Gitignored, but eslint keeps its own list.
  // `plugins/plugins-offload/scripts/offload.mjs` is a bundle that Bun writes
  // from `src/offload.ts`, which is linted, and so is
  // `plugins/catalog/scripts/repo-catalog.mjs`, from packages/repo-catalog.
  // The biome-config fixtures are wrong on purpose, because Biome's tests
  // lint them.
  {
    ignores: [
      "**/dist/",
      "**/node_modules/",
      "**/.ua/",
      "**/storybook-static/",
      "**/.generated/",
      "plugins/plugins-offload/scripts/offload.mjs",
      "plugins/catalog/scripts/repo-catalog.mjs",
      "packages/biome-config/tests/fixtures/",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.mjs"],
    languageOptions: {
      globals: {
        Buffer: "readonly",
        console: "readonly",
        process: "readonly",
      },
    },
  },
  {
    // The Obsidian plugin is CommonJS that Obsidian's own runtime loads, not
    // repo TypeScript. It requires the `obsidian` module the host injects and
    // has no build step, so the ESM and import rules do not apply to it.
    files: ["packages/obsidian-kanban/main.js"],
    languageOptions: {
      sourceType: "commonjs",
      globals: {
        console: "readonly",
        module: "writable",
        require: "readonly",
        window: "readonly",
      },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    files: ["**/*.ts", "**/*.mts", "**/*.mjs"],
    plugins: { jsdoc, perfectionist },
    rules: {
      // Sorted imports, and sorted names inside each import.
      "perfectionist/sort-imports": "error",
      "perfectionist/sort-named-imports": "error",

      // Every exported class, function, and public class property carries a
      // comment. Internal helpers are exempt. The fixer stays off: it inserts
      // empty stubs, which satisfy the rule without saying anything.
      "jsdoc/require-jsdoc": [
        "error",
        {
          publicOnly: true,
          require: {
            ClassDeclaration: true,
            FunctionDeclaration: true,
            MethodDefinition: true,
          },
          contexts: ['PropertyDefinition:not([accessibility="private"])'],
          checkConstructors: false,
          enableFixer: false,
        },
      ],
    },
  },
];
