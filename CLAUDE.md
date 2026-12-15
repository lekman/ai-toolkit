# ai-toolkit

My practices for working with Claude. The README covers the _why_ (concerns);
this file is the _shape_, for navigation.

Top level is flat and grouped by how each thing is consumed:

- `standards/`: base Claude instruction files; drop into `~/.claude`.
- `security/`: security settings by level (machine, isolated, and later CI…).
- `privacy/`: keep PII / PHI / financial data from reaching the agent or model.
- `practices/`: best practices, patterns, and workflows (guidance, prose).
  Includes `obsidian/`: run an Obsidian vault as an agent-operated
  workspace; `meetings/`: notes from meetings recorded and transcribed on
  your own machine; `context/`: keep each session's context window small;
  `engineering/`: specifications, mechanical checks, prototypes, short
  sessions, agent code review and skill feedback for production work with agents; `factory/`:
  run that method as one pipeline from exploration to measured value, and
  list the automation behind each stage (runnable factory code goes in
  `packages/`); `observability/`: see what the agent does and get notified
  (notifications now, progress and access visibility to come); `graphs/`:
  build a structural graph of a repository, and where to run the analysis
  given that it reads every file and fans out across the repo; and `herdr/`:
  run Claude Code sessions in Herdr terminals across several machines.
- `docs/`: cross-cutting concepts that span practices (e.g. hard vs soft controls).
- `plugins/`: Claude Code plugins.
- `skills/`: Claude Code skills.
- `rules/`: reusable rule files.
- `packages/`: runnable TypeScript: CLIs, MCP servers, and the Agent SDK on
  AWS Bedrock base project.

## Work in Worktrees, Never in the Main Checkout

Machines load this repository's `standards/` and `rules/` straight from their
main checkout (for example `~/Repo/ai-toolkit`), so that checkout always stays on
`main`. Do every change in a worktree on its own branch, for example
`git worktree add ../.wt-ai-toolkit-<topic> -b <branch>`, and remove it once the
pull request merges. Never check out another branch in the main checkout; a session
that does changes the instructions every other session on that machine reads.

The repo also has its own `.claude/` with repo-level hooks, rules, and a
`settings.json` that protect this repo. Each top-level folder carries its own README.
`standards/`, `security/`, `privacy/`, `docs/`, `practices/`, `rules/`,
`plugins/`, and `packages/` exist today (`plugins/` also makes this repo a Claude
Code plugin marketplace); the rest are added as content lands. Packages are
written in TypeScript, built with Bun, and published for Node: dependencies are
bundled so a published CLI runs under plain `npx`. Anthropic (Claude) only, no other ecosystems.
