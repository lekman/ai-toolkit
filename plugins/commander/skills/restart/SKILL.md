---
name: restart
description: Restart the long-running Claude Code sessions in their Herdr terminals after a plugin install or update, or a Claude Code update. Lists open sessions, keeps the ones in this machine's keep list, stops the rest, resumes the kept ones in the same terminal and folder with their name and Remote Control, and checks they are back. "/commander:restart idle" restarts only sessions that are not working. Use when the user says "/commander:restart", "restart the sessions", or "restart the idle sessions".
user-invocable: true
---

# Restart

The scripts do the work. This file says when to run them and what to ask the
operator. The scripts are in `${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/`.

How a restart works:

- A session runs `claude` in a Herdr terminal (`hc ls`). Restarting it means
  three things in that terminal: type `/exit` with `hc keys`, wait for the
  shell, then send `cd <folder> && claude <arguments> --resume <session id>`.
  The terminal stays, so the session stays in its Herdr space.
- The arguments are the session's own, without its old `--resume`, plus
  `--name <name>` and `--remote-control <name>` when it had them. A session
  can get both after it starts, with `/rename` and `/remote-control`, so the
  scripts read them from the session file as well as from the arguments.
- A session with no transcript yet cannot be resumed, so it starts fresh with
  the same arguments.
- Herdr reports a finished turn that nobody has looked at as `done`. It counts
  as not working, the same as `idle`.
- Only CLI sessions in a Herdr terminal are ever stopped. Claude Desktop,
  editor and other sessions outside Herdr keep running, kept or not, and show
  as `leave` in the plan and as "left running" in the dry run.
- Without Herdr (`hc` missing or its core not answering), there is no terminal
  to start a session in. The plan leaves every session as it is, and the skill
  says so and stops.
- A session that would restart, and whose transcript was last written more
  than 24 hours ago, is skipped, with the time in the plan and the dry run.
  This includes a kept Commander. A session that would be stopped is still
  stopped. Resuming a transcript
  the session stopped writing rolls the session back to that old
  conversation. `--allow-stale` on `plan.sh` restarts it anyway; ask the
  operator first.
- A Commander session (`--agent commander:commander`) is never stopped. When
  kept, it restarts after every other session, so its dashboard waiter is down
  for the shortest time.
- Every launch line starts with `env -u CLAUDE_CODE_CHILD_SESSION`. A `claude`
  that inherits that variable from another Claude session writes no session
  file and no transcript, so the next restart finds nothing to resume.
- The session that runs this skill can be one of the sessions it restarts. It
  ends when the restart reaches it.
- A machine can run several Claude accounts, each in its own folder
  (`~/.claude`, `~/.claude-b`, and so on, set with `CLAUDE_CONFIG_DIR`). The
  scripts read every `~/.claude*/sessions/` folder and look for a transcript
  in the same account's `projects/`. A session outside `~/.claude` restarts
  with `CLAUDE_CONFIG_DIR` set to its folder. `CLAUDE_SESSIONS_DIR` replaces
  the search with one folder.

The keep list is per machine, in `~/.claude/commander/restart.json`:

```json
{ "keep": ["Acme", "Globex"] }
```

## Step 1: List Open Sessions

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/list-sessions.sh
```

The script aligns the table itself. Show it as a table. The "Open sessions"
line below the table says how many sessions run an older Claude Code version
than the installed one. If the first line says Herdr is not available, say so
and stop.

## Step 2: Settle the Keep List

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/keep.sh show
```

**No keep list yet** (the command fails): suggest one.

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/keep.sh suggest
```

It lists the sessions worth keeping, best first. A session in a Herdr terminal
with a name set by `--name` or `/rename` ranks first, then a session with
Remote Control on. Print the suggestion and ask with AskUserQuestion. Offer
the suggested list (recommended), the Herdr sessions only, and "Other" for
the operator to name them. Write the file only after a yes:

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/keep.sh write "Acme,Globex"
```

