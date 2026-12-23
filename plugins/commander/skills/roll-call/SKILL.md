---
name: roll-call
description: Report which worker sessions are up, busy or missing against the commander roster, and which handoffs are still open, from the Herdr terminal list. Commander runs it; any other session finds Commander through Herdr and hands it the command. Read-only apart from closing ledger rows that a worker has already answered, and the asks those answers settle. Use when the user says "/commander:roll-call", "status", "who is running", "what are the agents doing", or "check on the other sessions".
user-invocable: true
---

# Roll Call

Answer "who is up and what are they doing" from two live sources: the Herdr
terminal list and the handoff ledger. Never answer from memory of the
conversation.

Commander always does the roll call, because the roster and the ledger live
on its machine. Any other session hands the command to Commander in Step 0
and stops.

## Step 0: Hand the Call to Commander

Find Commander's terminal through Herdr, by its Claude name:

```bash
FIND=$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts | sort -V | tail -1)/find-session.sh
"$FIND" Commander
```

It prints `<address><TAB><status>`. An address on another machine carries
the machine, such as `server/t17`. This terminal's own address is
`$HC_TERMINAL_ID`, such as `t17`, with no machine.

- **The address is `$HC_TERMINAL_ID`** → this session is Commander. Go on
  to Step 1 and run the roll call here.
- **Another address** → send the command there, with the operator's
  arguments, then stop:

  ```bash
  hc send <address> "/commander:roll-call <arguments>"
  ```

  Check the answer before you report. `hc send` prints JSON with
  `"started": true` when the text went in. Only then tell the operator in one
  line that Commander has the roll call, and where its answer appears:
  Commander's terminal, and its Agents page in Atlas. Do not run the steps
  below as well. A Commander that is working takes the command as its next
  turn. Any other answer, or a non-zero exit, is a failed handoff. Report the
  error as it was printed, and do not say Commander has the call.

- **`hc send` refuses because Commander is blocked** → Commander waits on a
  prompt. Say so, and give the operator a To do item to answer it in
  Commander's terminal, or from Atlas. Do not force the send, because Enter
  could pick a choice on that prompt.
- **No match, or no `hc`** → Commander is not running in Herdr. Say which,
  and give the operator Commander's start command from
  `/commander:dispatch` Step 2a as a To do item. Do not run the roll call
  from here, because this machine has no roster or ledger to read.
- **Exit code 3** → a terminal could not be read, so the lookup is
  incomplete and Commander may well be running. Say so, and do not give a
  start command, because a second Commander would answer the same work. Ask
  the operator to run the roll call from Commander's terminal.
- **Two matches** → a naming fault. Report both addresses, and send to
  neither.

## Step 1: Load the Roster and Ledger

```bash
ROSTER=~/.claude/commander.json
LEDGER=$(jq -r '.ledger // "~/.claude/commander/ledger.md"' "$ROSTER")
LEDGER="${LEDGER/#\~/$HOME}"
jq -r '.agents[] | [.name, .machine, (.always_on|tostring), (.owns|join("; "))] | @tsv' "$ROSTER"
[ -f "$LEDGER" ] && cat "$LEDGER"
```

If the roster file is missing, stop and tell the operator to copy
`roster.example.json` from this plugin to `~/.claude/commander.json`.

## Step 2: List Live Sessions

Herdr is the session list. `hc ls --json` lists every terminal on this
machine and on the machines linked to it, with its address and status. Find
each roster agent's terminal by its Claude name with `find-session.sh`, as in
Step 0 and `/commander:dispatch` Step 2. Match the exact name. A session
name is its message address, so a near match (`globex-local` against
`Globex Local`) is a naming problem to report, not a match to assume.

Read each agent's state from its Herdr status:

| State         | Herdr shows                                                          |
| ------------- | -------------------------------------------------------------------- |
| **busy**      | `working`                                                            |
| **idle**      | `idle` or `done`                                                     |
| **needs you** | `blocked`: a prompt or a question is open in its terminal            |
| **missing**   | No terminal has the name. For `always_on: true`, this is a fault     |
| **unnamed?**  | No match, but a Claude terminal with no `--name` runs on its machine |

A machine that `hc ls` reports as not connected, or as `needs_login`, makes
every agent on it unknown, not missing. Say which machine.

Call `ListAgents` only for agents that do not run in Herdr, such as cloud
sessions, and for agents that Herdr does not find. A session that
`ListAgents` lists but Herdr does not is up outside Herdr; say so.

List Claude terminals that are not in the roster in one line at the end, with
their addresses, so the operator can name or close them. Do not message them.

## Step 3: Reconcile the Ledger

A row is open when its status is `queued`, `sent`, `working`, `blocked` or
`decision`. For each open row in `sent` or `working`:

- A reply in this conversation that starts with the handoff id moves it to
  `done`, `blocked` or `decision`. It arrives pasted through Herdr as a
  turn, or as a `<cross-session-message>` from the relay. Update the
  row and the date.
  Before a row moves to `done`, close the asks that handoff raised and
  the reply settles, with the reply's line as the note:
  `bun <skill-base-dir>/../../scripts/day/respond.ts answered --for <id> --answer "<line>"`.
  Exit code 3 means several asks match, and 4 that the answer closed
  nothing; see Step 1c of `/commander:nudge`.
  When the command fails with exit code 1, leave the row as it is and say
  so in the report, so the next roll call tries again.
- The agent is **missing** → mark the row `orphaned`. The work may be lost.
- The agent is **idle**, no reply, and it runs on this machine → the worker
  finished its turn without reporting. Say so; do not mark it done.
- The agent is on another machine → report the age of the handoff. No reply is
  not evidence of anything.

## Step 4: Report

One table, then open items. Keep it to one screen.

```markdown
| Agent        | State   | Open handoffs                                         | Oldest |
| ------------ | ------- | ----------------------------------------------------- | ------ |
| Acme         | busy    | H-0929-1 sent: release 2.4 to staging                 | 2 h    |
|              |         | H-0929-4 queued (worker busy): rotate the staging key | 20 min |
| Globex Local | missing | —                                                     | —      |
```

List every open row of an agent on its own line, with its id, status and
task, oldest first. A handoff that a worker missed then shows as a row that
stays `sent` while the worker reports other work done. Add an agent that is
not in the roster when it has open rows.

Then, only if non-empty:

- **Questions**: the open entries of the commander's question list, from
  `bun <skill-base-dir>/../../scripts/questions.ts show`, one line each with
  its id and who asked. Questions are read from the list, not from the
  task database.
- **Needs you**: rows in `blocked` or `decision`, with the worker's one line,
  agents whose Herdr status is `blocked`, and sessions outside Herdr that
  `ListAgents` shows in `requires_action`. Mark any the operator's phone has already
  been told about (a key in `~/.claude/commander/notify.json`), so the operator
  can tell a pushed item from a new one.
- **Faults**: always-on agents that are missing, orphaned handoffs, naming
  mismatches.

If a queue is building behind one busy agent, end with one line suggesting
`/commander:scale`.
