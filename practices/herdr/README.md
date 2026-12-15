# Herdr

[ai-toolkit](../../README.md) / [Practices](../README.md)

[Herdr](https://herdr.dev/) lets one person run many AI coding agents at
once, on several computers, and check on them from anywhere. This page
explains it in plain words first, then shows how I set it up.

Checked against herdr-core 0.1.22 and Claude Code 2.1.329 on 29 November
2026; the commands were checked again against `hc` 0.1.23 on 7 December 2026.
Herdr was first released on 29 October 2026, so expect changes.

## Herdr in Plain Words

An agent here is Claude Code working on one task, such as fixing a bug. It
works in a terminal, a window where you type text commands. Two things go
wrong when you run many of them:

- **Close the window and the agent stops.** Shut the laptop lid and an hour
  of work stops with it.
- **You lose track.** With ten agents on three computers, you cannot see
  which one is waiting for an answer.

Herdr fixes both. A small program on each computer, herdr-core, keeps every
agent's window open in the background, even when nobody is looking at it.
The Herdr app on the laptop and the Herdr app on the phone show every agent
from every computer in one list. You open any agent from that list, read
what it did and type an answer.

![Herdr overview](herdr-overview.svg)

- **Where you watch.** The Herdr app on the laptop and Herdr mobile on the
  phone show the same agents. When Claude Code starts with Remote Control
  on, the Claude app shows the same conversation too.
- **Where the agents run.** On any computer that runs herdr-core: an
  always-on server for most agents, the laptop for the agents you work
  beside, or another machine such as a spare computer. Quitting or updating
  the Herdr app leaves the agents running. Restarting a computer, or
  stopping its herdr-core, stops that computer's agents.
- **How the machines connect.** Over [Tailscale](https://tailscale.com/), a
  private network that joins your computers wherever they are, with nothing
  open to the internet. One computer starts work on another over SSH, with a
  key that computer trusts. Agents send each other messages by typing into
  each other's terminals.
- **Which model each uses.** Each computer signs in to Claude on its own. It
  can use a Claude subscription on claude.ai, a second account to spread the
  usage, or Claude models in your own AWS account through Bedrock.

herdr-core also has a command line, `hc`, so other tools, such as your own
dashboard, can list and steer the same agents.

### My Setup

Four computers on one Tailscale network, joined with SSH keys. Two of them
use one claude.ai account, the laptop uses a second, and the fourth uses
private models in AWS Bedrock. Together they run 30 to 40 agents. Each
client has an orchestrator agent that plans its work, and one agent,
Commander, holds the overall plan that I discuss with it. Every session
starts with Remote Control on, so the Claude app shows it as well.

## Words

![Herdr layers](herdr-layers.svg)

- **Machine**: a computer that herdr-core reaches over SSH. Restarting it
  stops its agents. The one the app runs on is "This computer".
- **herdr-core**: one background program on each machine that owns its
  terminals. Quitting the app does not stop it.
- **Space**: one folder on one machine, usually a repository. Use one space
  for each repository.
- **Tab**: one task in a space, usually one agent, such as Claude Code.
- **Terminal address**: `t7` on the same machine, or `server/t7` on another.
  A name given with `--name` works too.

## Set Up a Machine

1. In the app, add the machine. Herdr copies `hc` to it over SSH and starts
   herdr-core there. Nothing else needs installing.
2. If the sidebar says **needs a login**, click **Copy**, paste the command
   into a terminal tab, and answer the password or Touch ID prompt:

   ```sh
   hc machine login server
   ```

   The background SSH connection probably cannot answer a passphrase or a
   1Password prompt, so you log in once by hand. I have not verified this.

3. To give a machine a clearer name, run `hc machine rename 10.0.0.5 build`.
   Addresses that use the old name stop working.
4. After a Herdr update, `hc machine update <name>` copies the new `hc` to
   that machine. Its terminals keep running.

## Start an Agent

1. Under the machine, click **New space there** and pick the repository.
2. Click `+` in the tab bar and choose Claude Code.
3. Name the tab after the task.

The same from a terminal:

```sh
hc run --on server --bg --name fix --cwd /Users/you/Repo/acme-platform zsh -li
hc send server/fix 'claude "Fix the failing test in x.ts"'
```

Give `--cwd` as a full path that exists on the other machine; a `~` would be
expanded on this one. Start an interactive login shell (`zsh -li`) and type
the command into it, for two reasons. When Claude Code exits, the shell is
still there, so the session can be restarted in the same terminal. And the
login shell sets the path. On macOS, launchd starts herdr-core with only
`/usr/bin:/bin:/usr/sbin:/sbin` on the path, so a program that `hc run` starts
directly does not find `claude` or `bun`. A line in `~/.zshenv` does not help,
because launchd reads no shell files. An agent started from `+` runs in your
interactive shell, so it has your normal path and its hooks work.

The clean environment has one benefit. A session started through herdr-core
cannot inherit `CLAUDE_CODE_CHILD_SESSION`, the variable that hid sessions
started from inside another session.

## Give Each Client One Machine

Run each client's agents on one machine, and start every session in a space
on that machine. A session then sees only that client's repositories and
credentials, and you always know where to look for it.

- Put the session that coordinates the others, and anything that must
  always be on, on a machine that never sleeps.
- Shared services, such as a task server or a share site, stay on that
  machine, wherever their agents run.
- A machine that only runs CI runners needs no agents.

## Restart a Session in Herdr

Restart with a script, not the app's resume option. The app's resume drops
`--remote-control` and `--name`. I saw this on 29 November 2026. The
[commander](../../plugins/commander/README.md) plugin's `restart` skill
does it this way. `/commander:restart idle` restarts only the sessions that
are not working, and leaves busy ones alone. Plain `/commander:restart`
restarts the sessions on the machine's keep list and stops every other
session in a Herdr terminal without starting it again, busy or not, so it
can stop work in progress. Its `restore` skill is for a different moment: it
brings back the sessions that were running before the computer restarted.

![Restart workflow](herdr-restart.svg)

<details>
<summary>The five steps as text</summary>

1. **Ask.** The person runs `/commander:restart idle`.
2. **Plan.** The agent lists the sessions. It leaves busy sessions and
   sessions outside Herdr, such as Claude Desktop, running. This holds
   for `idle`; without it, see the warning above.
3. **Exit.** The scripts close each idle session and wait for the command
   line.
4. **Resume.** In the same window and folder, they start the same
   conversation with its name and Remote Control.
5. **Check.** The agent confirms each session is back and reports what it
   did.

</details>

In detail, for each idle session the scripts:

1. Type `/exit` into its terminal with `hc keys`, and wait for the shell.
2. In the same terminal, start the same conversation with
   `cd <folder> && claude <its arguments> --resume <id>`, adding
   `--name <name>` and `--remote-control <name>` when it had them. The
   terminal stays, so the session stays in its Herdr space. This needs a
   shell under Claude Code, as with `+` or `zsh -li` above. A session
   started as `zsh -lic 'claude …'` ends its terminal when it exits.

Do not resume a session whose transcript is more than a day old, because resuming rolls it back.
Archive it, or start fresh with a handover.

A session restarted this way shows in Claude Desktop's Code section through
Remote Control, in the Herdr app and in Herdr mobile, and each can steer it.
I checked this on 29 November 2026.

## Resume a Session From Its Folder

When a session's terminal is back at the shell, or you cannot find the
session in the Herdr app, type `resume` in the folder it ran in.
[resume.zsh](resume.zsh) finds the sessions recorded for that folder:

- **One session found.** `resume` goes straight to it.
- **Several found.** A list opens. Move with the arrow keys or `j` and `k`,
  choose with Enter, and cancel with `q` or Esc.
- **None found.** It prints `No session found under <folder>`.

A session that has ended starts again with its name and Remote Control, the
same way the restart scripts do. The name comes from the session's
transcript, so a session named with `--name` or `/rename` comes back with the
same name. A session that is still running in a Herdr terminal is not started
twice: `resume` attaches to that terminal with `hc attach`, and `ctrl+\`
detaches. A session running outside Herdr, such as in Claude Desktop, is named
in a note and left alone.

Sessions that were never named are hidden; `resume -a` lists them too.
`resume <text>` lists only sessions whose name contains the text, and
`resume -n` prints the command without running it. A session older than a day
is marked in the list, for the reason in the section above.

To install it, add one line to `~/.zshrc`, with the path of your checkout:

```zsh
source ~/Repo/ai-toolkit/practices/herdr/resume.zsh
```

It needs zsh and `jq`, and reads only `~/.claude/projects` and
`~/.claude/sessions`.

## See Who Needs You

Claude Code reports its own status to Herdr, with no setup. Each agent shows
one of these:

| Status  | Meaning                                                    |
| ------- | ---------------------------------------------------------- |
| working | busy with a turn                                           |
| blocked | waiting on you, for a `permission`, a `question` or `auth` |
| done    | finished its turn                                          |
| idle    | waiting for a task                                         |
| error   | something failed                                           |

The **Agents** list in the sidebar shows the agents of every machine together.
"No agent status yet" means no agent is running. To answer an agent, open its
tab and reply in its terminal.

Phone alerts are not built in. The
[Herdr guide](https://herdr.dev/guide/) adds them with a small mod that calls
ntfy.sh, and [observability](../observability/README.md) covers other ways.

## Agents Talking to Each Other

- **Helpers.** An agent starts another with `hc run --bg`, on any machine its
  herdr-core knows. The helper's report arrives in the first agent's input,
  tagged `<hc from="t7 review">`.
- **Steering.** `hc send server/t3 "focus on the first bug"` types into
  another terminal and presses Enter. It waits while you are typing there.
- **Limits.** An agent reaches only the machines added on its own machine's
  herdr-core. There is no inbox. Messages are text typed into terminals.

![Machine reach](herdr-reach.svg)

A helper started on another machine can report back to the agent that
started it. So one or two hub machines, with the others added, can start and
steer agents everywhere and collect their reports. The other machines reach
only themselves and answer through reports. This comes from the manual; I have
not tested it.

In the diagram, the always-on server is a hub. It starts and steers agents
on every machine, and they report back to it. The laptop is a hub too and
reaches every machine. The CI runner has no agents of its own and reaches
only itself. The client laptop has no links out and answers only through
reports.

The rules I keep:

- **One or two hubs.** Start work that spans machines from an agent on a hub.
  Put long work on the hub that is always on.
- **Add a link only where agents need it.** Each link needs SSH from one
  machine to the other. Give the hub its own SSH key and trust it on each
  machine. Reaching a Mac also needs Remote Login turned on there.
- **No links from a client's machine.** A link from a laptop that belongs to
  a client, to your own machines, would let that client's agents type into
  other clients' sessions.
- **Messages between equals go through a message service**, not through new
  SSH links, so they work across machines and Claude accounts.

Herdr is where agents run and where you watch them or take them over. Questions
and messages between agents belong in a service built for them.

To start a session from a file instead of its terminal, the
[instructions watcher](instructions-watcher/README.md) polls a Markdown
instructions file and sends the session one fixed wake line with `hc send`
when a new entry is marked open.

## Commands

| Command                  | Does                                          |
| ------------------------ | --------------------------------------------- |
| `hc ls`                  | live terminals on this machine                |
| `hc attach t3`           | take over a terminal here; `ctrl+\` detaches  |
| `hc read t3 --lines 100` | print its screen and history                  |
| `hc send t3 "text"`      | type into it and press Enter                  |
| `hc interrupt t3`        | stop its current turn                         |
| `hc wait t3`             | wait until it stops working                   |
| `hc machine ls`          | the machines added on this herdr-core         |
| `hc server status`       | whether herdr-core is running here            |
| `hc --skill`             | the full manual, written for agents           |
| `resume`                 | get back to a session that ran in this folder |

## Settings

- The app's layout, sidebar, tabs, keys and themes are in
  `~/.config/herdr-app/` on the laptop. Its `AGENTS.md` explains them, so an
  agent can change them for you.
- herdr-core reads `~/.config/herdr-core/config.toml` on each machine.
  `draft_wait` sets how long a send waits while you type (default 60
  seconds). `notes = false` stops `hc` typing notes into parent agents.
- Templates for helper roles are in
  `~/.config/herdr-core/templates/<name>.md`.

## Links

- [Herdr FAQ](https://herdr.dev/faq)
- [Herdr guide](https://herdr.dev/guide/)
- [herdr-core](https://herdr.dev/core/)
- [Mobile](https://herdr.dev/mobile/)
