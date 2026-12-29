import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let dir: string;

function git(...args: string[]) {
  const run = Bun.spawnSync(["git", ...args], {
    cwd: dir,
    env: { PATH: process.env.PATH },
  });
  expect(run.exitCode).toBe(0);
  return run.stdout.toString();
}

function lint() {
  return Bun.spawnSync(
    ["bash", join(import.meta.dir, "pre-commit-eslint.sh")],
    {
      cwd: dir,
      env: { PATH: `${dir}:${process.env.PATH}` },
    },
  );
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "staged-"));
  git("init", "-q");
  writeFileSync(join(dir, "bunx"), '#!/bin/sh\nprintf "%s\\n" "$@" > args\n', {
    mode: 0o755,
  });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("leaves unstaged edits out of the index", () => {
  const path = join(dir, "a.ts");
  writeFileSync(path, "const a = 1;\n");
  git("add", "a.ts");
  const both = "const a = 1;\nconst b = 2;\n";
  writeFileSync(path, both);
  expect(lint().exitCode).toBe(1);
  expect(git("show", ":a.ts")).toBe("const a = 1;\n");
  expect(readFileSync(path, "utf8")).toBe(both);
});

test("passes a Unicode path to ESLint unchanged", () => {
  const name = "café.ts";
  git("config", "core.quotePath", "true");
  writeFileSync(join(dir, name), "export {};\n");
  git("add", name);
  expect(lint().exitCode).toBe(0);
  expect(readFileSync(join(dir, "args"), "utf8")).toEndWith(name + "\n");
});
