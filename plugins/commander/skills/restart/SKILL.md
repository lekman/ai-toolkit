---
name: restart
description: Restart the long-running Claude Code sessions in their Herdr terminals after a plugin install or update, or a Claude Code update, and upgrade every machine Herdr links with no hand steps. Any session hands the command to Commander, which restarts itself last. For upgrade, Commander runs it on every machine; for the other forms, on its own machine. Lists open sessions, keeps the ones in this machine's keep list, stops the rest, resumes the kept ones in the same terminal and folder with their name and Remote Control, and checks they are back. "/commander:restart idle" restarts only sessions that are not working. "/commander:restart upgrade" updates every plugin, then restarts the idle sessions, on every machine; "upgrade desktop" also quits and reopens the Claude desktop apps. "/commander:restart fresh" replaces Commander alone with a new session that starts from its charter, handover and ledger instead of its conversation. Use when the user says "/commander:restart", "restart the sessions", "restart the idle sessions", "upgrade all machines", "update the plugins everywhere" or "restart Commander fresh".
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
- Every launch line also sets `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`.
  Claude Code then puts no grey suggestion in an empty prompt. Whoever reads
  the terminal, a person or another session, cannot tell a suggestion from
  text someone typed.
- The session that runs this skill can be one of the sessions it restarts. It
  ends when the restart reaches it.
- `/exit` on a session with a scheduled task opens "Background work is
  running" and waits for an answer. The run then presses Esc, leaves the
  session running and reports it as skipped, with the reason. `plan.sh
--background-work stop` chooses "Exit and stop tasks" instead, which ends
  that session's scheduled tasks and restarts it. "Move to background" is
  never chosen, because it keeps the old session running beside the resumed
  one. A session running a background command reports itself as working, so
  `idle` skips it before `/exit`.
- The run knows that dialog by its text at the bottom of the screen. When
  `/exit` opens a dialog it does not know, whose last line says
  "esc to cancel", it presses Esc, leaves the session running and logs the
  screen's last lines. A dialog is never left open, because the next Enter
  that reaches the terminal would confirm its first choice.
- A terminal that was started with `claude` as its program, such as
  `hc run -- zsh -lc "claude …"` without `--keep`, ends when `/exit` ends
  the session. The run then starts a new kept shell terminal in the same
  folder and Herdr space, and starts the session there. The log names both
  terminals, and a dry run says which sessions this applies to.
- When `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE` is set, Claude Code opens a
  "Code Mode (experimental)" prompt at start and does not start the
  session until it is answered. The run presses Esc, which is the prompt's
  own default, "No, start without it". `/commander:restore` does the same.
  To stop the prompt, remove that variable from the account's settings.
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

## Step 0: Hand the Command to Commander

Commander runs every restart on its own machine and restarts itself last.
Only `upgrade` reaches the other machines Herdr links. Find Commander's
terminal through Herdr, by its Claude name:

```bash
FIND=$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts | sort -V | tail -1)/find-session.sh
"$FIND" Commander
```

It prints `<address><TAB><status>`. This terminal's own address is
`$HC_TERMINAL_ID`, such as `t17`, with no machine.

- **The address is `$HC_TERMINAL_ID`** → this session is Commander. Go on.
- **Another address** → send the command there, with the operator's
  arguments, then stop:

  ```bash
  hc send <address> "/commander:restart <arguments>"
  ```

  `hc send` prints JSON with `"started": true` when the text went in. Only
  then tell the operator in one line that Commander has the restart, and that
  its report appears in Commander's terminal. Any other answer, or a non-zero
  exit, is a failed handoff: report the error as printed.

- **`hc send` refuses because Commander is blocked** → Commander waits on a
  prompt. Say so, and give the operator a To do item to answer it in
  Commander's terminal. Do not force the send, because Enter could pick a
  choice on that prompt.
- **No match, or no `hc`** → Commander is not running in Herdr. Run the
  restart on this machine only, and say that the other machines were not
  touched. For `upgrade`, run the Upgrade section's local steps only.
- **Exit code 3** → a terminal could not be read, so Commander may well be
  running. Say so and stop; do not run the restart here as well.
- **Two matches** → a naming fault. Report both addresses, and send to
  neither.

