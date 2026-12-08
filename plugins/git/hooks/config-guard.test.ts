// Runs the config guard against a throwaway repository, in process for the
// rules and once through stdin for the hook's exit code and output.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  blockMessage,
  check,
  DOCS,
  EXEMPTIONS,
  kindOf,
  type Payload,
  strictnessChanges,
} from "./config-guard";

const HOOK = join(import.meta.dir, "config-guard.ts");

let repo = "";

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "config-guard-"));
  mkdirSync(join(repo, ".git"));
});
afterEach(() => rmSync(repo, { force: true, recursive: true }));

function put(rel: string, text: string) {
  mkdirSync(dirname(join(repo, rel)), { recursive: true });
  writeFileSync(join(repo, rel), text);
}

const edit = (rel: string, prev: string, next: string): Payload => ({
  cwd: repo,
  tool_input: {
    file_path: join(repo, rel),
    new_string: next,
    old_string: prev,
  },
  tool_name: "Edit",
});
const write = (rel: string, content: string): Payload => ({
  cwd: repo,
  tool_input: { content, file_path: join(repo, rel) },
  tool_name: "Write",
});

const TSCONFIG = `{
  // shared settings
  "compilerOptions": {
    "strict": true,
    "skipLibCheck": false,
    "paths": { "x": ["https://example.com/a"] },
  },
  "include": ["src/*.ts"],
}
`;

test.each([
  "eslint.config.mjs",
  "eslint.config.base.mjs",
  ".eslintrc",
  ".eslintrc.json",
  ".prettierrc",
  "prettier.config.cjs",
  ".prettierignore",
  "biome.json",
  "biome.jsonc",
  "commitlint.config.mjs",
  ".commitlintrc.yml",
  ".markdownlint.yaml",
  ".markdownlint-cli2.jsonc",
  ".coderabbit.yaml",
  "lefthook.yml",
  "lefthook-local.yml",
  ".pre-commit-config.yaml",
  ".husky/pre-commit",
  ".trunk/trunk.yaml",
  ".trunk/user.yaml",
  ".trunk/configs/.markdownlint.yaml",
  "rules/no-default-export.grit",
  ".grit/grit.yaml",
  "ESLINT.CONFIG.MJS",
])("%s is a protected config", (rel) => {
  expect(kindOf(join(repo, rel))).toBe("config");
});

test.each([
  "src/index.ts",
  "package.json",
  "README.md",
  ".github/workflows/ci.yml",
  "vite.config.ts",
  ".trunk/out/log.txt",
])("%s is not protected", (rel) => {
  expect(kindOf(join(repo, rel))).toBeNull();
});

test("tsconfig files and the exemption list have their own kind", () => {
  expect(kindOf(join(repo, "tsconfig.json"))).toBe("tsconfig");
  expect(kindOf(join(repo, "packages/a/tsconfig.build.json"))).toBe("tsconfig");
  expect(kindOf(join(repo, EXEMPTIONS))).toBe("exemptions");
});

test("blocks an edit to an existing lint config", () => {
  put("eslint.config.mjs", "export default [{ rules: { a: 'error' } }];\n");
  const message = check(edit("eslint.config.mjs", "'error'", "'off'"));
  expect(message).toContain("eslint.config.mjs: this file configures a check");
  expect(message).toContain("Fix the code the check reports instead.");
});

test("blocks a Write over an existing config", () => {
  put(".trunk/trunk.yaml", "version: 0.1\n");
  expect(check(write(".trunk/trunk.yaml", "version: 0.1\n"))).toBeTruthy();
});

test("allows creating a config that does not exist yet", () => {
  expect(check(write("biome.json", "{}\n"))).toBeNull();
});

test("allows edits to files the guard does not cover", () => {
  put("src/a.ts", "let a = 1;\n");
  expect(check(edit("src/a.ts", "let", "const"))).toBeNull();
});

test("a MultiEdit entry that names its own file is checked", () => {
  put("src/a.ts", "x\n");
  put(".coderabbit.yaml", "reviews: {}\n");
  const payload: Payload = {
    cwd: repo,
    tool_input: {
      edits: [
        { new_string: "y", old_string: "x" },
        {
          file_path: join(repo, ".coderabbit.yaml"),
          new_string: "reviews: { auto: false }",
          old_string: "reviews: {}",
        },
      ],
      file_path: join(repo, "src/a.ts"),
    },
    tool_name: "MultiEdit",
  };
  expect(check(payload)).toContain(".coderabbit.yaml");
});

