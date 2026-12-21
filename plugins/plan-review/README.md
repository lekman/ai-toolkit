# plan-review

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Review an agent's plan as diagrams before any code is written. The agent
writes its plan as one Markdown file with decisions, [D2](https://d2lang.com)
views and steps. A check names what would make it hard to review. Then the
agent shows each view as a diagram in the conversation, and you answer by
replying. The agent revises the same file, and builds only a version you
approved.

```text
/plugin install plan-review@ai-toolkit
/plan-review CSV export times out on large accounts. Fix it.
```

## What You Need

- [Bun](https://bun.sh), which runs the scripts.
- The `d2` binary: `brew install d2`, or see the
  [install page](https://d2lang.com/tour/install). The check says so when
  it is missing.
- A Claude client that shows a sent SVG inline, such as the Claude app.
  Where the session cannot show them, the agent says so and stops.

## How a Review Goes

1. **The agent writes the plan** in `.plan-review/plan.md`, from the
   [guide](skills/plan-review/guide.md). There is a full example in
   [examples/csv-export.md](examples/csv-export.md).
2. **It checks the plan** and fixes what the check reports.
3. **It shows the plan.** One message holds the goal and the decisions,
   with the recommended option marked. Each view follows as a diagram.
4. **You reply in words.** Answer a decision, name a part that is wrong, or
   approve.
5. **It revises the plan** and shows only the views that changed, with a
   line on what changed. Decisions and steps keep their ids. Views are
   matched by heading, and their ids follow their order.
6. **When you approve,** it records the version in
   `.plan-review/approved.md` and builds the steps in order.

In a diagram, the shape says what kind of thing a part is (a service, a
store, a queue, a person or an external system). The colour says what the
plan does to it: green is new, yellow is changed, red with a dashed line is
removed. Everything else stays as it is.

## The Command Line

The skill runs these, and you can too, from the project that holds the plan.
`<plugin>` is the folder the plugin is installed in. Each works on `.plan-review/plan.md`
in the current folder, or on the file `--plan <path>` names.

| Command                               | Does                                                           |
| ------------------------------------- | -------------------------------------------------------------- |
| `bun <plugin>/scripts/cli.ts init`    | Writes a starter plan. `--force` overwrites one.               |
| `bun <plugin>/scripts/cli.ts check`   | Checks the plan and compiles its views. `--json` for a report. |
| `bun <plugin>/scripts/cli.ts render`  | Saves the version and renders each view to SVG. Prints JSON.   |
| `bun <plugin>/scripts/cli.ts approve` | Records the last rendered version as approved.                 |
| `bun <plugin>/scripts/cli.ts guide`   | Prints the path of the guide the agent follows.                |

Exit codes: 0 fine, 1 the plan has errors or the command failed, 2 the
command was used wrongly.

`render` starts a new version only when the plan's text changed since the
last one. From version 2 on, its `since` field names the views, decisions
and steps that changed. `approve` refuses a plan whose text was never
rendered, so a version is approved only after it was shown.

## Your Preferences

Write how you like your plans in `~/.config/plan-review/preferences.md`,
such as "always include a rollout view". The agent reads it before it
writes a plan.

## Where the Files Are

| Path                                | What it is                      |
| ----------------------------------- | ------------------------------- |
| `.plan-review/plan.md`              | The plan, in your project.      |
| `.plan-review/versions/v<n>.md`     | Each version that was rendered. |
| `.plan-review/render/v<n>/V<k>.svg` | The views of each version.      |
| `.plan-review/approved.md`          | The version you approved.       |

Add `.plan-review/` to `.gitignore` when plans should stay out of git. The
plugin makes no network requests: `d2` draws the diagrams on your machine.

## Later

A review page over the tailnet, for plans from sessions you are not talking
to, with comments on single parts and the review sent back to the terminal
that wrote the plan, is planned in
[lekman/ai-toolkit#421](https://github.com/lekman/ai-toolkit/issues/421).

## Credit

The plan format and the check's rules follow
[herdr-architect](https://github.com/jordyvanvorselen/herdr-architect) by
Jordy van Vorselen (MIT). See [NOTICE](NOTICE).
