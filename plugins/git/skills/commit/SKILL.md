---
name: commit
description: Analyze changes, generate commit messages, run QA checks, and create grouped commits
argument-hint: [files...] [--all] [--amend] [--message="text"] [--dry-run] [--compare] [--quick]
allowed-tools: Bash, Read, Edit, Write, Grep, Glob, Bash(git *), Bash(task *)
user-invocable: true
---

# Commit: $ARGUMENTS

Turn the working changes into focused commits that pass every hook, each with a
conventional message, and leave the branch ready to push. Related files share a
commit and unrelated changes get their own. Tasks in `.tmp/TODO.md` that the
commits finish move to Done. The pre-push hook has passed, or its failure is
explained, before the summary is shown.

Plan the steps yourself. The hard rules hold in every mode. The stages say what
each one must achieve, in the order that matters.

## Inputs

| Input              | Effect                                                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| none               | Commit what is staged. With nothing staged, stop and say to stage files with `git add <file>` or pass `--all`.                                                             |
| `files...`         | Stage and commit these paths. Each must exist or be a tracked file deleted in the working tree; otherwise stop and name it.                                                |
| `--all`            | Commit every modified, deleted and untracked file. List them with `git status --porcelain=v1 -z -uall`, which gives each file with its exact path, and stage them by name. |
| `--amend`          | Amend the previous commit. Only when the user passes it.                                                                                                                   |
| `--message="text"` | One commit with this message and no grouping. The message rules still apply.                                                                                               |
| `--dry-run`        | Run stages 1 to 5 without the tests, print the plan, and create no commit. Skips TODO sync and the pre-push run.                                                           |
| `--compare`        | After planning, compare the plan with the newest report for this repository and branch in the temporary directory, and show the files, groups and messages that changed.   |
| `--quick`          | Quick mode, below.                                                                                                                                                         |

`--no-verify` is not accepted. If it is passed, say so once and run with the
hooks.

## Hard Rules

- **Never bypass a hook.** No `--no-verify`, no short form of it, no hooks path
  override, no `HUSKY=0`, no other way round. Hooks check code quality and the
  message format. When one refuses, follow Failure Handling.
- **Never amend after a hook refusal.** A refused commit did not land, so
  `--amend` would rewrite the commit before it. A retry is always a new
  `git commit`, within the limit in Failure Handling.
- **Prove each commit landed.** Read `git rev-parse HEAD` before and after
  `git commit`. An unchanged `HEAD` is a refusal, whatever the output said.
  Report only SHAs read after the commit.
- **Stage files by name.** Never `git add -A`, `git add .` or `git commit -a`.
- **Stop on an unintended deletion.** Before each commit, read the deletions
  staged for that commit. A deletion of a path the inputs did not choose stops
  the run. Name the path and commit nothing. A deletion chosen by `files...` or
  `--all` is intended. A deletion that belongs to a later group is not staged
  yet and does not count.
- **Never commit a secret.** Scan the files to be committed for API keys, AWS
  access keys (`AKIA` and 16 more characters), private key blocks, JWTs and
  other secret values assigned in code. One hit blocks the whole run. List each
  file and what was found, say to remove it, and commit nothing.
- **Never commit unresolved conflicts.** A file listed by
  `git diff --name-only --diff-filter=U`, or holding conflict markers, blocks
  the run. List the files and the marker lines.
- **Keep partial staging.** A file with both staged and unstaged changes
  commits only its staged part. Do not re-add the whole file when staging a
  group.
- **Never 40 or more files in one commit.** Split them by function.
- **Write Conventional Commits.** The first line is `type(scope): description`
  with a type from feat, fix, docs, style, refactor, perf, test, build, ci and
  chore. It is at most 72 characters; rewrite a longer one shorter, never cut it
  off. The body has one bullet per file or change, saying what changed.
- **No external task or ticket IDs in messages.** They are internal to the
  operator. "feat(cli): implement task 1.2", "fix(paths): resolve issue in
  task 5" and a `Task: #1.2` footer are all wrong; "feat(cli): add selective
  tool installation" is right.
- **Never commit `.tmp/TODO.md`.** It is personal tracking.

## Stages

### 1. Check the Repository

Stop when the folder is not a Git repository, or when a merge is in progress
(`git rev-parse --git-path MERGE_HEAD` names a file that exists). Warn and go
on when the branch is `main` or `master`, suggesting a feature branch, and when
`HEAD` is detached, suggesting `git checkout -b <branch>`.

