import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

let fake = "";

beforeEach(() => {
  fake = mkdtempSync(join(import.meta.dir, ".green-"));
  // Run the script's actual jq filters on the head commit fixtures.
  writeFileSync(
    join(fake, "gh"),
    `#!/usr/bin/env bash
case "$*" in
"pr view "*.number) echo 1 ;;
"pr view "*.headRefOid) echo abc123 ;;
"pr view "*.isDraft) echo false ;;
"pr view "*mergeStateStatus*) echo MERGEABLE/CLEAN ;;
"api graphql "*) echo '0 0 false' ;;
"api "*actions/runs*head_sha=abc123*) echo "$RUNS" ;;
"api "*commits/abc123/check-runs*) echo "$CHECKS" ;;
"api "*pulls/1/reviews*) echo "$REVIEWS" ;;
"api "*issues/1/comments*) echo '[]' ;;
"run list "*"-c abc123"*) echo "$RUNS" | jq .workflow_runs ;;
"pr checks "*) echo '[{"bucket":"pass"},{"bucket":"skipping"}]' ;;
*) echo "Unexpected gh $*" >&2; exit 2 ;;
esac | case "$*" in
"pr view "*|"api graphql "*) cat ;;
*) jq -r "\${!#}" ;;
esac
`,
    { mode: 0o755 },
  );
});

afterEach(() => rmSync(fake, { recursive: true, force: true }));

function green(bot: string, check: string, status = "completed") {
  const run = Bun.spawnSync(["bash", join(import.meta.dir, "green.sh")], {
    cwd: fake,
    env: {
      ...process.env,
      PATH: `${fake}:${process.env.PATH}`,
      GREEN_REPO: "org/repo",
      GREEN_REVIEWER: "auto",
      RUNS: JSON.stringify({
        workflow_runs: [
          { name: "Claude Review", status: "completed", conclusion: "success" },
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
  });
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
