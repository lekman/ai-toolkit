---
name: review
description: List the plugins and skills that have not been used for a number of days, from Claude Code's own usage record, and turn off the plugins the operator chooses. Use when the user says "/plugins-offload:review", "which plugins do I not use", "offload unused skills", or "trim my plugins".
argument-hint: "[days]"
user-invocable: true
disable-model-invocation: true
---

# Review Unused Plugins and Skills

Find what the operator has stopped using, and turn off only what they choose.
Every enabled plugin adds its skill descriptions to each new session, so a
plugin that is never used is a fixed cost with no return.

The CLI is `node "${CLAUDE_PLUGIN_ROOT}/scripts/offload.mjs"`. In a clone of
the toolkit it is `node plugins/plugins-offload/scripts/offload.mjs`. It reads
files and changes nothing. Do not count or sort by hand; use its output.

## Step 1: Run the Report

Use the number of days from the argument, or 30 when none is given.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/offload.mjs" --days 30
```

If the script reports that the state file or the `skillUsage` record is
missing, stop and say so. Do not treat that as "nothing has been used".

## Step 2: Show What It Found

Show the report as it is. Then say, in a few lines, what it means:

- **Plugins where no skill was used** are the ones worth turning off.
- A line that ends in **also has** names hooks, agents or an MCP server. The
  record covers skills only, so those parts may be in daily use. Turning the
  plugin off stops them too. Say which parts would stop.
- **Plugins in use, with unused skills** cannot be trimmed one skill at a
  time. Claude Code's `skillOverrides` setting does not apply to plugin
  skills.
- **Your own skills** can be hidden one at a time, see Step 4.

## Step 3: Ask Which to Turn Off

Ask the operator which plugins to turn off. Name each one in the question.
Use a question with choices where the session has one, and allow several
choices. Recommend a plugin only when none of its skills was ever used, or
when it has no hooks, agents or MCP server.

Never turn a plugin off without a yes that names it. "All of them" is a yes
only for the plugins listed in the question it answers.

## Step 4: Turn Off What Was Chosen

For each plugin the operator chose:

```bash
claude plugin disable <plugin>
```

For one of the operator's own skills, set it in `skillOverrides` in the user
settings file. `"user-invocable-only"` hides it from the model and keeps the
slash command. `"off"` hides it everywhere.

```json
{
  "skillOverrides": {
    "my-skill": "user-invocable-only"
  }
}
```

Do not uninstall a plugin, delete a skill folder or edit a plugin's files.
Turning a plugin off keeps it installed, so turning it on again is one
command.

## Step 5: Report

List each plugin and skill that was turned off, and give the command that
turns each plugin on again:

```bash
claude plugin enable <plugin>
```

Say that the change applies to new sessions, and that `/reload-plugins`
applies it to a running one.

## What the Report Cannot See

- **Other machines.** The record is kept on each machine.
- **Use outside Claude Code.** A skill used only in the Claude apps shows as
  never used.
- **Plugins enabled for one project.** The script reads the user settings.
- **Skills that come from the claude.ai account.** They are not in the user
  settings, so they are not listed.
- **Hooks, agents and MCP servers.** Claude Code records the last use of
  skills. The report says when a plugin has these parts and cannot say when
  they last ran.
