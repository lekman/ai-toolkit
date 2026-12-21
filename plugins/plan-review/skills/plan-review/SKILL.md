---
name: plan-review
description: Plan a change as one Markdown file with decisions, D2 diagram views and steps, check it, and show each view as a diagram in the conversation, so the operator reviews the plan by replying before any code is written. Revise the same file from the reply, and build only an approved version. Use when the user says "/plan-review <task>", "plan this with diagrams", "show me the plan as diagrams" or "review the plan before you build".
---

# Plan Review

Plan the change, show the plan as diagrams in this conversation, and wait.
Build nothing until the operator approves a version.

Run every command below as `bun <skill-base-dir>/../../scripts/cli.ts
<command>`, written out in full each time: a shell variable does not
survive from one command to the next. Below, `plan-review <command>` is
short for that line.

Each command works on `.plan-review/plan.md` in the current folder. Pass
`--plan <path>` for another file.

## 1. Write the Plan

1. Read the code the task touches, then the guide: `plan-review guide` prints its
   path. It describes the file, the views and the classes.
2. Read `~/.config/plan-review/preferences.md` if it exists. It holds the
   operator's preferences for plans, such as "keep it to three views".
3. `plan-review init` writes a starter file. Replace every `{…}` in it.

## 2. Check It

Run `plan-review check` and fix every error it reports, then the warnings you
can. It exits 0 when there are no errors. When it says d2 is missing, tell
the operator the install line it prints, and stop.

## 3. Show It

Run `plan-review render`. It saves the version and prints JSON with the version,
the goal, the decisions and one SVG file per view.

Send one short message with the title, the goal and the decisions, each
with its options and the recommended one marked. Then send each view's SVG
with the file-sending tool (`SendUserFile`) and its display set to
`render`, so the Claude app draws it inline. Put the view's heading in the
message that goes with it.

When this session has no file-sending tool, or the diagrams do not show
inline, say so in one line with the SVG paths, and stop. Do not take an
approval for a plan whose diagrams the operator has not seen.

From version 2 on, the JSON's `since` names the views, decisions and steps
that changed since the version before. Show only the views that changed,
and say in one line what changed and why.

Then **stop and wait** for the operator's reply.

## 4. Revise or Build

- **A reply that answers a decision or asks for a change.** Revise the
  same plan file. Keep the id of each decision and step whose meaning did not
  change, give a new one the next free number, and keep a view's heading
  while its claim holds: views are matched by heading between versions. Check it, render
  it and show it again (step 3).
- **A reply that approves the plan**, such as "approved" or "go ahead".
  Run `plan-review approve`, which records the version in
  `.plan-review/approved.md`, and build the steps in order, one pull
  request for each `pr:` letter.
- **A reply that leaves a decision open.** Keep it open and carry on with
  the rest. Do not build a step that depends on it.

## Files

| Path                                | What it is                         |
| ----------------------------------- | ---------------------------------- |
| `.plan-review/plan.md`              | The plan.                          |
| `.plan-review/versions/v<n>.md`     | Each version that was shown.       |
| `.plan-review/render/v<n>/V<k>.svg` | The views of each version, as SVG. |
| `.plan-review/approved.md`          | The version the operator approved. |

Add `.plan-review/` to the repository's `.gitignore` when the plan should
not be committed.
