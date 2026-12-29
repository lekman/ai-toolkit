---
name: restore
description: Bring the Claude Code sessions in Herdr terminals and Herdr's links to other machines back after this Mac restarts. Shows the last recorded list of sessions and what the last restore did, runs a dry run, and installs or removes the two launchd jobs that record the list every few minutes and restore at login. Use when the user says "/commander:restore", "what will come back after a reboot", "restore my sessions", "the sessions are gone after the restart", or "install the boot restore".
user-invocable: true
---

# Restore

The scripts do the work. This file says when to run them and what to tell
the operator. The scripts are in `${CLAUDE_PLUGIN_ROOT}/skills/restore/scripts/`.
They use the same session reader as [restart](../restart/SKILL.md), so they
find sessions in every Claude account folder on this machine.

## What Happens After a Reboot

Herdr brings its terminals back, but the Claude Code sessions in them are
gone. Other machines that Herdr reaches over SSH show `needs_login`, because
the SSH agent (for example 1Password's) is locked and offers no keys. Two
launchd jobs bring both back:

| Job                             | Runs                           | Does                                                    |
| ------------------------------- | ------------------------------ | ------------------------------------------------------- |
| `com.lekman.commander-snapshot` | At login, then every 5 minutes | `snapshot.sh`: records the sessions to the list         |
| `com.lekman.commander-restore`  | Once at login                  | `restore.sh`: resumes the sessions, reconnects machines |

The list is `~/.claude/commander/last-sessions.json`. For each CLI session in
a Herdr terminal on this machine it holds the terminal, its space and tab,
the folder, the session id, the name, Remote Control, the account folder,
the arguments, and the line that starts it again. That line leaves out the
prompt the session was started with, so a resume does not send it again, and
leaves out `--fork-session` and `--session-id`, so the session resumes under
its own id.

Just after a boot, most sessions are gone, so a snapshot then would replace
the list with a short one. Until the restore for this boot has run, a new
list replaces the last one only when it still holds all of its sessions.
When a write drops sessions, the old list stays beside it as
`last-sessions.previous.json`. The snapshot also keeps the last list when
Herdr does not answer, or stops answering after the first call, when one of
its terminals cannot be read, or when
another snapshot captured a newer list. It fails, and says so in its log,
when it cannot write the list.

The restore, in order:

1. Waits for Herdr's core to answer (up to 10 minutes) and for the Herdr
   window, which makes new tabs.
2. Finds every machine in `needs_login` with `hc machine ls --json`. When
   there is one and the SSH agent has no keys, it posts one macOS
   notification asking the operator to unlock 1Password. No job can unlock
   it: that needs Touch ID or the password.
3. Resumes every session in the list that is not running. It types the
   resume line into the session's own terminal when that sits at a shell in
   the same space, else opens a new tab in the session's space, named after
   the old tab, and types it there. A space that is gone is made again under
   its old name.
4. Waits for the agent's keys (up to 30 minutes), then logs each machine in
   with `hc machine login`. That command refuses to run without a terminal,
   so the restore runs it under `script(1)`, which gives it one.
5. Writes `~/.claude/commander/last-restore.md`: each session restarted,
   already running, skipped with the reason, or failed with the error, and
   each machine with its state. Then it posts a notification with the
   counts of sessions and the names of the machines reconnected and not
   reconnected. The reasons and errors are only in the file.

When the restore cannot read the list or decide what to do with it, it
types nothing, posts a notification, and leaves the restore for this boot
pending, so the snapshot keeps the list. Fix the list and run it again with
`--force`.

Sessions come before the keys, so they are back while 1Password is still
locked. If the keys do not come in time, Herdr itself retries each machine
up to every 10 minutes and connects it once the agent has keys.

The rules from restart hold here too:

- A transcript last written more than 24 hours ago is skipped. Resuming it
  rolls the session back to that old conversation. `--allow-stale` resumes
  it anyway; ask the operator first.
- A session with no transcript starts fresh with the same arguments.
- Commander sessions resume last.
- Every launch line starts with `env -u CLAUDE_CODE_CHILD_SESSION` and sets
  `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`, which turns off the grey
  suggestion in an empty prompt.
- The session that runs the restore, and its terminal, are never typed
  into. Each terminal gets at most one launch line, and the restore checks
  again that the terminal sits at a shell and that the session is not
  running just before it types.
- It runs once per boot. A second run in the same boot stops at once unless
  it has `--force`.
- One snapshot and one restore run at a time. A run that finds a lock with
  no process id yet, under a minute old, stops and leaves it; an older one
  was left by a run that died, and is taken over.

## Step 1: Show the Last List and the Last Restore

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restore/scripts/show.sh
```

It says whether the two jobs are loaded, prints the last list as a table,
and prints the last restore. Show both.

## Step 2: Dry Run

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restore/scripts/restore.sh --dry-run
```

The dry run reads the current state and prints what a restore would do:
which sessions it would resume and where, the line it would type, which are
running or skipped and why, and which machines it would log in. It types
nothing, logs nothing in, posts no notification and writes no file. Show the
output.

## Step 3: Run It Now

Only when the operator asks, for example after a restore that failed or
when the jobs were not installed at the last boot. Ask first with
AskUserQuestion: the run types into terminals. The restore for this boot
may have run already, so add `--force`:

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restore/scripts/restore.sh --force
```

Run it from a terminal outside Claude, or let it run in the background: it
can wait up to 30 minutes for the SSH agent. `--key-wait 60` shortens that.

## Install and Remove the Jobs

macOS only. Ask the operator before installing: the jobs run at every
login.

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restore/scripts/install.sh               # snapshot every 300 s, wait 1800 s for keys
${CLAUDE_PLUGIN_ROOT}/skills/restore/scripts/install.sh --interval 120 --key-wait 900
${CLAUDE_PLUGIN_ROOT}/skills/restore/scripts/install.sh --dry-run     # print the two plists, write nothing
${CLAUDE_PLUGIN_ROOT}/skills/restore/scripts/uninstall.sh             # unload and remove; the list stays
```

The installer copies a small launcher to
`~/.claude/commander/bin/restore-run.sh`. The jobs call it, and it runs the
scripts of the newest commander plugin in the plugin cache, so a plugin
update does not break them. `--pin` runs the scripts from the folder the
installer ran from instead.

The plists set `PATH` to the folders of `hc`, `jq` and `claude` found when
the installer ran, because launchd starts jobs with only
`/usr/bin:/bin:/usr/sbin:/sbin`. Run the installer again after moving them.
`COMMANDER_LAUNCHD_PREFIX` changes the `com.lekman` label prefix.

Loading a job with `RunAtLoad` runs it at once. On a first install there is
nothing to restore, so the installer records the restore for this boot as
done, and the first restore runs at the next login. When a restore for this
boot is still pending, the installer leaves it pending, and the restore job
restores the last list as soon as it loads. Pending means a restore in this
boot did not reach Herdr, or the list is from an earlier boot and no restore
has run since. The installer prints a line when that is the case.

Logs are in `~/Library/Logs/commander-snapshot.log` and
`~/Library/Logs/commander-restore.log`.