With `upgrade`, go to the Upgrade section. With `fresh`, go to the Fresh
section. Otherwise go on with Step 1.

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
for each kept session to finish its turn. A session whose turn has ended but
whose background work, such as a server, still runs is not waited for. The
run skips it at once and says so. Offer the operator to stop that work in the
session, or to plan again with `--background-work stop`, which ends it.

To restart only some sessions, add `--only A,B` to `plan.sh`. Those sessions
restart and every other session is left as it is; unlike `--keep A,B`, it
stops nothing. Add `--model <model>` to restart each session on that model,
in place of the one it had.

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

## Upgrade

`/commander:restart upgrade` upgrades every machine with no question asked:
it updates every plugin, then restarts the idle sessions. `upgrade desktop`
also quits and reopens the Claude desktop apps, so their MCP servers, such as
the Atlas dashboard host, load again. Desktop is opt-in because quitting an
app interrupts its open chats. Only Commander runs this section (Step 0).

On each machine, `upgrade.sh` does three steps:

1. `upgrade-plugins.sh` runs `claude plugin marketplace update`, then
   `claude plugin update <id> --scope <scope> --json` for every installed
   plugin, from its project folder for a project or local scope. It skips
   `@builtin` plugins and project folders that no longer exist. It never
   passes `-y`: when a marketplace changed a plugin's install command, the
   update refuses, and the log shows the command and the `--accept-command
<sha256>` line a person runs after reading it. Report each such line to
   the operator as a To do item.
2. With `desktop`, `desktop.sh` sends SIGTERM to each running Claude desktop
   app's `Contents/MacOS/Claude`, waits for it to exit and reopens it with
   `open -a`. Claude 2.app's launcher brings back its own `--user-data-dir`.
3. `plan.sh --keep all --idle-only`, then `restart.sh`: every idle session in
   a Herdr terminal restarts, a working session is skipped, nothing is
   stopped, and `claude update` runs first.

The scripts on another machine are that machine's plugin cache. Update the
commander plugin there first, so the newest `upgrade.sh` runs, then resolve
the newest scripts folder:

```bash
S='S=$(ls -d ~/.claude/plugins/cache/*/commander/*/skills/restart/scripts | sort -V | tail -1)'
BOOT='claude plugin marketplace update ai-toolkit </dev/null >/dev/null 2>&1; claude plugin update commander@ai-toolkit --scope user --json </dev/null | tail -1'
```

### 1. The Other Machines

List the machines Herdr links:

```bash
hc machine ls --json | jq -r '.machines[] | [.name, .state] | @tsv'
```

A machine whose state is not `connected` is not upgraded. Report it with its
state; `needs_login` takes `hc machine login <name>` from the operator.

For each connected machine, in turn, update the commander plugin first. A
marketplace refresh can take longer than `hc exec`'s 60-second limit, so it
runs as its own terminal:

```bash
hc run --on <machine> --bg --name upgrade-boot --outlive-parent --no-notify zsh -lc "$BOOT"
hc wait <machine>/upgrade-boot    # again until the run ends or its log stops growing
hc read <machine>/upgrade-boot --lines 20
hc rm <machine>/upgrade-boot      # only once the run has ended; a stuck run keeps its terminal
```

A last line without `"outcome":"ok"` means the commander plugin is not
installed there, or did not update; report the machine and skip it. Only
then resolve the scripts and run the dry run, which fits in `hc exec`:

```bash
hc exec --on <machine> zsh -lc "$S; \$S/upgrade.sh --dry-run [--desktop]"
```

Read the dry run and stop that machine on any `PROBLEM` line. Then start the
real run as its own terminal on that machine. `hc exec` cannot run it: a
plugin update alone can take more than its 60-second limit, and it ends what
it started when it returns.

```bash
hc run --on <machine> --bg --name upgrade --outlive-parent --no-notify zsh -lc "$S; \$S/upgrade.sh [--desktop] 2>&1 | tee \${TMPDIR:-/tmp}/upgrade.log"
```

Start every machine's run before you wait on any. Then, for each:

```bash
hc wait <machine>/upgrade        # again until the run ends or its log stops growing
hc read <machine>/upgrade --lines 400
hc rm <machine>/upgrade           # only once the run has ended; a stuck run keeps its terminal
```

`hc wait` returns when the run ends, when its timeout passes, or when a
message reaches you. Read the log's last lines after each wait. When two waits
in a row add nothing to the log, the run is stuck. Report the machine as not
finished with those lines, and leave its terminal for the operator.

