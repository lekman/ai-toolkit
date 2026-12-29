# Git

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Git workflow: four skills you invoke, and two hooks that run whether you
remember them or not.

- **`/git:commit`**: [skills/commit/SKILL.md](skills/commit/SKILL.md). Groups
  changed files by what they are for, generates a conventional message per
  group, runs the repository's QA and hooks, and creates several focused commits
  rather than one large one.
- **`/git:pr`**: [skills/pr/SKILL.md](skills/pr/SKILL.md). Opens a pull request
  using the repository's own template, or the plugin's default when it has none.
- **`/git:purge`**: [skills/purge/SKILL.md](skills/purge/SKILL.md).
  Fast-forwards the default branch, deletes local and remote branches whose work
  is already merged, and turns on delete-branch-on-merge so it stops recurring.
- **`/git:ci`**: [skills/ci/SKILL.md](skills/ci/SKILL.md). Drives a pull
  request to green: six conditions checked by one script (threads, the AI
  reviewer's verdict on the head commit, checks, local quality, mergeable),
  review threads answered with the commit and resolved before the push, and
  a merge when all of it holds. Knows Claude Review, Copilot and CodeRabbit.
- **The stack guard**: [hooks/stack-guard.sh](hooks/stack-guard.sh). Stops a
  pull request against the default branch that depends on one of yours still
  open, and points at `gh stack`.
- **The config guard**: [hooks/config-guard.ts](hooks/config-guard.ts). Stops
  an agent from editing an existing lint, format or check configuration, and
  tells it to fix the code instead.
- **The hook-skip guard**: [hooks/hook-skip-guard.ts](hooks/hook-skip-guard.ts).
  Stops a command that skips or turns off a repository's git hooks, or that
  commits or pushes in a worktree with no hooks installed, and installs the
  hooks in a new worktree.

## Why Purge Does Not Trust `git branch --merged`

A squash merge rewrites a branch into one new commit on the default branch, so
the branch's own commits are never ancestors of it. `git branch --merged` then
reports nothing merged, and it is right: those commits genuinely are not there.
The work is. In a squash-merge repository the pull request is the only
authoritative record of that, which is why `/git:purge` asks GitHub rather than
the commit graph.

Two more traps it handles, both of which make a merged branch look like live
work:

- **A dangling upstream ref.** When the remote branch is deleted on merge, the
  local branch keeps pointing at it until `git fetch --prune`. Until then every
  ahead/behind count is computed against a branch that no longer exists.
- **An orphan history.** After a history rewrite or an import, a branch can
  share no common ancestor with the default branch. `git diff main...branch`
  then fails outright, and ahead/behind counts and `git cherry` compare
  unrelated roots — "39 commits ahead" describes nothing at all. Purge checks
  `git merge-base` before reading any count, and falls back to comparing trees.

The rule underneath all three: only a file that exists on the branch and
nowhere on the default branch can actually be lost. Everything else is the
default branch having moved on.

## The Pull Request Template

`/git:pr` takes the first of: `.github/pull_request_template.md` (or the same
name under `docs/` or the repository root), a named template from
`.github/PULL_REQUEST_TEMPLATE/`, then
[templates/pull_request_template.md](templates/pull_request_template.md) here.

The default is deliberately tracker-agnostic. It carries a `Closes [PROJ-xxx]`
line under **Summary**, and says plainly what that does: against a GitHub issue
`Closes #123` closes it on merge, while against an external work item management
system (Jira, Monday.com, or anything else), `Closes [PROJ-123]` is a human
convention that closes nothing on its own. Repositories with no tracker delete
the line and link the plan document instead.

Its sections are In short, Summary, Change Type, Delivered, Decisions, Testing
Evidence, and Validations Passed. The evidence table asks for one row per
evidence base with the command and what it said, because "tests pass" is not
evidence. `Stacked on #N` belongs under Summary when the branch is a stack
layer.

## The Stack Guard

Two open pull requests against the same base are reviewed as though neither
existed. The second one's diff carries the first one's changes, or conflicts
with them, and the reviewer cannot tell which is which. [Stacked pull
requests](https://docs.github.com/en/pull-requests/how-tos/stacked-pull-requests)
make the dependency explicit: the second targets the first's branch, so its diff
is only its own work.

The guard is a `PreToolUse` hook on `Bash`. It fires on `gh pr create`, and
blocks when all of the following hold:

- the pull request would target the repository's default branch: an explicit
  `--base` naming something else is already a stack, and passes;
- you have at least one open pull request of your own against that branch;
- this branch depends on one of them: it changes a file that pull request
  changes, or it holds that pull request's head commit.

A branch that depends on none of them is independent work, and passes
without being asked. When the branch's own changes or a pull request's files
cannot be read, the guard counts it as dependent, because letting dependent
work through is the costlier mistake.

When the command changes folder before `gh pr create` (`cd <folder> &&`,
once or several times), the guard follows each `cd` in order and reads the
repository it ends in, not the session's own. It reads up to 100 of your open
pull requests; with 100 or more, it blocks, since one it did not read could be
the one the branch depends on.

It reads the command without heredoc bodies, and with quoted text masked by
[stack-guard-scan.awk](hooks/stack-guard-scan.awk), so `gh pr create` written
in a commit message, a pull request body or a JSON string does not set it off.
It matches `gh` only where a command starts, after assignments, or after
`env`, `command`, `exec` or `sudo` with their own options, so `echo gh pr create` does not set it off
either.

It never fires on `gh stack submit`, which opens its pull requests through the
extension, so the guard that asks for stacking never blocks stacking.

### What It Says

```text
Blocked: this branch depends on an open pull request against main.

  #19  agent handover contract and /wrap:handover skill  [feat/agent-handover-pattern]: 2 of the same file(s)

A second pull request against main is reviewed as though the first
did not exist — its diff carries the other's changes or conflicts with them.

Stack this work on top instead:

  gh stack init feat/agent-handover-pattern      # once, if #19 is not a stack yet
  gh stack add <this-branch>
  gh stack submit --auto
```

Each line names one pull request this branch depends on and why: the
number of files both change, or "this branch is built on it". Open pull
requests it does not depend on are left out.

The branch is the one `--head` names, read from its local ref or from
origin's, or else the checked-out branch.

What the guard cannot read does not block:

- When the branch's own changes cannot be read (it has no commits beyond the
  default branch, or its ref is not in this clone), the pull request goes
  through, and Claude Code shows a message saying it was not checked.
- An open pull request whose files `gh` cannot read is not counted as a
  dependency. The message, or a "Not counted" line under a block, names it.
  The usual cause is a `gh` token or an organisation's single sign-on that
  does not reach the repository.

### Harmless Files

Sharing a file is not always a dependency. Two branches that each add a line
to a lockfile or a changelog are still independent. A shared file whose name is
on the harmless list at the top of
[stack-guard.sh](hooks/stack-guard.sh) does not count: today that is
`CHANGELOG.md` and the lockfiles of Bun, npm, Yarn and pnpm, in any folder.
When every shared file is on the list, the pull request goes straight to the
default branch.

Any other overlap blocks, and there is no prefix or setting that lets it
through. Stack the branch with `gh stack`, or, when the branch changes a shared
file only in passing, take that edit out of the branch. With no file in common
it is independent and passes.

### Prerequisites

Neither is checked before the guard redirects you, so set both up first:

```bash
gh extension install github/gh-stack
```

and enable stacked pull requests on the repository (**Settings > General > Pull
Requests**). The extension exits `9` without it, and that setting is not exposed
on the repository API, so the hook cannot warn you in advance.

`gh stack` is an official extension, not built into `gh`. Its commands are
`init`, `add`, `view`, `submit`, `push`, and `sync`, not `gh pr create`. The
extension ships [its own
skill](https://github.com/github/gh-stack/blob/main/skills/gh-stack/SKILL.md),
which is worth installing alongside this: it teaches the workflow, this hook
enforces reaching for it.

Stacks are strictly linear: one parent, at most one child.

### It Fails Open

No `gh`, no network, not a GitHub repository, an unreadable payload, `jq`
missing: every one of those exits 0 and lets the command through. A guard that
blocks pull requests when it cannot reach GitHub is worse than no guard.

### What It Does Not Cover

This is a [hard control](../../docs/controls.md) with narrow coverage: it sees the agent's `Bash`
calls and nothing else. Your own terminal, the GitHub web UI, and
a GitHub MCP server all bypass it. Binding yourself as well needs a `gh` wrapper
or a shell alias, which is a separate decision.

Shell is not reliably parseable either. The match covers the ordinary forms; a
command assembled in a variable, or run through an alias, will get past it.

## The Config Guard

**Fix.** Leave the configuration as it is and fix the code that the check
reports. When the check itself is wrong, stop and tell the person what should
change and why. A person lets the agent make the change by adding a line to
`.claude/config-guard-exemptions` at the repository root, with the path and a
reason:

```text
# path or glob, relative to the repository root, then the reason
eslint.config.mjs           adding the jsdoc rule, agreed in review
.trunk/configs/*            moving the yaml rules into one file
```

A line with no reason does not count. Commit the file, so the exemption is
reviewed like code, and remove the line when the change is done. The agent
cannot write the file, even to create it.

**Why.** An agent that is told to make a check pass has two ways to do it:
change the code, or change the check. The second is faster and is the wrong
one. [Mechanical Checks](../../practices/engineering/mechanical-checks.md)
says the agent cannot edit the gate, and this hook enforces that rule in every
repository where the plugin is installed. The idea and the base file list come
from the config-protection hook in [ECC](https://github.com/affaan-m/ECC)
(MIT).

### What the Config Guard Protects

A `PreToolUse` hook on `Edit`, `Write` and `MultiEdit` refuses a change to
any of these files when the file already exists. Creating one that does not
exist yet is allowed, because a new config has nothing to weaken. Names match
without regard to case.

- ESLint, Prettier, Stylelint and oxlint configs, with their ignore files.
- Biome (`biome.json`, `biome.jsonc`) and GritQL rules (`*.grit`, `.grit/`).
- Commitlint, markdownlint, ShellCheck and Ruff configs.
- Trunk: `.trunk/trunk.yaml`, `.trunk/user.yaml` and everything in
  `.trunk/configs/`.
- Git hook managers: Husky (`.husky/`), Lefthook (including
  `lefthook-local.yml`) and `.pre-commit-config.yaml`.
- The CodeRabbit config, `.coderabbit.yaml`.
- `tsconfig*.json` and `jsconfig*.json`, but only an edit that changes a
  strictness option (`strict`, `noImplicit*`, `noUnused*`, `skipLibCheck`,
  `noCheck` and the like), `exclude` or `extends`. An edit to `include` or `paths` passes.

### What the Config Guard Leaves Alone

- **Workflows** in `.github/workflows/`. Editing them is routine work, such as
  pinning an action or adding a job. In this repository, 23 commits in three
  months changed a workflow, against 7 for every lint and check config
  together. A required check in a
  branch ruleset is the gate that counts, and a workflow change shows in the
  pull request diff, where the reviewer sees it.
- **`package.json` and `pyproject.toml`**, which hold lint settings next to
  dependencies. Blocking them would block every dependency change.
- **Build and test configs**, such as `vite.config.ts` or `jest.config.js`.

### What the Config Guard Does Not Cover

This is a [hard control](../../docs/controls.md) with narrow coverage. It sees the agent's file
tools and nothing else, so a config written through `Bash` (`sed -i`, a
heredoc) gets past it, as does any editor a person uses. It needs `bun` on the
path. Without it the hook fails and lets the edit through.

## The Hook-Skip Guard

[hooks/hook-skip-guard.ts](hooks/hook-skip-guard.ts) runs before each `Bash`
or `Monitor` command. A session never commits, pushes, merges or rebases past
a repository's git hooks, and never turns them off. A written rule alone did
not hold: two sessions pushed about 48 times past the hooks in four days.

It refuses a command that would:

- pass `--no-verify`, or an abbreviation git accepts, to any git subcommand,
  because an alias can stand for any of them;
- pass `-n` to `git commit` or `git am`, where it means `--no-verify`, also
  in a group such as `-nm`. `git push -n`, `git merge -n` and `git rebase -n`
  mean something else and pass;
- set a variable that turns a hook manager off, such as `HUSKY=0`,
  `HUSKY_SKIP_HOOKS`, `SKIP=...` (pre-commit), `LEFTHOOK=0` or
  `LEFTHOOK_EXCLUDE`, in front of a command or with `export`;
- set `core.hooksPath` with `git -c`, `git config`, `git config --unset` or
  `GIT_CONFIG_PARAMETERS`. Reading it with `git config --get` passes;
- commit, push, merge or `am` in a worktree that has no hooks installed.

It reads the command as the shell would run it: quotes, escapes, separators,
redirections, comments and here-documents. A commit message, a search, a pull
request body or a here-document that names a flag is text, and passes. It
follows `cd`, `git -C`, `bash -c`, `sh -c`, `eval`, `env`, `sudo`, command
substitutions, a shell fed by a here-document, a here-string or an `echo` or
`printf` through a pipe, and a variable set to `--no-verify`.

The refusal says what to do instead: run the command without it, find why
the hook fails and fix that, or stop and tell the operator what fails.

### A Worktree With No Hooks

Husky keeps its hooks in `.husky/_`, which git ignores, and sets
`core.hooksPath` to it in the repository's shared config. A new worktree has
that setting but not the folder, so every commit and push there runs no hooks
and says nothing. Before a commit, push, merge or `am`, the guard reads
`core.hooksPath` in the worktree the command runs in. It refuses, and gives
the command that installs the hooks, in three cases:

- the setting names a folder with no executable hook in it;
- the worktree keeps Husky hooks in `.husky` and none are installed;
- the repository has a `lefthook.yml` or `.pre-commit-config.yaml`, and no
  hook in git's hooks folder was written by that manager.

An install command is, for example, `cd <worktree> && bun install`, whose
prepare script installs Husky. A `cd` inside `( … )` ends with the group, and
a command substitution is read in the folder where it runs.

[hooks/worktree-hooks.ts](hooks/worktree-hooks.ts) installs them before it
comes to that, from the worktree's top folder, with the repository's hook
manager: Husky from the worktree's own `node_modules`, Lefthook or
pre-commit. It fetches nothing from a registry, so a worktree without its
dependencies gets the install command instead. It runs:

- after a `git worktree add`, in the new worktree;
- after the `EnterWorktree` tool, in the worktree the session moved to;
- when a session starts, in its folder, which covers `claude --worktree`.

It says in the session what it installed, or that it could not, in which case
the guard keeps refusing until the hooks are in.

### What the Hook-Skip Guard Does Not Cover

It sees the commands a session runs through `Bash` and `Monitor`. A script
file that runs `git push --no-verify` inside it, text piped into a shell from
anything but `echo` or `printf`, a flag built at run time such as
`$(printf -- ...)`, a person's own terminal, and a git alias defined to skip
hooks get past it. It needs `bun` on the path.
Without it the hook fails and lets the command through. Running sessions load
it at their next restart.
