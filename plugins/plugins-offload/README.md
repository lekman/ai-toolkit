# Plugins Offload

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Find the plugins and skills you have stopped using, and turn off the ones you
choose. Every enabled plugin adds its skill descriptions to each new session.
A plugin you never use is a fixed cost with no return.

Claude Code already records when each skill was last used. One script joins
that record with your enabled plugins and your own skills, and the
[review](skills/review/SKILL.md) skill shows the result and turns off only
what you say yes to.

```text
/plugin install plugins-offload@ai-toolkit
/plugins-offload:review 30
```

Example report:

```text
Skill use on this machine, from /Users/you/.claude.json
Unused means no use in the last 30 days.

Plugins where no skill was used (2)
  reports@example    3 skills    never used
  deploy@example     7 skills    last use 104 days ago   also has: hooks

Plugins in use, with unused skills (1)
  planner@example   2 of 10: archive (85 days), pull (never)

Your own skills, unused (1)
  roll-call (41 days)

Turn a plugin off:   claude plugin disable <plugin>
Turn it on again:    claude plugin enable <plugin>
```

## Where the Numbers Come From

| Source                                     | What the script reads                                                         |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| `~/.claude.json`, key `skillUsage`         | For each skill, a use count and the time of the last use                      |
| `~/.claude/settings.json`                  | Which plugins are enabled                                                     |
| `~/.claude/plugins/installed_plugins.json` | Where each plugin is installed                                                |
| Each plugin's folder                       | Its skills, and whether it has hooks, agents or an MCP server                 |
| Each plugin's `plugin.json`                | Its name, and any extra skill folders, command files and agent files it lists |
| `~/.claude/skills`                         | Your own skills                                                               |

A skill counts as unused when the record has no entry for it, or when its last
use is the given number of days ago or more. A plugin counts as unused when
every one of its skills is unused, at least one of them is in the model's list,
and it was not installed inside the window. A plugin installed less than the
given number of days ago, by `installedAt` in `installed_plugins.json`, is
left out of the report, because it cannot have a full window of use. A plugin
with no readable `installedAt` is judged by its skills' use alone. A plugin whose skills are
all kept out of the model's list is left out too, because turning it off saves
no context.

A skill that is already kept out of the model's list is not offered again.
That covers a skill with `disable-model-invocation: true` in its front matter,
and one of your own skills set to `"off"` or `"user-invocable-only"` in
`skillOverrides` in the user settings.

The record was observed on Claude Code 2.1.331, where a skill the model
started raised that skill's count and set its last use. If a later version
moves or renames the record, the script stops with an error and does not
report every skill as never used.

## What It Cannot See

- **Other machines.** Each machine keeps its own record.
- **Use outside Claude Code.** A skill you use only in the Claude apps shows
  as never used.
- **Plugins enabled for one project.** Only the user settings are read.
- **Skills that come from your claude.ai account.** They are not in the user
  settings.
- **Hooks, agents and MCP servers.** Only skills have a last-use time. The
  report marks a plugin that has these parts with "also has", because they may
  run every day while its skills go unused.

## What You Can Turn Off

| What                             | How                                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| A whole plugin                   | `claude plugin disable <plugin>`. It stays installed                                                                           |
| One of your own skills           | `skillOverrides` in the settings, or the `/skills` menu                                                                        |
| One skill inside a plugin        | Not possible from the settings. `skillOverrides` does not apply to plugin skills                                               |
| A skill in a plugin you maintain | `disable-model-invocation: true` in its front matter keeps the slash command and removes the description from the model's list |

The skill turns off plugins and your own skills. It never uninstalls a plugin
and never edits a plugin's files.

## Turn a Plugin On Only When You Need It

Some plugins are used now and then, but they cost context in every session
while they are on. One example is a plugin whose agents build a code graph.
The [toggle](skills/toggle/SKILL.md) skill turns such a plugin on for the work
that needs it, and off again afterwards.

```text
/plugins-offload:toggle understand-anything on
/reload-plugins
...
/plugins-offload:toggle understand-anything off
/reload-plugins
```

The skill runs `claude plugin enable` or `claude plugin disable` at the user
scope. Without `on` or `off`, it switches the plugin to the other state. The
change reaches the running session after `/reload-plugins`, or in the next
session. The plugin stays installed while it is off.

The toggle has to live outside the plugin it switches, because a plugin that
is off loads none of its skills.

## The Script

`src/offload.ts` is the source. `scripts/offload.mjs` is the same code bundled
for Node with no dependencies, so the skill runs on a machine without Bun.

```bash
node plugins/plugins-offload/scripts/offload.mjs --days 60
node plugins/plugins-offload/scripts/offload.mjs --json
```

| Flag           | Default                                    |
| -------------- | ------------------------------------------ |
| `--days`       | 30                                         |
| `--json`       | Off. Prints the whole report as JSON       |
| `--state`      | `~/.claude.json`                           |
| `--settings`   | `~/.claude/settings.json`                  |
| `--installed`  | `~/.claude/plugins/installed_plugins.json` |
| `--skills-dir` | `~/.claude/skills`                         |

When `CLAUDE_CONFIG_DIR` is set, the settings, the install list and the skills
folder are read from that folder. The state file is read from there too when
it exists there.

## Build

A plugin is installed by copying its folder, and nothing is built on the
machine that installs it. The bundle is therefore committed.

```bash
cd plugins/plugins-offload && bun run build
```

A test fails when `scripts/offload.mjs` does not match the source, so a change
to `src/offload.ts` cannot land without its bundle.

## Tests

```bash
cd plugins/plugins-offload && bun test
```

The tests build a settings folder in a temporary directory, check each rule
above, and run the bundle under Node.
