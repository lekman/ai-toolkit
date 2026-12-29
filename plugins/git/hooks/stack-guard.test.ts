// Runs stack-guard.sh against a throwaway repository and a fake `gh` that
// answers from files, so each case sets the open pull requests it needs.
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOOK = join(import.meta.dir, "stack-guard.sh");

let root = "";
let work = "";
let fake = "";

/**
 * The environment without Git's repository variables. A test run from a Git
 * hook inherits GIT_DIR and friends, which would point git at the caller's
 * repository instead of the throwaway one.
 */
function cleanEnvironment(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined && !key.startsWith("GIT_")) env[key] = value;
  return env;
}

function git(...args: string[]): string {
  const run = Bun.spawnSync(["git", ...args], {
    cwd: work,
    env: cleanEnvironment(),
  });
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
    env: { ...cleanEnvironment(), PATH: `${fake}:${process.env.PATH}` },
  });
  return {
    code: run.exitCode,
    said: run.stderr.toString(),
    shown: run.stdout.toString(),
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "stack-guard-"));
  work = join(root, "work");
  fake = join(root, "bin");
  const quiet = { env: cleanEnvironment() };
  Bun.spawnSync(
    ["git", "init", "-q", "--bare", join(root, "origin.git")],
    quiet,
  );
  Bun.spawnSync(["git", "clone", "-q", join(root, "origin.git"), work], quiet);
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
if [ -f "$dir/target" ]; then
  [ "$GH_REPO" = owner/name ] || exit 1
  case "$1 $2" in
    "repo view") echo trunk; exit ;;
    "pr list") [[ " $* " == *" --base trunk "* ]] || exit 1 ;;
  esac
fi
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

test("non-ASCII text gives the same decision as plain letters", () => {
  openPullRequests([{ number: 7, head: "other", files: ["a.txt"] }]);
  commit("a.txt", "a");
  const plain = guard('gh pr create --title "plain"');
  expect(plain.code).toBe(2);
  expect(guard('gh pr create --title "café… — déjà"')).toEqual(plain);
});

for (const command of [
  "gh pr create --repo owner/name",
  "gh pr create \\\n  --repo owner/name",
  "gh \\\n  pr create -R owner/name",
  "gh pr create --repo owner/name>out.txt",
  "gh pr create -R owner/name<input.txt",
  "gh pr create --repo=owner/name",
  "gh pr create -R owner/name",
  "gh -R owner/name pr create",
  "echo --repo wrong/repo;gh pr create -R owner/name;echo done",
]) {
  test(`checks the named repository for ${command}`, () => {
    writeFileSync(join(fake, "target"), "");
    git("update-ref", "refs/remotes/origin/trunk", "HEAD");
    openPullRequests([{ number: 7, head: "other", files: ["a.txt"] }]);
    commit("a.txt", "a");
    expect(guard(command).code).toBe(2);
  });
}

test("ignores a repository flag on the next command", () => {
  openPullRequests([{ number: 7, head: "other", files: ["a.txt"] }]);
  commit("a.txt", "a");
  const command = "gh pr create \\\n  --draft\ngh pr list -R wrong/repo";
  expect(guard(command).code).toBe(2);
});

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

test("passes, and says so, when this branch's changes cannot be read", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  // On main itself there is no diff against origin/main.
  const result = guard("gh pr create --title x");
  expect(result.code).toBe(0);
  const shown = JSON.parse(result.shown).systemMessage;
  expect(shown).toContain("not checked");
  expect(shown).toContain("could not be read");
});

test("does not count an open pull request whose files cannot be read", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: [] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("a.txt", "a");
  const result = guard("gh pr create --title x");
  expect(result.code).toBe(0);
  expect(JSON.parse(result.shown).systemMessage).toContain(
    "the files of #7 could not be read, so they were not counted",
  );
});