**A keep list exists:** print a short table of the two choices, then ask with
AskUserQuestion. Put the recommendation first and state the confidence level.

| Choice                       | Effect                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Keep list only (Recommended) | Stops every other CLI session in a Herdr terminal; they are not resumed. Restarts the sessions in the keep list. |
| Restart as is                | Stops nothing. Restarts every session that runs in a Herdr terminal.                                             |

If only the kept sessions are open, both choices do the same. Say so and skip
the question.

## Step 3: Plan and Dry Run

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/plan.sh --keep config            # or: --keep all
${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/restart.sh --dry-run
```

With `idle` (`/commander:restart idle`), add `--idle-only` to `plan.sh`. A
session that is working (Herdr `working` or `blocked`, or a session file that
is not `idle`) is then marked `skip`. It is neither stopped nor restarted, and
the run does not wait for it. Without `idle`, the run waits up to 600 seconds
for each kept session to finish its turn.

The dry run changes nothing. It prints each terminal's Herdr state and when
its transcript was last written, checks
that each terminal still holds its session and that each folder exists, and
prints every command it would send. Show the output. Stop on any `PROBLEM`
line and report it.

## Step 4: Run

Ask the operator to confirm with AskUserQuestion. Say whether the run ends
this session, and that the log is at `$TMPDIR/restart.log`. Then run:

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/run-detached.sh
```

End the turn right after it starts. The script first runs `claude update`, so a
background update cannot land halfway through and leave the sessions restarted
before it one version behind. It restarts this session last, after this turn
ends, and waits for it even with `idle`.

## Step 5: Check

After the restart, the resumed session reads the log:

```bash
cat "${TMPDIR:-/tmp}/restart.log"
```

The log ends with the session table and `OK`. Check only the sessions the
run restarted: each must show a Herdr terminal and the installed version.
A `PROBLEM` line saying Claude Code changed version during the run means the
update still landed mid-run; run the restart again.
Report the sessions it skipped (working, with `idle`) and the ones it left
running (outside Herdr) separately; an older version on those is expected.

## On Another Machine

`hc exec --on <machine>` runs a non-login `sh`, and `hc run --on <machine>`
starts its program with only launchd's PATH (`/usr/bin:/bin:/usr/sbin:/sbin`).
`claude` is on neither, so wrap each command in `zsh -lc`. The plugin's
folder there is in the plugin cache.

Use the choices from Steps 2 and 3: `--keep config` or `--keep all`, and
`--idle-only` for `idle`. The dry run writes the plan to a fixed file on that
machine, and the real run executes that file, so it acts only on the plan the
operator saw.

The dry run fits in `hc exec`:

```bash
hc exec --on server zsh -lc 'S=$(ls -d ~/.claude/plugins/cache/*/commander/*/skills/restart/scripts | sort -V | tail -1); P=~/.claude/commander/restart-plan.json; $S/plan.sh --keep config --out $P && $S/restart.sh --dry-run --plan $P'
```

A real run does not. `hc exec` ends what it started when it returns, so
`run-detached.sh` started through it dies at once and restarts nothing, and
`restart.sh` called directly runs into `hc exec`'s 60-second timeout. Start
the run as its own terminal on that machine instead, after the operator
confirms as in Step 4:

```bash
hc run --on server --bg --name restart --outlive-parent --no-notify zsh -lc 'S=$(ls -d ~/.claude/plugins/cache/*/commander/*/skills/restart/scripts | sort -V | tail -1); $S/restart.sh --plan ~/.claude/commander/restart-plan.json 2>&1 | tee "${TMPDIR:-/tmp}/restart.log"'
hc wait server/restart        # returns when the run ends, or checks in after its timeout; run it again until it ends
hc read server/restart --lines 200
```

`restart.sh` checks each pid against the plan before it stops a session, so a
session that ended since the dry run is skipped. From another machine the
caller is not one of the sessions it restarts, so `restart.sh` runs directly
and `run-detached.sh` is not needed. The log stays in `$TMPDIR/restart.log` on
that machine.