### 2. Choose and Check the Files

Collect the files from the inputs. Skip a file that still exists, unstage it,
and keep the reason for the report, when it:

- is empty or holds only whitespace;
- is JSON that `jq empty` rejects, YAML that `yamllint -d relaxed` rejects
  (when yamllint is installed), or JavaScript or TypeScript that the
  repository's own parser or compiler rejects;
- holds a work-in-progress marker: `WIP`, a `TODO:` about finishing, a `FIXME:`
  about something broken, or `HACK:`;
- holds debug code: `debugger;`, `console.debug`, or a `console.log` of a test
  string.

Show up to three matching lines for a marker or debug code. Deleted files skip
these checks. Apply the secret and conflict rules from Hard Rules here.

Warn, and keep the file, when it is over 1 MB (suggest Git LFS for binaries) or
partly staged (only the staged part is committed).

### 3. Group the Files

Group files by what they are for. These belong together:

- an implementation and its tests;
- a feature and its documentation;
- related bug fixes;
- build configuration (`package.json`, lock files, `Taskfile.yml`,
  `tsconfig.json`, `*.config.*`).

These go in separate commits: unrelated features, different bug fixes,
independent refactors, and a feature apart from an unrelated dependency update.
CI workflows form their own group.

Use one commit when `--message` is given, when there are fewer than five files
and all are related, or when the change is trivial, such as formatting, typos
or a dependency update. Order the groups with feature, test and docs groups
first and build and CI last. Every file that passed stage 2 is in exactly one
group.

### 4. Write the Messages

Read each group's diff. Choose the type from what the change does and the scope
from the area it touches. The description says what changed, such as "add
selective tool installation", and never a template like "update file.ts".
Apply the message rules from Hard Rules.

### 5. Run QA Before Committing

Run lint, typecheck and tests with the repository's own commands. Use the
`Taskfile.yml` tasks `lint`, `typecheck` and `test` where they exist, else its
package scripts or Makefile. Without a typecheck task, run `tsc --noEmit` in a
TypeScript project. Skip the tests in `--dry-run`.

The checks must cover what the commits will record. When a file to be
committed is partly staged, the working tree differs from it. Then export the
index with `git checkout-index -a --prefix=<temporary folder>/` and run the
checks there. When they cannot run there, for example because dependencies are
missing, run them in the working tree and record that they did not cover the
staged content. Stage 8 is then never skipped on their strength.

Record each check as passed, failed or skipped, with the command run. Stage 8
needs that list. When a check fails, stop before any commit. Name the failing
check and its fix (`task lint:fix` for lint, the compiler output for types, the
failing tests), and commit nothing.

### 6. Commit

With `--dry-run`, print the plan and stop:

```text
DRY RUN: would create <M> commits for <N> files

Commit 1 of <M>: <first line>
  Files (<count>):
    - <path> (<status>)
```

Otherwise commit one group at a time, with only that group's files staged, and
apply the staging, deletion and `HEAD` rules from Hard Rules to each. Before the
first commit, save the staged part of each partly staged file with
`git diff --cached --binary --no-textconv -- <file>`, and keep it until it is
restored. For each group, stage its whole files by name and
restore the saved part of its partly staged files with `git apply --cached`, so
their unstaged changes stay out of the commit. A refused commit follows
Failure Handling. When the run stops, report how many commits were created,
which group failed and why. Offer to fix the cause and run `/git:commit` again, or to undo the
commits created with `git reset HEAD~<N>`.

### 7. Sync TODO and Plans

Skip this stage when `.tmp/TODO.md` does not exist, in `--dry-run`, or when no
commit was created.

Match each commit against the tasks in the In Progress and Backlog tables. A
match needs overlap in both topic and file area. Compare the commit's scope and
description with the task text, case-insensitive, and the committed paths with
the task's notes. Never match on generic words such as "update" or "fix".

- An In Progress task the commit finishes leaves its table. Add
  `- [X] <task> (committed: <short SHA>)` under `## Done`, below today's date.
- A Backlog task the commit partly addresses, such as a prerequisite, moves to
  In Progress with the note `Started via <short SHA>`.
- When in doubt, leave the task alone. Never delete or change a task that does
  not clearly match.