test("blocks on a real overlap and lists the unread pull requests apart", () => {
  openPullRequests([
    { number: 7, head: "docs/readme", files: [] },
    { number: 9, head: "feat/b", files: ["b.txt"] },
  ]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  const result = guard("gh pr create --title x");
  expect(result.code).toBe(2);
  expect(result.said).toContain(
    "#9  pull request 9  [feat/b]: 1 of the same file(s)",
  );
  expect(result.said).not.toContain("#7  pull request 7");
  expect(result.said).toContain(
    "Not counted: the files of #7 could not be read",
  );
});

test("reads the branch --head names, not the checked-out one", () => {
  openPullRequests([{ number: 9, head: "feat/b", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  git("checkout", "-q", "main");
  const result = guard("gh pr create --head feat/a --title x");
  expect(result.code).toBe(2);
  expect(result.said).toContain("#9");
});

test("reads a --head branch that exists only on origin", () => {
  openPullRequests([{ number: 9, head: "feat/b", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  git("push", "-q", "origin", "feat/a");
  git("checkout", "-q", "main");
  git("branch", "-q", "-D", "feat/a");
  const result = guard("gh pr create -H owner:feat/a --title x");
  expect(result.code).toBe(2);
  expect(result.said).toContain("#9");
});

test("--head written inside a quoted title is not taken for the option", () => {
  openPullRequests([{ number: 9, head: "feat/b", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  const result = guard('gh pr create --title "fix --head parsing"');
  expect(result.code).toBe(2);
  expect(result.said).toContain("#9");
});

test("--base written inside a quoted body is not taken for the option", () => {
  openPullRequests([{ number: 9, head: "feat/b", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  const result = guard('gh pr create --title x --body "moved --base other"');
  expect(result.code).toBe(2);
});

test("a quoted --head value is read", () => {
  openPullRequests([{ number: 9, head: "feat/b", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  git("checkout", "-q", "main");
  const result = guard('gh pr create --head "feat/a" --title x');
  expect(result.code).toBe(2);
});

test("passes, and says so, when the --head branch is not in this clone", () => {
  openPullRequests([{ number: 9, head: "feat/b", files: ["b.txt"] }]);
  const result = guard("gh pr create --head feat/missing --title x");
  expect(result.code).toBe(0);
  expect(JSON.parse(result.shown).systemMessage).toContain(
    "The changes of feat/missing",
  );
});

test("STACK_OK=1 no longer lets an overlap through", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  const result = guard("STACK_OK=1 gh pr create --title x");
  expect(result.code).toBe(2);
  expect(result.said).not.toContain("STACK_OK");
  expect(result.said).toContain("take that edit out");
});

test("passes when every shared file is on the harmless list", () => {
  openPullRequests([
    {
      number: 7,
      head: "docs/readme",
      files: ["CHANGELOG.md", "bun.lock", "packages/x/package-lock.json"],
    },
  ]);
  git("checkout", "-q", "-b", "feat/a");
  commit("CHANGELOG.md", "changelog");
  commit("bun.lock", "lock");
  mkdirSync(join(work, "packages/x"), { recursive: true });
  commit("packages/x/package-lock.json", "nested lock");
  commit("b.txt", "b");
  expect(guard("gh pr create --title x").code).toBe(0);
});

test("blocks when a harmless file is shared with one that is not", () => {
  openPullRequests([
    { number: 7, head: "docs/readme", files: ["bun.lock", "b.txt"] },
  ]);
  git("checkout", "-q", "-b", "feat/a");
  commit("bun.lock", "lock");
  commit("b.txt", "b");
  const result = guard("gh pr create --title x");
  expect(result.code).toBe(2);
  expect(result.said).toContain("1 of the same file(s)");
});

test("a harmless name only counts as the whole file name", () => {
  openPullRequests([
    { number: 7, head: "docs/readme", files: ["docs/CHANGELOG.md.bak"] },
  ]);
  git("checkout", "-q", "-b", "feat/a");
  mkdirSync(join(work, "docs"), { recursive: true });
  commit("docs/CHANGELOG.md.bak", "backup");
  expect(guard("gh pr create --title x").code).toBe(2);
});

test("an explicit --base other than the default branch is already a stack", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  expect(guard('gh pr create --base "docs/readme" --title x').code).toBe(0);
});

test("ignores gh pr create inside a quoted string", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  const rule = `jq '.allow += ["Bash(gh pr create:*)"]' settings.json`;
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
        env: { ...cleanEnvironment(), PATH: `${fake}:${process.env.PATH}` },
      }).exitCode;
    expect(run("gh pr create --title x")).toBe(0);
    expect(run(`cd "${work}" && gh pr create --title x`)).toBe(2);
  } finally {
    rmSync(elsewhere, { recursive: true, force: true });
  }
});

test("a <<- heredoc ends at its word after leading tabs", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  const command = "cat <<-EOF\n\tNotes.\n\tEOF\ngh pr create --title x";
  // On main the guard reaches its check and passes with a message.
  expect(guard(command).shown).toContain("Stack guard: not checked");
});

test("apostrophes inside double quotes do not hide the command", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  const command = `git commit -m "fix: don't lose state" && gh pr create --title "fix: it's safe"`;
  // On main the guard reaches its check and passes with a message.
  expect(guard(command).shown).toContain("Stack guard: not checked");
});

test("follows several cd in order, including a quoted folder", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  const parent = join(root, "with space");
  Bun.spawnSync(["mkdir", "-p", parent]);
  Bun.spawnSync(["mv", work, join(parent, "work")]);
  work = join(parent, "work");
  const run = Bun.spawnSync(["bash", HOOK], {
    cwd: root,
    stdin: new TextEncoder().encode(
      JSON.stringify({
        tool_input: {
          command: `cd "with space" && cd work && gh pr create --title x`,
        },
      }),
    ),
    env: { ...cleanEnvironment(), PATH: `${fake}:${process.env.PATH}` },
  });
  expect(run.exitCode).toBe(2);
});

test("compares file names with characters git would quote", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["café.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("café.txt", "c");
  expect(guard("gh pr create --title x").code).toBe(2);
});

test("blocks when there are more open pull requests than it can read", () => {
  openPullRequests(
    Array.from({ length: 100 }, (_, i) => ({
      number: i + 1,
      head: `feat/other-${i}`,
      files: [`other-${i}.txt`],
    })),
  );
  git("checkout", "-q", "-b", "feat/a");
  commit("a.txt", "a");
  const result = guard("gh pr create --title x");
  expect(result.code).toBe(2);
  expect(result.said).toContain("not all could be checked");
});

test("still guards gh pr create that reads its body from a heredoc", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["README.md"] }]);
  const command = "gh pr create --title x --body-file - <<'EOF'\nBody.\nEOF";
  // On main the guard reaches its check and passes with a message.
  expect(guard(command).shown).toContain("Stack guard: not checked");
});

test("printing a pull request command is not opening one", () => {
  openPullRequests([{ number: 7, head: "docs/readme", files: ["b.txt"] }]);
  git("checkout", "-q", "-b", "feat/a");
  commit("b.txt", "b");
  expect(guard("echo gh pr create").code).toBe(0);
  expect(guard("printf '%s' gh pr create").code).toBe(0);
  expect(guard("echo ready && gh pr create").code).toBe(2);
  expect(guard("env GH_PAGER= /usr/local/bin/gh pr create").code).toBe(2);
  expect(guard("env -u GH_PAGER gh pr create").code).toBe(2);
  expect(guard("command -- gh pr create").code).toBe(2);
  expect(guard("sudo -u root gh pr create").code).toBe(2);
});
