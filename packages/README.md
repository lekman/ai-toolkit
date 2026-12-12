# Packages

[ai-toolkit](../README.md)

Runnable code: CLIs, MCP servers, editor extensions, base projects, and a
lint config. Everything else in this repo is instructions and config for
Claude; this folder is software you install and run.

Built with Bun, published for Node. Dependencies are bundled into the build, so
a published package installs nothing and runs under plain `npx` on Node 20 or
later. Bun is a build-time tool here, not something users need.

| Package                                                 | What it does                                                                                                                                                                                                                                                                                                                                              | Practice                                                           |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [claude-local/](claude-local/README.md)                 | Runs Claude Code against a model on your own machine. Installs the backend on first run, swaps models with `--switch`, and passes anything it does not recognise through to `claude`.                                                                                                                                                                     | [local-models](../practices/local-models/README.md)                |
| [claude-bedrock/](claude-bedrock/README.md)             | Runs one session on AWS Bedrock without switching your global settings. A launcher only: setup stays with Claude Code's own `/setup-bedrock`.                                                                                                                                                                                                             | [bedrock](../practices/bedrock/README.md)                          |
| [claude-foundry/](claude-foundry/README.md)             | The same for Microsoft Foundry, which has no setup wizard and checks nothing before the first request. So it also validates the configuration and the Azure session, and its `--setup` is the missing wizard: it deploys the models through the Azure CLI and writes the env file.                                                                        | [foundry](../practices/foundry/README.md)                          |
| [claude-docker/](claude-docker/README.md)               | Runs one task in a container that clones only that task's repo and branch, with a dedicated account's key. Permissions are bypassed inside, because the boundary replaces the prompt.                                                                                                                                                                     | [isolated-container](../practices/isolated-container/README.md)    |
| [vscode-planner/](vscode-planner/README.md)             | A VS Code sidebar showing today's and tomorrow's tasks from the Obsidian dashboard, filtered to the client that owns the repository you have open. Read-only.                                                                                                                                                                                             | [planner](../plugins/planner/README.md)                            |
| [gh-events/](gh-events/README.md)                       | Polls GitHub for pull requests and issues across several accounts. Writes a registry of what is monitored and a log of changes (approved, CI failed, merged, conflict, issue assigned or closed) for a local consumer. A guard keeps every field to an enum, a number or an allow-listed repo name, so no author text reaches the machine. Notifies only. | [observability](../practices/observability/README.md)              |
| [dashboard-schema/](dashboard-schema/README.md)         | The data model for dashboard work items: a JSON Schema, the computed priority (business value against effort, raised by urgency), and Drizzle storage on Postgres.                                                                                                                                                                                        | [planner](../plugins/planner/README.md)                            |
| [tasks-mcp/](tasks-mcp/README.md)                       | The MCP server agents use instead of editing the dashboard: search, claim, update, log and complete items in the dashboard database, over the tailnet with a bearer token.                                                                                                                                                                                | [tasks](../plugins/tasks/README.md)                                |
| [day-report/](day-report/README.md)                     | The contract of the commander plugin's day file as a JSON Schema, made from the plugin's types and checked against made-up days.                                                                                                                                                                                                                          | [commander](../plugins/commander/README.md)                        |
| [day-report-storybook/](day-report-storybook/README.md) | A Storybook for the commander plugin's day report: each part of the morning brief and the evening report, drawn from made-up data by the plugin's own render functions.                                                                                                                                                                                   | [commander](../plugins/commander/README.md)                        |
| [repo-catalog/](repo-catalog/README.md)                 | Reads a repository through git and writes or checks its catalog file: components from workspaces and Dockerfiles, APIs from OpenAPI files, resources from infrastructure code. Never changes an entry marked `source: operator`.                                                                                                                          | [catalog](../plugins/catalog/README.md)                            |
| [wbs-gate/](wbs-gate/README.md)                         | Checks a delivery's work breakdown tree against the shape rubric, writes the shape view and the report from the graders' records, plants seeded defects in a copy, and reports drift between the approved tree and its issues.                                                                                                                            | [wbs](../practices/factory/wbs/README.md)                          |
| [biome-config/](biome-config/README.md)                 | Biome rules that fail on code which hides an error, such as an empty catch or a floating promise, and on code in the wrong place, such as a package that makes requests, reads the clock or keeps logic in a barrel. Extend one of its three configs from `biome.json`.                                                                                   | [mechanical-checks](../practices/engineering/mechanical-checks.md) |

Each package pairs with a practice: the package is the runnable half, the
practice is the reasoning. Read the practice first if you are deciding whether
you want the thing at all.

## Related

- [docs/CONTRIBUTING.md](../docs/CONTRIBUTING.md): repo-wide conventions,
  tooling, linting, and how releases work.
- Per-package maintainer notes, for anyone changing one of these:
  [claude-local](claude-local/CONTRIBUTING.md),
  [claude-bedrock](claude-bedrock/CONTRIBUTING.md),
  [claude-foundry](claude-foundry/CONTRIBUTING.md),
  [claude-docker](claude-docker/CONTRIBUTING.md).
- [practices/README.md](../practices/README.md): how these fit together, and
  why "where inference runs" and "what the agent can reach" are separate
  questions.
