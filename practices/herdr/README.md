# Herdr

[ai-toolkit](../../README.md) / [Practices](../README.md)

[Herdr](https://herdr.dev/) runs coding agents in terminals that keep running
when you close the window. You see the agents of every machine in one list,
take over any terminal, and answer an agent from your phone. This page is how
I run Claude Code sessions in it across several machines.

Checked against herdr-core 0.1.22 and Claude Code 2.1.329 on 29 November
2026; the commands were checked again against `hc` 0.1.23 on 7 December 2026.
Herdr was first released on 29 October 2026, so expect changes.

## The Parts

| Part              | What it is                                                               | Where                   |
| ----------------- | ------------------------------------------------------------------------ | ----------------------- |
| Herdr app         | The window: spaces, tabs and the Agents list                             | The laptop              |
| herdr-core (`hc`) | A small background server that owns the terminals. The agents live in it | Every machine, one each |
| Mobile app        | The same agents. Open a terminal and type, paste or dictate              | The phone               |

Quitting or updating the app leaves the agents running. Restarting a machine,
or stopping its herdr-core, stops that machine's agents.

## Words

- **Machine**: a computer that herdr-core reaches over SSH. The one the app
  runs on is "This computer".
- **Space**: one folder on one machine, usually a repository. Use one space
  for each repository.
- **Tab**: one task in a space, usually one agent.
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
hc run --on server --bg --name fix --cwd ~/Repo/acme-platform zsh -lic 'claude "Fix the failing test in x.ts"'
```

Use the login shell (`zsh -lic`). On macOS, launchd starts herdr-core with only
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
[commander](../../plugins/commander/README.md) plugin's `restart` and
`restore` skills do it this way. For each idle session they:

1. Type `/exit` into its terminal with `hc keys`, and wait for the shell.
2. In the same terminal, start the same conversation with
   `cd <folder> && claude <its arguments> --resume <id>`, adding
   `--name <name>` and `--remote-control <name>` when it had them. The
   terminal stays, so the session stays in its Herdr space.
3. Check that it is back.

They leave busy sessions and sessions outside Herdr, such as Claude Desktop,
running. Do not resume a session
whose transcript is more than a day old, because resuming rolls it back.
Archive it, or start fresh with a handover.

A session restarted this way shows in Claude Desktop's Code section through
Remote Control, in the Herdr app and in Herdr mobile, and each can steer it.
I checked this on 29 November 2026.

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

A helper started on another machine can report back to the agent that
started it. So one or two hub machines, with the others added, can start and
steer agents everywhere and collect their reports. The other machines reach
only themselves and answer through reports. This comes from the manual; I have
not tested it.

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

## Commands

| Command                  | Does                                         |
| ------------------------ | -------------------------------------------- |
| `hc ls`                  | live terminals on this machine               |
| `hc attach t3`           | take over a terminal here; `ctrl+\` detaches |
| `hc read t3 --lines 100` | print its screen and history                 |
| `hc send t3 "text"`      | type into it and press Enter                 |
| `hc interrupt t3`        | stop its current turn                        |
| `hc wait t3`             | wait until it stops working                  |
| `hc machine ls`          | the machines added on this herdr-core        |
| `hc server status`       | whether herdr-core is running here           |
| `hc --skill`             | the full manual, written for agents          |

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
