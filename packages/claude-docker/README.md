# @lekman/claude-docker

Run one Claude Code task in a container that holds nothing but that task.

## Use

```bash
npx @lekman/claude-docker PROJ-123
```

Or install once:

```bash
npm install -g @lekman/claude-docker
claude-docker PROJ-123
```

The published package bundles its dependencies, so `npx` installs nothing. Node
20 or later, plus a container engine, are the only requirements.

With no task at all, it checks the setup and starts on the current repository,
named after it:

```bash
cd ~/Repo/acme/api
claude-docker            # task "api", reusing the same checkout each time
```

The first run walks you through the one manual step, the dedicated account and
its key. After that a bare `claude-docker` is the quickest way into a container
for whatever repo you are standing in.

Two optional links are worth making once, because both fail _silently_ when they
are missing: the agent simply behaves as though it never had your instructions
or your notes:

```bash
ln -s ~/Repo/lekman/ai-toolkit/standards         ~/.claude/docker/standards
ln -s "$(jq -r .vault ~/.claude/obsidian.json)"  ~/.claude/docker/vault
```

The first keeps your standing instructions
([details](#keeping-your-standing-instructions)); the second mounts your Obsidian
vault so the container can read a handover written for it
([details](#the-obsidian-vault-and-handovers)). `claude-docker --status` reports
both.

## Why This Exists

Bypassing permissions is what makes an agent useful for a long unattended task.
It is also what makes it dangerous on a laptop: the same agent can reach every
repo, key, and credential your user can. The usual answer is to approve each
tool call, which removes the reason you wanted it unattended.

This replaces the prompt with a boundary. The container clones **one repo, on
one branch, with a key belonging to a separate account**, and mounts nothing
else of yours.

Inside it, sessions run in **auto mode, never bypass**. That is deliberate:
bypass mode skips prompts for writes to `.claude`, `.git`, `.vscode` and others,
so it is incompatible with protecting them. Bypass is disabled in the container's
managed settings and cannot be re-enabled from inside. Auto mode still approves
the ordinary run without asking, so an unattended task is not slowed down; what
it does not do is hand the agent the keys to its own guard rails.

What the container can reach:

| Reach                      | Access                                          |
| -------------------------- | ----------------------------------------------- |
| One checkout of one branch | Cloned by the container itself, from the remote |
| One SSH key, read-only     | A dedicated account's key, not yours            |
| Its own`~/.claude`         | An engine volume, never your host config        |

What it cannot reach: your working copy, your other repos, your SSH agent, your
`~/.claude`, your shell history, your cloud credentials.

## What a Run Does

```bash
cd ~/Repo/acme/api
claude-docker PROJ-123
```

1. **Checks the key.** That one exists, and that GitHub recognises it. The
   second half is the one people miss: an unattached key fails several seconds
   into the clone, as an SSH error that never mentions the key. The answer is
   cached against the key's modification time, so this costs a round trip once
   rather than on every launch.
2. **Finds a container engine.** Apple container when it is installed on a Mac
   that supports it, Docker otherwise ([details](#apple-container-a-vm-per-task)).
   If the engine is installed but not running, it starts it and waits: a stopped
   engine is the most common reason a container command fails, and it fails with
   a socket error that says nothing about the app being closed.
3. **Builds the image** on first run. The tag is a hash of the image definition,
   so editing it invalidates the build automatically.
4. **Clones inside the container.** `git@github.com:acme/api.git` is read from
   your `origin`, but the clone runs in the container over SSH with the
   dedicated key. Your own checkout is never mounted or copied, so no local
   branches, stashes, or untracked files come along.
5. **Creates the branch.** `PROJ-123` from the remote's default branch. If the
   branch already exists on the remote it is checked out instead.
6. **Installs the skills.** The `ai-toolkit` marketplace is cloned into the
   image at build time, so registering it and enabling the plugins needs no
   network and cannot stall a start. They land in the config volume, so this is
   a first-run cost rather than a per-session one.
7. **Starts Claude Code** in auto mode, with Remote Control on and the managed
   settings mounted read-only.

Re-running the same task reuses the existing checkout rather than cloning again.

## Set Up the Dedicated Account

This is the part that makes the isolation real, and the first run walks you
through it. You can also run it on its own:

```bash
claude-docker --setup-key
```

It lists the keys already on this machine, asks GitHub who each one belongs to,
and lets you pick one or create a new one. If you create one, it offers to run
`gh auth login` for the dedicated account and attaches the key over the API, so
there is no public key to copy and no browser tab to get wrong.

Two things it checks that you cannot easily check yourself:

- **Which account a key belongs to.** `ssh -T git@github.com` answers
  `Hi <login>!`, so the tool reads the account off GitHub rather than asking you
  to remember. A key GitHub does not recognise is caught here instead of failing
  several seconds into a clone as an SSH error that never mentions the key.
- **Whether that account is one of yours.** It compares against the accounts
  `gh` is signed in to on this machine and refuses by default if they match.

**Do not use your own key.** An agent can push anywhere the key it holds can
reach. A dedicated account is what bounds that to repos you chose. For the same
reason your SSH agent is never forwarded, since a forwarded agent cannot be
scoped to one repo.

Keys held in an agent, such as 1Password's, are not offered. Only the public
half is on disk, and the container needs the private half as a file.

By hand, if you would rather:

```bash
mkdir -p ~/.claude/docker
ssh-keygen -t ed25519 -N "" -C claude-docker -f ~/.claude/docker/id_ed25519
cat ~/.claude/docker/id_ed25519.pub    # add to the dedicated account
```

The key is mounted read-only, so the container can authenticate with it but not
alter or replace it. If the key on your host is group or world readable, it is
chmod'ed to `0600` before the run: SSH refuses a loose key anyway, and it fails
several seconds into the clone with an error that never mentions permissions.
That is the one file outside `~/.claude/docker` this tool will change, and only
when you point `--ssh-key` at it.

## Log in Once

Claude Code's config lives in a Docker volume (`claude-docker-config`), separate
from your host `~/.claude`. The first run asks you to log in:

```text
Not logged in · Please run /login
```

Do that once. The volume keeps it across tasks and across image rebuilds. Your
own Claude config, history, hooks, and memory are never mounted, so the agent
cannot rewrite them.

## Configure the Container

```bash
claude-docker --config
```

Opens two files in VS Code (or `$EDITOR`), created with sensible defaults on
first use:

| File                             | What it is                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `~/.claude/docker/settings.json` | Claude Code settings for every container, including the sandbox network lists |
| `~/.claude/docker/CLAUDE.md`     | Global memory for every containerised task                                    |

Both live on your host and are mounted into the container read-only, so they are
ordinary files you can edit, diff, and commit, and the agent has no path to
either. Everything else Claude Code writes, such as the login and session
history, stays in the volume.

**`settings.json` goes in as Claude Code's managed policy**, at
`/etc/claude-code/managed-settings.json`, not as user settings. That matters
because the checkout at `/work` is writable by design (that is the work), so a
project-level `.claude/settings.local.json` is always within the agent's reach.
User settings lose to it. Managed settings sit at the top of the precedence order
and cannot be overridden by anything, and two managed-only keys close the rest:

| Key                               | Effect                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| `allowManagedPermissionRulesOnly` | User and project settings cannot define `allow`, `ask`, or `deny` rules at all     |
| `allowManagedHooksOnly`           | A cloned repo cannot register hooks, so it cannot run a command on every tool call |

The second one closes a path that is easy to miss: without it, any repo you clone
can ship a `.claude/settings.json` that registers a `PreToolUse` hook, and that
hook runs shell on every tool call in a container you are not watching.

### Keeping Your Standing Instructions

Your own `~/.claude/CLAUDE.md` probably imports standards from a repo by
absolute path:

```markdown
@~/Repo/lekman/ai-toolkit/standards/CLAUDE.md
```

That path does not exist in the container, so the import resolves to nothing and
the agent loses every standing instruction you have. It fails silently: you
notice it as the agent behaving unlike itself, not as a missing file.

Point `claude-docker` at the directory and the imports resolve:

```bash
ln -s ~/Repo/lekman/ai-toolkit/standards ~/.claude/docker/standards
```

It is mounted read-only at `~/.claude/standards` in the container, and the
seeded `CLAUDE.md` already imports `@standards/CLAUDE.md`. A symlink means the
container reads whatever the repo currently says rather than a copy that drifts.

Use `--standards <dir>` or `CLAUDE_DOCKER_STANDARDS` to point somewhere else.
`--status` shows whether anything is mounted, and a launch with nothing mounted
says so rather than leaving you to work it out.

### Skills from the Marketplace

The [`ai-toolkit` marketplace](../../.claude-plugin/marketplace.json) is cloned
into the image at build time, at `/opt/ai-toolkit`, root-owned and read-only.
The entrypoint registers it from that local directory and enables the plugins
for this run. No network, nothing of yours embedded, and the agent cannot
rewrite the skills it is running under.

Enabled by default: `git` and `wrap`, plus `obsidian` and `planner` when a vault
is mounted: those two read the vault and are pointless without one. Override
with `CLAUDE_DOCKER_PLUGINS=git,wrap,planner`, or set it empty to install none.

The marketplace is a snapshot taken when the image was built. It moves forward
with `claude-docker --rebuild`, not on its own: the image tag hashes the image
_definition_, and a marketplace commit is not part of that, so a new skill on
`main` does not trigger a rebuild by itself.

`--rebuild` genuinely refetches it. The commit to bake is resolved on the host
with `git ls-remote` and passed in as a build argument, so it appears in the
clone layer's own command text and docker's cache breaks exactly when the
marketplace moves. Without that, the layer would be reused forever and a rebuild
would report success having changed nothing. The baked commit is recorded at
`/opt/ai-toolkit/.baked-ref`:

```console
$ docker run --rm --entrypoint bash <image> -c 'cat /opt/ai-toolkit/.baked-ref'
500ab51ae098e1eda5c5d910e5a42649808d8cbd
```

If the remote cannot be reached the build falls back to `main`, says so, and the
cache may hold: the one case where a rebuild can still be a no-op.

**Plugin hooks do not run here.** `allowManagedHooksOnly` is on in the managed
settings, and Claude Code skips a plugin's hooks unless the plugin itself is
_managed_, observed in the 2.1.226 binary as the log line "Skipping plugin
hooks - allowManagedHooksOnly is enabled and no managed plugins". These are
installed at user scope, so their hooks are skipped. That setting is what stops
a cloned repo registering a hook that runs on every tool call, and this is the
price. Skills, commands, and agents are unaffected. In practice the one thing
lost is `wrap`'s `SessionStart` pickup of `.tmp/session-handover.md`, which is
machine-local state a fresh container would not have anyway, and the reason
handovers go in the vault instead.

### The Obsidian Vault, and Handovers

A containerised agent was not in the conversation that set its task up. That is
the point, and it is also the problem: it starts with no idea what has already
been tried, which environment is frozen, or which green check proves nothing.

The answer is a written handover: see
[the handover contract](../../plugins/wrap/HANDOVER.md). Those notes live in the
vault, so mount it. Take the path from the config the obsidian skills already
read, rather than typing it again. An iCloud vault path has spaces and a
`~`-mangled folder name, and a copy of it drifts:

```bash
ln -s "$(jq -r .vault ~/.claude/obsidian.json)" ~/.claude/docker/vault
```

Without that config, link the vault directory directly:

```bash
ln -s "/path/to/your/Obsidian/Vault" ~/.claude/docker/vault
```

Check it took, and that the vault plugins came with it:

```console
$ claude-docker --status
  vault    /path/to/your/Obsidian/Vault read-only
  plugins  git, wrap, obsidian, planner
```

It appears at `~/vault` in the container, **read-only** unless you pass
`--vault-write`. Use `--vault <dir>` or `CLAUDE_DOCKER_VAULT` for a different
path. A launch with no vault says so, and falls back to `git, wrap`.

Read-only is the default deliberately. The vault holds every client's material
and the container holds one task; a writable mount hands a task agent the run of
the notes. Pass `--vault-write` when you want the container to write its **own**
handover back at the end. The launch prints a warning when you do.

#### The Generated `obsidian.json`

The obsidian and planner skills read `~/.claude/obsidian.json` for the vault path
and the repo-to-client mapping. The host copy is useless inside the container:
its vault path does not exist there, and its client map is keyed on host repo
paths.

So a fresh one is generated per run, on the host, under
`~/.claude/docker/generated/`, and mounted read-only. It is **reduced to the one
client this task belongs to**, resolved from the directory you launched from:

```json
{
  "vault": "/home/claude/vault",
  "dashboard": "Dashboard.md",
  "clients": { "/work": "<the one client>" },
  "default_client": "<the one client>",
  "planner": { "<the one client>": { "plans": "…", "tracker": "…" } }
}
```

Every other client's name, repo path, and tracker config stays on the host. The
file is written outside the session directory on purpose: the session directory
_is_ the checkout, so a config written there could be committed.

### The Guard Hook

Because repo hooks no longer load, hooks you want must live in this file. The
seeded default registers one, `/usr/local/bin/claude-docker-guard`, baked into
the image. It is a `PreToolUse` hook on Bash and blocks two things:

- **Shell writes into any `.claude` directory.** A deny rule covers the Write and
  Edit tools; it does nothing about `echo x > .claude/settings.local.json`,
  because that is a Bash call. A hook exiting 2 stops the call before permission
  rules are even evaluated.
- **Pushing to the base branch.** The task branch is the unit of work. The base
  branch is updated by review, not by the agent.

It is shift-left, not the guarantee, and the README section on what this does
not protect against says why. `jq` is baked into the image on purpose: a guard
that shells out to a runtime fails open when the runtime is missing, so the
runtime is guaranteed at the boundary rather than assumed.

### Narrowing Egress with the Sandbox

The container has open egress by default, because the container is the boundary.
For a second, inner boundary, Claude Code's sandbox is a simpler lever than
firewall rules: it enforces a domain allowlist at the OS level, so it holds
regardless of what the model decided to run.

The seeded `settings.json` has it pre-filled and switched off. Turn it on with
one line, `"enabled": true`:

```json
{
  "sandbox": {
    "enabled": false,
    "enableWeakerNestedSandbox": true,
    "autoAllowBashIfSandboxed": true,
    "excludedCommands": [],
    "network": {
      "strictAllowlist": true,
      "allowedDomains": [
        "api.anthropic.com",
        "registry.npmjs.org",
        "github.com",
        "*.githubusercontent.com"
      ],
      "deniedDomains": [],
      "allowUnixSockets": [],
      "allowLocalBinding": true
    }
  }
}
```

**The shape matters more than it looks.** `sandbox` and `sandbox.network` are
both strict objects, so a single unknown key inside either makes Claude Code
discard the whole block and carry on with a one-line warning. Three easy
mistakes, all of which look like they work:

- `strictAllowlist` belongs on `network`, not on `sandbox`. On `sandbox` it is
  rejected, and the setting that makes the sandbox deny is the one you lose.
- `autoAllowBashIfSandboxed` belongs inside `sandbox`, not at the top level.
  The top level accepts unknown keys, so it is silently ignored there.
- `allowUnixSockets` takes an array of socket paths. `false` is a type error;
  use `[]`. The boolean is `allowAllUnixSockets`.

Do not add `//` comment keys inside `sandbox` or `network` either, for the same
reason. Comments at the top level are fine.

`claude-docker` reads that file and, when the sandbox is on, runs a Docker
container with `--security-opt seccomp=unconfined`. That is not optional: the sandbox uses
bubblewrap, bubblewrap creates a user namespace, and Docker's default seccomp
profile blocks the syscalls it needs, so without it the sandbox cannot start,
and Claude Code's fallback is to warn once and run **unsandboxed**, which is the
worst outcome. Note the trade: this relaxes the outer boundary to enable the
inner one. It is only worth it because the inner one then exists. Apple
container applies no seccomp filter, so nothing is relaxed there; instead, a
check before the session confirms that bubblewrap can start in the VM's kernel.

Five things are worth knowing before you rely on it:

- **It covers Bash commands and their child processes only.** `WebFetch` and MCP
  servers follow [permission rules](https://code.claude.com/docs/en/permissions)
  instead, so an allowlist here does not constrain them.
- **`network.strictAllowlist` is what makes it deny.** Without it the sandbox
  _prompts_ for an unlisted host: no use in an unattended run, which is the
  whole point here. It requires Claude Code 2.1.219 or later.
- **`enableWeakerNestedSandbox` is required inside a container.** Bubblewrap
  cannot mount a fresh `/proc` unprivileged, so a sandbox nested in a container
  will not start without it. It weakens the inner boundary, which is acceptable
  only because the container is the outer one.
- **`docker` is incompatible with the sandbox.** Add it to `excludedCommands` if
  a task needs it.
- **It is the inner of two boundaries, not a replacement for either.** If you
  only want one, keep the container and leave this off.

The image ships `bubblewrap`, `socat`, and `@anthropic-ai/sandbox-runtime`, so
the dependencies are already in place. `deniedDomains` always beats
`allowedDomains`, and a broad entry such as `github.com` is a plausible
exfiltration path: the proxy does not inspect TLS by default.

## Commands

```bash
claude-docker                     # check the setup, then start on this repo
claude-docker <task>              # clone and start work
claude-docker --setup-key         # pick or create the clone key, attach it to an account
claude-docker --config            # edit settings.json and CLAUDE.md
claude-docker --status            # engine, image, key account, sessions; changes nothing
claude-docker --clean             # remove built images
```

| Flag                        | Effect                                                                       |
| --------------------------- | ---------------------------------------------------------------------------- |
| `--repo <url>`              | Repository to clone. Default: `origin` of the current repo, rewritten to SSH |
| `--base <branch>`           | Branch to start from. Default: the remote's `HEAD`                           |
| `--ssh-key <path>`          | Key to clone with. Default: `~/.claude/docker/id_ed25519`                    |
| `--standards <dir>`         | Shared instruction files, mounted read-only. Also `CLAUDE_DOCKER_STANDARDS`  |
| `--vault <dir>`             | Obsidian vault, mounted read-only at `~/vault`. Also `CLAUDE_DOCKER_VAULT`   |
| `--vault-write`             | Mount the vault writable, so the container can write its own handover back   |
| `--git-name`, `--git-email` | Commit author. Also `CLAUDE_DOCKER_GIT_NAME` / `_EMAIL`                      |
| `--shell`                   | Open a shell in the container instead of Claude Code                         |
| `--rm`                      | Delete the session checkout afterwards                                       |
| `--engine <name>`           | `apple`, `docker`, or `auto` (default). Also `CLAUDE_DOCKER_ENGINE`          |
| `--no-start`                | Fail rather than starting the container engine                               |
| `--rebuild`                 | Rebuild the image first                                                      |

Anything after `--` goes to `claude` untouched:

```bash
claude-docker PROJ-123 -- --model opus
```

## Remote Control

Always on, and named `@docker <branch>`:

```text
@docker feat/JIRA-12345
```

A containerised task is an unattended task by definition, and one you cannot
watch from anywhere is one you end up babysitting from the terminal that started
it. The `@docker` prefix separates containerised sessions from ones running on
the machine itself at a glance, and the branch suffix means the session, the
branch, and the pull request all read as the same string.

Task names keep their case for the same reason, so `feat/JIRA-12345` stays
uppercase rather than becoming `feat/jira-12345`.

## Apple Container: a VM per Task

[Apple container](https://github.com/apple/container) runs each container in
its own lightweight VM, with its own Linux kernel. `claude-docker` drives it as a
third engine, next to OrbStack and Docker Desktop. The image, the mounts, the
managed settings, and the rest of the flow are the same.

### What It Adds

With OrbStack or Docker Desktop, every container shares one Linux kernel in one
VM. A kernel exploit inside a container lands in that VM, next to every other
container and every folder shared into it. Apple's
[technical overview](https://github.com/apple/container/blob/main/docs/technical-overview.md)
makes the point for its own design: a shared VM must have all the data any
container might use mounted into it, while a VM per container has only that
container's mounts.

With Apple container, the same exploit lands in a VM that holds this task's
checkout, its key, its config volume, and nothing else. To go further it has to
get past Apple's Virtualization framework, a smaller surface than a Linux
kernel's system calls.

### Choosing It

```bash
claude-docker PROJ-123 --engine apple     # this run
export CLAUDE_DOCKER_ENGINE=apple         # every run
```

`--engine` wins over `CLAUDE_DOCKER_ENGINE`. Left at `auto`, the order is:

1. **Apple container**, when the `container` command is installed and the Mac
   supports it. Installing it is a deliberate act, and the stronger boundary is
   the point of this tool, so having it is read as wanting it.
2. **Docker** otherwise: OrbStack, then Docker Desktop, then a Linux Docker
   Engine, as before.

The choice depends on what is installed, not on what happens to be running, so
the same machine always gets the same engine. If Apple container is installed
but stopped, `claude-docker` runs `container system start` and waits, as it does
for OrbStack. `--no-start` fails instead. On the first start, `container`
asks whether to download its default Linux kernel; that question is shown in the
terminal.

Apple container needs a Mac with Apple silicon and macOS 26 or later. Its README
says it does not support older releases. `--engine apple` refuses on anything
else, and `auto` falls back to Docker.

### What Is Checked Before Each Session

Before the session starts, a short preflight run uses the session's own mounts
and runs as the container user. It checks that the checkout is writable, the
key and the managed settings are readable, and the config volume is intact. When
the sandbox is on, it also checks that bubblewrap can start. If a check fails,
the run stops with the gap named and the workaround. It does not fall back
quietly. The preflight costs one extra VM start per run.

### Limits and Gaps

`container` is not Docker-CLI compatible. These are the differences that
matter here, and how each is handled.

| Gap                                                                                                                                                 | Handling                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No seccomp filter inside the VM ([#1915](https://github.com/apple/container/issues/1915)), and no `--security-opt`                                  | The VM is the boundary instead of a syscall filter. The workload can reach every system call of its own guest kernel, which holds only this task. Nothing to relax for the sandbox.                  |
| Host folders are shared over virtiofs with no uid mapping ([#165](https://github.com/apple/container/issues/165)), so they can appear owned by root | **Unverified.** If the container user cannot write the checkout or read the 0600 key, the preflight stops with that message. Workaround: `--engine docker`. Loosening the key's mode is not offered. |
| A named volume can be read-write in only one running VM ([0.4.1 notes](https://github.com/apple/container/releases/tag/0.4.1))                      | Every session mounts the config volume, so one Apple session runs at a time. A second one stops with the running session named. Workaround: `--engine docker`, where sessions share the volume.      |
| A new named volume is owned by root ([#729](https://github.com/apple/container/issues/729))                                                         | On creation, one short run as root hands the config volume to the container user and leaves a marker.                                                                                                |
| A file mounted inside another mount can hide that mount ([#2148](https://github.com/apple/container/issues/2148))                                   | The preflight checks the config volume's marker is still visible under the mounted `CLAUDE.md`.                                                                                                      |
| A single-file mount is a link or copy in a private folder ([#1251](https://github.com/apple/container/issues/1251))                                 | Every file mount here is read-only, so nothing written inside is lost. An edit on the host during a session may not show until the next run.                                                         |
| No build context on stdin                                                                                                                           | The three build files go into a private temporary folder, removed when the build ends.                                                                                                               |
| The 1.7.1 builder starts with Rosetta even for arm64 ([#2550](https://github.com/apple/container/issues/2550))                                      | A failed build says to run `softwareupdate --install-rosetta --agree-to-license`.                                                                                                                    |
| 1 GiB of memory per container by default                                                                                                            | Runs get `--memory 4g`. The VM takes only what the guest uses, but memory the guest frees is not returned to macOS until the container stops.                                                        |
| `container system status` can report a running server as unregistered ([#2614](https://github.com/apple/container/issues/2614))                     | A server listed by `container system version` also counts as running.                                                                                                                                |

The rest of [What This Does Not Protect Against](#what-this-does-not-protect-against)
applies unchanged. The network is still open, the dedicated account is still a
real account, and a mounted vault is still inside the boundary.

### Checking It on Your Mac

This engine has been unit-tested with fakes, not run against a real
`container`. After installing, check it once:

```bash
# 1. Install the signed package (asks for your admin password).
gh release download 1.7.1 -R apple/container \
  -p container-1.7.1-installer-signed.pkg -D /tmp/container-pkg
sudo installer -pkg /tmp/container-pkg/container-1.7.1-installer-signed.pkg -target /

# 2. Start the service; accept the default kernel when asked.
container system start
container system status

# 3. Run a task on Apple container.
cd ~/Repo/acme/api
claude-docker --engine apple --status
claude-docker smoke-test --engine apple --shell --rm
#   inside: id; ls -ld /work ~/.ssh/id_key ~/.claude; git -C /work status; exit
claude-docker smoke-test --engine apple --rm
```

If the preflight stops on `work` or `key`, the uid gap above is real on your
version, and the task runs with `--engine docker` until it is closed.

## What This Does Not Protect Against

Be clear about the boundary, because a container is not a sandbox in the
strongest sense.

- **The network is open.** The container reaches the internet normally, which
  Claude Code needs. A prompt-injected agent can send anything inside the
  container out, and neither auto mode nor the managed rules change that. The
  container boundary protects the rest of your machine, not the contents of the
  task. Narrow it with the sandbox above, and note that the sandbox covers Bash
  only: `WebFetch` and MCP need a proxy.
- **The dedicated account is a real account.** Anything it can reach, the agent
  can reach. Scope it to the repos you actually want touched.
- **With Docker, a container is not a VM.** OrbStack and Docker Desktop run
  every container on one shared Linux kernel. That is a strong boundary for
  accident and a good one for misuse, but kernel-level escapes exist, and an
  escape reaches the other containers and every folder shared into that VM.
  Apple container closes this gap: each task gets its own VM and kernel
  ([details](#apple-container-a-vm-per-task)). What remains there is the
  hypervisor boundary, which is narrower but not absent.
- **The guard hook is not the guarantee.** Tool-scoped deny rules stop the Write
  and Edit tools, not `echo x > .claude/settings.local.json`, which is a Bash
  call. The `PreToolUse` guard covers the ordinary shell forms, but shell is not
  reliably parseable and `python -c`, base64, or a script written elsewhere and
  then run will get past it. What holds is the managed settings file itself:
  `allowManagedPermissionRulesOnly` means a rule written in the checkout is never
  read at all, so getting past the hook gains nothing.
- **A mounted vault is inside the boundary.** The container is otherwise limited
  to one repository; mounting a vault adds every note in it. Read-only stops the
  agent changing them, not reading them, and the network is open, so a
  prompt-injected agent could send a note out. Mount a vault when the handover is
  worth it, and keep `--vault-write` for the runs that genuinely need to write
  back.
- **Managed settings are only unreachable while the mount holds.** The file is
  root-owned inside a container running as `claude`, and mounted read-only. That
  is a filesystem boundary, not a Claude Code one, which is why it is the control
  worth relying on. It still assumes the container itself holds.

## Requirements

- Node 20 or later.
- A container engine: [Apple container](https://github.com/apple/container)
  1.7 or later (a VM per task; Apple silicon and macOS 26 or later),
  [OrbStack](https://orbstack.dev) (lighter and faster on a Mac), or
  [Docker Desktop](https://docker.com/products/docker-desktop). Each is started
  automatically if installed but not running.
- `git` on your PATH, to read the repository's `origin`.
- A dedicated GitHub account and key, as above.

## Undo

```bash
npm uninstall -g @lekman/claude-docker
claude-docker --clean                      # built images
docker volume rm claude-docker-config      # the container's Claude login (Docker)
container volume delete claude-docker-config  # the same, on Apple container
rm -rf ~/.claude/docker                    # sessions, the key, generated configs
```

That last one includes `~/.claude/docker/generated/`, which holds the per-run
`obsidian.json` files. They name one client each and are worth removing with the
rest rather than leaving behind.

Your own `claude`, your `~/.claude`, and your repos are never modified.

## Contributing

Building, testing, and releasing: [CONTRIBUTING.md](CONTRIBUTING.md).
