---
name: toggle
description: Turn an installed plugin on for the work that needs it and off again afterwards, so its skills and agents stay out of every other session. Use when the user says "/plugins-offload:toggle <plugin> on|off", "start understand-anything", "turn on <plugin>", "stop <plugin>", or "switch <plugin> off".
argument-hint: "<plugin> [on|off]"
user-invocable: true
---

# Turn a Plugin On or Off

Some plugins are needed only now and then. One example is a plugin whose
agents build a code graph. While a plugin is on, its skill and agent
descriptions are in the context of every session. This skill turns a plugin
on for the work that needs it, and off again when that work is done.

A plugin that is off stays installed. Its files, its settings and its data
stay where they are.

Run this skill only when the operator asks for it. Never turn a plugin on or
off because a task would go better with it. Ask instead.

## Step 1: Find the Plugin

The argument names the plugin and, after it, `on` or `off`. The name can be
short, such as `understand-anything`, or the full id, such as
`understand-anything@understand-anything`.

```bash
claude plugin list --json
```

Use only the entries with `"scope": "user"`. When the name holds an `@`, it
is a full id, so find the entry whose `id` equals it. Otherwise find the
entries whose `id` starts with the name, followed by `@`.

- **No entry**: the plugin is not installed. Say so and stop. Do not install
  it.
- **More than one entry**: ask which id is meant.
- **No `on` or `off` in the argument**: the action is the opposite of the
  entry's `enabled` value.

## Step 2: Turn It On or Off

```bash
claude plugin enable <id> --scope user --json
claude plugin disable <id> --scope user --json
```

The command prints one line of JSON. A result with `"failureCode":
"already_in_goal_state"` exits with 1, but nothing is wrong. The plugin was
already in the state that was asked for. Report it as done.

Any other failure is a real failure. Show its `message` and stop.

Use the user scope only. A plugin turned on for one project lives in that
project's settings, and this skill does not change it.

## Step 3: Say When It Applies

The change does not reach the session that is already running. Tell the
operator to type `/reload-plugins` to load it now. A new session also picks it
up. The skill cannot run `/reload-plugins` itself, because it is a Claude Code
command and not a shell command.

When the plugin was turned on, end with the command that turns it off again,
so it does not stay on by mistake:

```text
/plugins-offload:toggle <plugin> off
```
