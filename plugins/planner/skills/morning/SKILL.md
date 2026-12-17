---
name: morning
description: Plan the day in the task database with no questions asked. Brings work left from earlier days over to today while it fits each client's hours, and moves the rest to one of the next three working days. Changes only the day of a task; never deletes, completes or rewords, and never moves a task that is blocked, claimed, research or due within two working days. Logs every move in the vault. Built to run unattended from a scheduled routine. Use when the user says "/planner:morning", "plan the day for me", or "run the morning plan".
argument-hint: "[--dry-run]"
allowed-tools: Bash, PushNotification
user-invocable: true
---

# Morning Plan

One script plans the day and schedules the work. It uses the rules of the
commander's morning brief, so the plan it carries out is the plan the brief
would propose. Your part is to run it and report the result.

[`/planner:triage`](../triage/SKILL.md) proposes and waits. This skill moves
tasks without asking, because the operator agreed to that once, by scheduling
it.

## Step 1: Run the Script

```bash
DAY=$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts/day | sort -V | tail -1)
bun "$DAY/morning.ts"
```

Add `--dry-run` when the argument is `dry` or `--dry-run`. It then changes
nothing and writes the log to a temporary folder.

The script is part of the commander plugin, from version 0.35.0. When
`morning.ts` is not there, stop and say that the commander plugin must be
installed or updated. Do not plan the day by hand.

## What the Script Does

- **Order and load** are the brief's: priority, urgency and value for effort,
  against the hours in `~/.claude/commander/day.json`. See
  [Weekly Hours](../../../commander/skills/brief/SKILL.md#weekly-hours).
- **What fits** stays on today, or comes over to today from an earlier day.
- **What does not fit** goes to the lightest of its client's next three
  working days, and never to a day after it is due. A working day is not a
  shared day off, and not one in the client's `daysOff` in `day.json`.
- **On a client's day off** all of that client's other work moves on.
- **What keeps its day**, even a past one, is a task that is blocked, claimed
  by a session, research, due within two working days, or waiting on a review,
  a merge or a release.
- **A task with no day** stays without one.
- **Just before each move** it reads the task again, and leaves it when a
  session has claimed or changed it.
- **After each move** it checks that the task is on its new day and that its
  title, state, kind, value, effort and due date are as they were.
- **On a weekend or a day off** it moves nothing.

It adds the run to `Planner/Log — <date>.md` in the vault, with every move
and its reason. The script is the only writer of that file, so do not edit
it.

## Step 2: Report

The script prints one JSON object. Read `status`:

| `status`  | Say                                                   |
| --------- | ----------------------------------------------------- |
| `ok`      | `Day planned: N moves, M to decide. Log: <path>`      |
| `no plan` | The `reason`, and nothing else                        |
| `failed`  | `FAILED:` and the first line of `check`, with the log |

A non-zero exit with no JSON is a failure as well. Report what it printed to
stderr.

- Send the line as a push notification, with no task title in it. Skip the
  notification for `no plan` and for a dry run.
- On a dry run, list the moves as `client | task | from → to`. An item with no
  `title` belongs to a client whose titles stay out of this session. List it
  by its `id`.
- `decide` lists tasks that at least three earlier runs moved. Name them,
  because another new day will not get them done.
- Report each line of `warnings` that asks for a change in the config.

Do not repair a failed run by moving tasks yourself. The log and each task's
history, under the name `morning-plan`, say what was moved.
