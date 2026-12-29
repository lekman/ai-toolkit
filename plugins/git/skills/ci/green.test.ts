import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

let fake = "";

beforeEach(() => {
  fake = mkdtempSync(join(import.meta.dir, ".green-"));
  // Run the script's actual jq filters on the head commit fixtures.
  writeFileSync(
    join(fake, "gh"),
    `#!/usr/bin/env bash
set -o pipefail
case "$*" in
"pr view "*.number) echo 1 ;;
"pr view "*.headRefOid) echo abc123 ;;
"pr view "*.isDraft) echo false ;;
"pr view "*mergeStateStatus*) echo MERGEABLE/CLEAN ;;
"api graphql "*)
  if [ "$FAIL_PAGE" = first ]; then exit 1; fi
  if [ "$FAIL_PAGE" = last ]; then
    [ -f page ] && exit 1
    touch page
    echo "0 101 true next"
  else echo '0 0 false'; fi ;;
"repo view "*) echo '{"squashMergeAllowed":true}' ;;
"pr merge "*) echo "$*" > merge; exit "\${MERGE_STATUS:-0}" ;;
"api "*actions/runs*head_sha=abc123*) echo "$RUNS" ;;
"api "*commits/abc123/check-runs*) echo "$CHECKS" ;;
"api "*pulls/1/reviews*) echo "$REVIEWS" ;;
"api "*issues/1/comments*) echo '[]' ;;
"run list "*"-c abc123"*) echo "$RUNS" | jq .workflow_runs ;;
"pr checks "*) echo '[{"bucket":"pass"},{"bucket":"skipping"}]' ;;
*) echo "Unexpected gh $*" >&2; exit 2 ;;
esac | case "$*" in
"pr view "*|"api graphql "*|"pr merge "*) cat ;;
*) jq -r "\${!#}" ;;
esac
`,
    { mode: 0o755 },
  );
});

afterEach(() => rmSync(fake, { recursive: true, force: true }));

function green(
  bot: string,
  check: string,
  status = "completed",
  args: string[] = [],
  extra: Record<string, string> = {},
) {
  const run = Bun.spawnSync(
    ["bash", join(import.meta.dir, "green.sh"), ...args],
    {
      cwd: fake,
      env: {
        ...process.env,
        ...extra,
        PATH: `${fake}:${process.env.PATH}`,
        GREEN_REPO: "org/repo",
        GREEN_REVIEWER: "auto",
        RUNS: JSON.stringify({
          workflow_runs: [
            {
              name: "Claude Review",
              status: "completed",
              conclusion: "success",
            },
            { name: "Build", status, id: 42 },
          ],
        }),
        CHECKS: JSON.stringify({
          check_runs: [{ name: check, conclusion: "neutral" }],
        }),
        REVIEWS: JSON.stringify(
          bot
            ? [
                {
                  user: { type: "Bot", login: bot },
                  commit_id: "abc123",
                  body: "reviewed 2 out of 2 changed files",
                },
              ]
            : [],
        ),
      },
    },
  );
  return { code: run.exitCode, output: run.stdout.toString() };
}

for (const status of ["queued", "pending", "waiting", "requested"]) {
  test(`blocks a ${status} workflow before any jobs appear`, () => {
    const result = green("copilot", "Lint", status);
    expect(result.code).toBe(1);
    expect(result.output).toMatch(/4 checks +FAIL .*Build/);
  });
}

for (const bot of ["claude", "copilot", "coderabbit"]) {
  test(`neutral ${bot} check overrides apparent review evidence`, () => {
    const result = green(bot, bot.toUpperCase());
    expect(result.code).toBe(1);
    expect(result.output).toMatch(
      /2 review on head +FAIL .*review did not happen/,
    );
    expect(result.output).toContain("4 checks               PASS");
  });

  test(`ready with ${bot} and a neutral lint check`, () => {
    const result = green(bot, "Lint");
    expect(result.code).toBe(0);
    expect(result.output).toContain("=> GREEN");
  });
}

test("detects a neutral reviewer even before a bot posts", () => {
  const result = green("", "CodeRabbit");
  expect(result.code).toBe(1);
  expect(result.output).toMatch(
    /2 review on head +FAIL .*review did not happen/,
  );
});

const merged = () => existsSync(join(fake, "merge"));

test("does not merge after a failed thread page", () => {
  for (const page of ["first", "last"]) {
    rmSync(join(fake, "page"), { force: true });
    const result = green("copilot", "Lint", "completed", ["--merge"], {
      FAIL_PAGE: page,
    });
    expect(result.code).toBe(1);
    expect(result.output).toContain("could not read all review threads");
    expect(result.output).toContain("NOT GREEN");
    expect(merged()).toBe(false);
  }
});

test("propagates a refused merge", () => {
  const result = green("copilot", "Lint", "completed", ["--merge"], {
    MERGE_STATUS: "3",
  });
  expect(merged()).toBe(true);
  expect(result.code).toBe(3);
  expect(result.output).not.toContain("merged (");
});

test("reports admin mode only when requested", () => {
  const plain = green("copilot", "Lint", "completed", ["--merge"]);
  expect(plain.code).toBe(0);
  expect(plain.output).toContain("merged (--squash)");
  expect(readFileSync(join(fake, "merge"), "utf8")).not.toContain("--admin");
  const admin = green("copilot", "Lint", "completed", ["--merge", "--admin"]);
  expect(admin.output).toContain("merged (--squash, admin)");
  expect(readFileSync(join(fake, "merge"), "utf8")).toContain("--admin");
});