The log ends in `UPGRADE OK` or `UPGRADE FINISHED WITH PROBLEMS`. Collect for
the report each machine's plugin count, every `updated:`, `NEEDS A PERSON`,
`skipped:` and `PROBLEM` line, and the session table.

### 2. This Machine, Last

Commander's own machine goes last, because the run restarts Commander after
every other session:

```bash
zsh -lc "$BOOT"
zsh -lc "$S; \$S/upgrade.sh --dry-run [--desktop]"
zsh -lc "$S; \$S/upgrade.sh --detach [--desktop]"
```

Before the last command, write the other machines' results into the turn, so
they survive the restart. End the turn right after `--detach` starts. When
Commander is back, read `${TMPDIR:-/tmp}/upgrade.log` and report every
machine:

| Machine | Plugins updated | Needs a person | Sessions restarted | Skipped, and why |
| ------- | --------------- | -------------- | ------------------ | ---------------- |

List every `NEEDS A PERSON` line and every machine that was not upgraded
under a To do heading.

## Fresh

`/commander:restart fresh` replaces Commander, and only Commander, with a
new session in the same Herdr terminal. The new session gets no `--resume`.
It starts from three files: the charter (the roster's `charter` key), the
handover and the ledger. Use it when the conversation has grown long and
costly. Only Commander runs this section (Step 0), and only when the
operator asked for it.

### 1. Write the Handover

Do Step 6 of `/commander:wrap` (`skills/wrap/SKILL.md`, "Close the Ledger
and Write the Handover") and nothing else from that skill. Close each ledger
row that has a reply in this conversation, then write
`~/.claude/commander/handovers/<commander>.md`.

Then move everything else that only this conversation knows into a file:

- A `queued` row needs its brief in `~/.claude/commander/briefs/<id>.md`.
- A `decision` or `blocked` row needs the worker's one-line question or
  reason in `Result`.
- A question the operator has not answered goes under Open items in the
  handover.

### 2. Check and Dry Run

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/fresh.sh --dry-run
```

It refuses, with one `PROBLEM` line each, when:

- the roster has no `charter` key, or the charter is missing or empty;
- the handover is missing, empty or older than 30 minutes;
- a ledger row would be lost: a `queued` row with no brief file, a
  `decision` or `blocked` row with an empty `Result`, or a row with a status
  the ledger does not define;
- no Commander session, or more than one, runs in a Herdr terminal.

Fix what a `PROBLEM` line names and run it again. A missing charter is the
operator's to write, from `charter.template.md` in the plugin. Give it as a
To do item and stop.

Otherwise it prints the plan and the dry run. Every other session is
`leave`. Show the line the run would send, which ends in `--` and the boot
prompt and holds no `--resume`.

### 3. Run

Tell the operator in one line that this session ends now and the new one
reports in the same terminal. Then:

```bash
${CLAUDE_PLUGIN_ROOT}/skills/restart/scripts/fresh.sh
```

End the turn right after it starts. The run waits for this turn to end,
types `/exit`, chooses "Exit and stop tasks" if asked, because the new
Commander starts its own waiter and check-in, and sends the launch line.
It then waits up to 90 seconds for Herdr to report the new session.

- **The new session is up.** The old conversation stays on disk and is not
  used again. The new Commander reads the three files, runs the charter's
  start-up steps and reports in one line.
- **The new session is not up.** The log at `$TMPDIR/restart.log` holds a
  `PROBLEM` line. The run resumes the old conversation in the same terminal
  when that conversation has a transcript and the terminal is back at a
  shell. When another program holds the terminal, the run types nothing
  and the log gives the resume command. A person ends that program and
  runs the command there.

A reply that a worker sends in the minute between `/exit` and the new
session reaches a shell and is lost. The row stays `sent` in the ledger, so
the new Commander's first `/commander:roll-call` asks for it again.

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
hc wait server/restart        # again until the run ends or its log stops growing
hc read server/restart --lines 200
```

`restart.sh` checks each pid against the plan before it stops a session, so a
session that ended since the dry run is skipped. From another machine the
caller is not one of the sessions it restarts, so `restart.sh` runs directly
and `run-detached.sh` is not needed. The log stays in `$TMPDIR/restart.log` on
that machine.
