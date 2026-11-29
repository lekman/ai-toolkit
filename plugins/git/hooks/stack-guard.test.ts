// Runs stack-guard.sh against a throwaway repository and a fake `gh` that
// answers from files, so each case sets the open pull requests it needs.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOOK = join(import.meta.dir, "stack-guard.sh");

let root = "";
let work = "";
let fake = "";

function git(...args: string[]): string {
  const run = Bun.spawnSync(["git", ...args], { cwd: work });
  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
  return run.stdout.toString().trim();
}

function commit(file: string, message: string) {
  writeFileSync(join(work, file), message);
  git("add", file);
  git("commit", "-q", "-m", message);
}

/** The open pull requests the fake `gh` reports, with the files of each. */
function openPullRequests(
  list: Array<{ number: number; head: string; oid?: string; files: string[] }>,
) {
  writeFileSync(
    join(fake, "list.json"),
    JSON.stringify(
      list.map((p) => ({
        number: p.number,
        title: `pull request ${p.number}`,
        headRefName: p.head,
        headRefOid: p.oid ?? "",
      })),
    ),
  );
  for (const p of list)
    writeFileSync(join(fake, `files-${p.number}.txt`), p.files.join("\n"));
}

function guard(command: string) {
  const run = Bun.spawnSync(["bash", HOOK], {
    cwd: work,
    stdin: new TextEncoder().encode(
      JSON.stringify({ tool_input: { command } }),
    ),
    env: { ...process.env, PATH: `${fake}:${process.env.PATH}` },
  });
  return { code: run.exitCode, said: run.stderr.toString() };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "stack-guard-"));
  work = join(root, "work");
  fake = join(root, "bin");
  Bun.spawnSync(["git", "init", "-q", "--bare", join(root, "origin.git")]);
  Bun.spawnSync(["git", "clone", "-q", join(root, "origin.git"), work]);
  Bun.spawnSync(["mkdir", "-p", fake]);
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  git("checkout", "-q", "-b", "main");
  commit("README.md", "start");
  git("push", "-q", "-u", "origin", "main");
  git("remote", "set-head", "origin", "main");
  // A fake gh: `pr list` prints list.json, `pr view N` prints files-N.txt.
  writeFileSync(
    join(fake, "gh"),
    `#!/usr/bin/env bash
dir="$(dirname "$0")"
case "$1 $2" in
  "pr list") cat "$dir/list.json" ;;
  "pr view") cat "$dir/files-$3.txt" 2>/dev/null ;;
  *) exit 1 ;;
esac
`,
  );
  chmodSync(join(fake, "gh"), 0o755);
  openPullRequests([]);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("passes when there is no other open pull request", () => {
  git("checkout", "-q", "-b", "feat/a");
  commit("a.txt", "a");
  expect(guard("gh pr create --title x").code).toBe(0);
});

test("passes independent work while another pull request is open", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("a.txt", "a");
  expect(guard("gh pr create --title x").code).toBe(0);
});

test("blocks a branch that changes a file an open pull request changes", () => {
  openPullRequests([
    { number: 7, head: "docs/readme", files: ["README.md", "b.txt"] },
  ]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  const result = guard("gh pr create --title x");
  expect(result.code).toBe(2);
  expect(result.said).toContain(
    "#7  pull request 7  [docs/readme]: 1 of the same file(s)",
  );
  expect(result.said).toContain("gh stack init docs/readme");
});

test("blocks a branch built on an open pull request's head", () => {
  git("checkout", "-q", "-b", "feat/base");
  commit("base.txt", "base");
  const oid = git("rev-parse", "HEAD");
  git("checkout", "-q", "-b", "feat/top");
  commit("top.txt", "top");
  openPullRequests([
    { number: 8, head: "feat/base", oid, files: ["unrelated.txt"] },
  ]);
  const result = guard("gh pr create --title x");
  expect(result.code).toBe(2);
  expect(result.said).toContain("this branch is built on it");
});

test("names only the pull requests it depends on", () => {
  openPullRequests([
    { number: 7, head: "docs/readme", files: ["README.md"] },
    { number: 9, head: "feat/b", files: ["b.txt"] },
  ]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  const result = guard("gh pr create --title x");
  expect(result.code).toBe(2);
  expect(result.said).toContain("#9");
  expect(result.said).not.toContain("#7");
  expect(result.said).toContain("gh stack init feat/b");
});

test("blocks when this branch's changes cannot be read", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  // On main itself there is no diff against origin/main.
  const result = guard("gh pr create --title x");
  expect(result.code).toBe(2);
  expect(result.said).toContain("could not be read");
});

test("STACK_OK=1 lets an overlap through", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  expect(guard("STACK_OK=1 gh pr create --title x").code).toBe(0);
});

test("an explicit --base other than the default branch is already a stack", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  expect(guard('gh pr create --base "docs/readme" --title x').code).toBe(0);
});

test("ignores gh pr create inside a quoted string", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  const rule = `jq '.allow += ["Bash(STACK_OK=1 gh pr create:*)"]' settings.json`;
  expect(guard(rule).code).toBe(0);
  expect(guard('git commit -m "docs: how gh pr create is guarded"').code).toBe(
    0,
  );
});

test("ignores gh pr create inside a heredoc body", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  const command = "cat > notes.md <<'EOF'\nRun gh pr create later.\nEOF";
  expect(guard(command).code).toBe(0);
});

test("follows a cd into another repository", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  // From an empty folder the guard has no repository and lets it through;
  // after the cd it reads this one and finds the overlap.
  const elsewhere = mkdtempSync(join(tmpdir(), "stack-guard-elsewhere-"));
  try {
    const run = (command: string) =>
      Bun.spawnSync(["bash", HOOK], {
        cwd: elsewhere,
        stdin: new TextEncoder().encode(
          JSON.stringify({ tool_input: { command } }),
        ),
        env: { ...process.env, PATH: `${fake}:${process.env.PATH}` },
      }).exitCode;
    expect(run("gh pr create --title x")).toBe(0);
    expect(run(`cd "${work}" && gh pr create --title x`)).toBe(2);
  } finally {
    rmSync(elsewhere, { recursive: true, force: true });
  }
});

test("still guards gh pr create that reads its body from a heredoc", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  const command = "gh pr create --title x --body-file - <<'EOF'\nBody.\nEOF";
  expect(guard(command).code).toBe(2);
});