test("an exemption with a reason lets the edit through", () => {
  put("eslint.config.mjs", "export default [];\n");
  put(EXEMPTIONS, "# path  reason\neslint.config.mjs  adding the jsdoc rule\n");
  expect(check(edit("eslint.config.mjs", "[]", "[{}]"))).toBeNull();
});

test("an exemption may use a glob", () => {
  put(".trunk/configs/.yamllint.yaml", "rules: {}\n");
  put(EXEMPTIONS, ".trunk/configs/*  moving the yaml rules\n");
  expect(
    check(edit(".trunk/configs/.yamllint.yaml", "{}", "{ a: 1 }")),
  ).toBeNull();
});

test("an exemption line with no reason does not count", () => {
  put("eslint.config.mjs", "export default [];\n");
  put(EXEMPTIONS, "eslint.config.mjs\n");
  expect(check(edit("eslint.config.mjs", "[]", "[{}]"))).toBeTruthy();
});

test("the exemption list itself cannot be written, even when new", () => {
  const message = check(write(EXEMPTIONS, "eslint.config.mjs  because\n"));
  expect(message).toContain("Only a person writes it.");
});

test("a tsconfig edit to include is allowed", () => {
  put("tsconfig.json", TSCONFIG);
  expect(
    check(edit("tsconfig.json", '"src/*.ts"', '"src/*.ts", "lib/*.ts"')),
  ).toBeNull();
});

test("a tsconfig edit that turns strict off is blocked", () => {
  put("tsconfig.json", TSCONFIG);
  const message = check(
    edit("tsconfig.json", '"strict": true', '"strict": false'),
  );
  expect(message).toContain("compilerOptions.strict");
  expect(message).toContain("Fix the type errors in the code instead.");
});

test("a tsconfig Write that adds an exclude is blocked", () => {
  put("tsconfig.json", TSCONFIG);
  const next = TSCONFIG.replace(
    '"include": ["src/*.ts"],',
    '"include": ["src/*.ts"],\n  "exclude": ["src/broken.ts"],',
  );
  expect(check(write("tsconfig.json", next))).toContain("exclude");
});

test("strictnessChanges reads comments, trailing commas and slashes in strings", () => {
  expect(strictnessChanges(TSCONFIG, TSCONFIG)).toEqual([]);
  expect(
    strictnessChanges(
      TSCONFIG,
      TSCONFIG.replace('"skipLibCheck": false', '"skipLibCheck": true'),
    ),
  ).toEqual(["compilerOptions.skipLibCheck"]);
});

test("adding noCheck to a tsconfig is a strictness change", () => {
  expect(
    strictnessChanges(
      TSCONFIG,
      TSCONFIG.replace(
        '"strict": true,',
        '"strict": true,\n    "noCheck": true,',
      ),
    ),
  ).toEqual(["compilerOptions.noCheck"]);
});

test("a comma and a bracket inside a string are kept", () => {
  const base = (to: string) => `{ "extends": "${to}", }`;
  expect(
    strictnessChanges(base("./base,}.json"), base("./base}.json")),
  ).toEqual(["extends"]);
});

test("the refusal says where, what to do, the rule and its docs", () => {
  const message = blockMessage("biome.json", "config");
  expect(message.startsWith("biome.json:")).toBe(true);
  expect(message).toContain(`${EXEMPTIONS}:`);
  expect(message).toContain("  biome.json  <reason>");
  expect(message).toContain("Rule: config-guard");
  expect(message).toContain(`Docs: ${DOCS}`);
});

test("the hook exits 2 with a deny on a protected edit, and 0 otherwise", async () => {
  put("biome.json", "{}\n");
  const run = async (payload: Payload) => {
    const proc = Bun.spawn(["bun", HOOK], {
      stderr: "pipe",
      stdin: new Blob([JSON.stringify(payload)]),
      stdout: "pipe",
    });
    const code = await proc.exited;
    return {
      code,
      stderr: await new Response(proc.stderr).text(),
      stdout: await new Response(proc.stdout).text(),
    };
  };
  const blocked = await run(edit("biome.json", "{}", '{ "linter": {} }'));
  expect(blocked.code).toBe(2);
  expect(blocked.stderr).toContain("Rule: config-guard");
  expect(JSON.parse(blocked.stdout).hookSpecificOutput.permissionDecision).toBe(
    "deny",
  );
  const allowed = await run(write("src/new.ts", "export {};\n"));
  expect(allowed.code).toBe(0);
});