When a task moved to Done has `Plan: <path>` in its notes, update that plan in
`.tmp/claude.plans.json`. Its entry has an `id` equal to the plan's filename
without `.md`. Set `status` to `done` when no In Progress or Backlog task still
names the plan, and to `partial` when some do. An entry with no status counts
as `active`.

### 8. Run the Pre-Push Hook

Run the pre-push hook now, so the user is not stopped at push time. Skip this
stage when:

- `--dry-run` is active;
- no commit was created;
- there is no pre-push hook;
- stage 5 already ran every check the hook runs on the committed content,
  they passed, and no file
  changed since. The hook runs them again when the user pushes.

Look for the hook in this order: `.husky/pre-push`, then `pre-push` in the
folder `git rev-parse --git-path hooks` prints, then a `.pre-commit-config.yaml`
with a `pre-push` stage. Run the pre-commit framework with
`pre-commit run --hook-stage pre-push`. Run a shell hook directly with the input
Git would give it:

```bash
LOCAL_REF="refs/heads/$(git branch --show-current)"
REMOTE_SHA=$(git rev-parse '@{u}' 2>/dev/null || echo 0000000000000000000000000000000000000000)
echo "$LOCAL_REF $(git rev-parse HEAD) $LOCAL_REF $REMOTE_SHA" |
  bash "$HOOK" origin "$(git remote get-url origin 2>/dev/null || echo origin)"
```

When the hook fails, fix it before the summary. The user cannot push until it
passes, whenever the fault came in, so never set it aside as "pre-existing" or
"unrelated". Read the output, fix the cause (types, failing tests, coverage,
lint with the repository's fixer), and run the hook again. When the toolchain
itself crashes, run the commands it wraps directly. Commit the fixes as a new
commit under the same rules, never an amend. A fix that touches only tests is
a `test:` commit.

### 9. Write the Report

Write the report to
`${TMPDIR:-${TEMP:-/tmp}}/commit-report-<repository>-<branch>-<YYYYmmdd-HHMMSS>.md`,
with `/` in the branch name written as `-`, never in the
project, and open it with `code` when VS Code is installed. It holds:

- the time in UTC, the branch, and the operator's Git name and email;
- the number of files analysed, committed and skipped, and of commits created;
- each commit's SHA, full message, and files with lines added and removed;
- each skipped file with its reason;
- each QA check's result, and the pre-push hook's source and result;
- how many commits the branch is ahead of its upstream.

### 10. Show the Summary

Print this and nothing else. No opening line, no closing suggestion.

```text
Commits:
   - <short SHA>: <first line>

TODO updates:
   - "<task>" → Done (was: In Progress)

Plan updates:
   - "<plan title>" → done (all tasks completed)

Pre-push validation: Passed (Husky)

Pre-push fixes:
   - Fixed 3 test failures in mcp.test.ts (commit abc1234)

Branch: <branch>
Ahead by <N> commit(s)
```

- List every commit created, the stage 8 fix commits included.
- Leave out the TODO, plan and fixes sections when they are empty.
- Always show the pre-push result ("No hooks detected", "Skipped: stage 5 ran
  its checks", passed or failed) and the branch status.
- When the pre-push hook still fails, say what failed in one line.
- No emojis, no "complete" banners, no reminder to `git push`.

## Failure Handling

- When a QA check in stage 5 refuses, stop. Report what refused and the fix,
  and commit nothing further.
- When a hook refuses a commit, fix the cause and commit again. When the same
  refusal comes back after two attempts, stop, report what refused and what
  you tried, and commit nothing further.
- When the pre-push hook fails in stage 8, fix it. When the same failure is
  still there after two attempts to fix it, stop trying. Explain what failed and what
  you tried, suggest specific next steps for the user, and still present the
  summary so the user sees what was committed.

## Quick Mode

`--quick` commits the files this conversation worked on, in one commit, for
small changes outside the main task.

- The files are those read, edited, written or named by path in the
  conversation that have changes in `git status`. Leave out ignored files,
  temporary files (`.tmp/*`, `*.log`) and files outside the repository.
- When none has changes, stop with "No modified files from conversation to
  commit" and list the files checked.
- Stage them by name and write one conventional message from what the
  conversation changed. Grouping, QA, TODO sync, the pre-push run and the report
  are skipped.
- Every hard rule applies, and a refused commit follows Failure Handling. When
  it still stops, name the likely cause (a hook found lint or type errors, or
  rejected the message format).
