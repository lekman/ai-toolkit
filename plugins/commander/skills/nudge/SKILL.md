---
name: nudge
description: Find roster worker sessions that have been idle for 10 minutes or more while they still have work, and nudge each one once, with a back-off. Asks for a status on an unanswered handoff, or tells an idle worker with agreed dashboard work to run /planner:next. Also lists every roster session that Herdr shows as stopped at a dialog, reads the dialog, and pushes it to the operator's phone at once, without answering it. Escalates to the operator's phone through /commander:notify when a worker stays stuck, waits on approval, or a decision or question goes unanswered for the notify threshold. Meant to run on a loop. Use when the user says "/commander:nudge", "nudge idle workers", "who is stuck", or runs "/loop 10m /commander:nudge".
user-invocable: true
---

# Nudge

Workers sometimes stop with work still open, for example when a background
task dies. `ListAgents` shows whether a session is idle now, but not for how
long, so this skill keeps its own record and nudges a worker only once it has
been idle for 10 minutes or more.

Run it on a loop in the commander session:

```text
/loop 10m /commander:nudge  # every 10 minutes: nudge idle workers that still have work
```

The [README's daily routine](../../README.md#daily-routine) explains what one
tick does, why the interval is 10 minutes, and how to stop the loop.

## Step 1: Load State

```bash
ROSTER=~/.claude/commander.json
LEDGER=$(jq -r '.ledger // "~/.claude/commander/ledger.md"' "$ROSTER")
LEDGER="${LEDGER/#\~/$HOME}"
IDLE=~/.claude/commander/idle.json
[ -f "$IDLE" ] || echo '{}' > "$IDLE"
jq '.agents' "$ROSTER"
cat "$LEDGER"
cat "$IDLE"
```

Call `ListAgents`. Work only with sessions whose name is in the roster. Ignore
every other session.

`idle.json` holds one record per agent:

```json
{
  "Acme": {
    "idle_since": "2026-09-29T10:12:00Z",
    "last_nudge": "2026-09-29T10:32:00Z",
    "nudges": 1,
    "fingerprint": "H-0929-3 sent 2026-09-29 10:05",
    "reported": null,
    "state": "idle",
    "state_since": "2026-09-29T10:12:00Z"
  }
}
```

The `fingerprint` is the agent's open ledger rows (id, status and updated
time) joined into one string. When it changes, the worker has done something.

`state` is what `ListAgents` last showed for the agent, and `state_since` is
when that started. Step 5 measures escalation from it.

## Step 1a: Sessions Stopped at a Dialog

A session that waits at a permission dialog or a question does no work until
someone answers, and idle time does not show it. Herdr shows such a terminal
as `blocked`. List them first, on every tick:

```bash
bun <skill-base-dir>/../../scripts/blocked.ts
```

It prints a JSON array with one entry for each roster session whose terminal
is `blocked`: its roster `name`, its terminal `address`, the dialog's
`question`, and `lines`, the last lines of its screen.

Exit code 3 means Herdr or one terminal could not be read, so a blocked
session may be missing from the list. On such a tick, report it under
Step 4, push what was printed, send no nudge to any agent (skip Step 3),
and clear no `blocked` key. The next tick reads again.

For each entry:

1. Push it now. Do not wait for the notify threshold, because nothing
   else will move the session:

   ```bash
   $NOTIFY send --key "agent:<name>:blocked" --title "<name> is stopped at a dialog" \
     --message "<question>"
   ```

   The key sends once. Clear it when the script exited 0 and the session
   is no longer in the list
   (`$NOTIFY clear --prefix "agent:<name>:blocked"`), so the next dialog
   pushes again.

2. Report it once in Step 4 with the question, and set the record's
   `reported` to `blocked`. Create the record when the agent has none.
3. Skip Steps 2 and 3 for this agent on this tick. A message pasted into a
   terminal that shows a dialog can be read as the answer to it.

**Never answer the dialog.** Do not send keys or text to a blocked terminal.
A permission dialog is the operator's control over that session, and a
question in it is the operator's to answer. The operator answers in the
session, or adds a permission rule to that session's settings so it does not
ask again.

## Step 1b: Text Typed Into a Worker and Not Sent

The operator sometimes types an answer into a worker's input box and does
not send it. The worker then waits, and nothing else shows it. List these
sessions on every tick:

```bash
bun <skill-base-dir>/../../scripts/unsent.ts
```

It prints a JSON array with one entry for each roster session that waits
for a prompt and whose input box holds typed text: its roster `name`, its
terminal `address` and the `text`. The suggestion that Claude Code shows in
an empty box is not listed. The script takes about two seconds when any
box holds text, because it watches those terminals to read the text style.

Exit code 3 means Herdr or one terminal could not be read, so an entry may
be missing. On such a tick, report it under Step 4 with what was printed,
and send no nudge and no handoff to any agent (skip Step 3), because a
message could land in a box that holds text. The next tick reads again.

For each entry, tell the operator in the report under Step 4, with the
text, and ask in the commander session what the operator wants done with
it.

**Never send or clear the text.** Do not press Enter or any other key in
that terminal: the operator may still be writing. Send that worker
nothing while it is in the list, neither a nudge nor a handoff, because
Herdr pastes a message into the same box. When the operator wants the
text relayed, the operator clears the box first, and the commander sends
the handoff on a tick where the worker is no longer in the list.

## Step 1c: To-dos That Left a Worker's List

A to-do is not saved as a task any more, but earlier versions saved each
item of a worker's To do list as a task that waits on the operator. When
the worker's later To do list no longer holds the item, that task is
closed. The Stop hook does this when a list is written. Run the same check
on every tick, so a close that failed is tried again:

```bash
bun <skill-base-dir>/../../scripts/todo-tasks.ts sweep
```

It prints a JSON array with one entry for each task it closed: its `id`,
`title`, `clientId` and the `session` whose list dropped it. Report each
one in Step 4, and leave it out of the commander's own To do lists from
then on. The commander's own list closes nothing. Exit code 1 means the task database could not be read, and
exit code 3 that the check was not whole, with the reason on stderr. Say
so in Step 4 and go on; the next tick tries again.

The sweep closes only on that evidence. When a reply in this conversation
answers a handoff with `DONE`, or the operator's answer to an ask is
relayed to its worker, close the asks it settles in the same turn, with
the answer or the worker's line quoted as the note:

```bash
bun <skill-base-dir>/../../scripts/day/respond.ts answered --for <handoff id> --answer "<text>"
```

`--for` also takes a session's name or a task id. Without `--answer` it
lists the open asks and writes nothing. Exit code 3 means several asks
match: read `matches`, then give `--id` with the ones the text answers.
Exit code 4 means the answer closed nothing: read `open`, which lists the
open asks with their ids, handoffs and sessions, and run it again with
`--for` set to the right id. Do not report the ask as closed until a run
exits 0 with it in `closed`.
Use `--all` only when the worker's final reply ended with no To do list,
because an ask that the reply still lists is still open. Never close an
ask without an answer or a `DONE` to quote.

## Step 1d: The Question List

Run the commander's question check on every tick:

```bash
bun <skill-base-dir>/../../scripts/questions.ts check
```

It closes the entries whose task is done or dropped, or whose pull request
merged, and prints them under `settled`. Report each one in Step 4. Under
`due` are the entries open for a day or more that were not checked today:
check each against its work as `/commander:questions` says. The list, not
the task database, says what waits on the operator.

## Step 2: Decide per Agent

Go through the roster agents in roster order. When an agent's state differs
from the record's `state`, set `state` and `state_since` to now, and clear its
pushes so the new state can push once:

```bash
$NOTIFY clear --prefix "agent:<name>:"
```

`$NOTIFY` is `bun <skill-base-dir>/../../scripts/notify.ts`, the script from
`/commander:notify`. Removing a record also clears its pushes.

| `ListAgents` shows                    | Do                                                                                                                                                                                                                               |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Not listed                            | Remove its record. Missing sessions are `/commander:roll-call`'s job.                                                                                                                                                            |
| `busy`                                | Remove its record.                                                                                                                                                                                                               |
| `requires_action`                     | Never nudge. The agent is waiting on the operator. Report it once (Step 4) and set `reported` to `requires_action`, so the next tick stays quiet. Clear `reported` when the state changes. Step 5 pushes it after the threshold. |
| `idle`, no record                     | Create the record with `idle_since` set to now. Nothing else this tick.                                                                                                                                                          |
| `idle`, `idle_since` under 10 min ago | Nothing.                                                                                                                                                                                                                         |
| `idle`, 10 min or more                | Go to Step 3.                                                                                                                                                                                                                    |

## Step 3: Pick the Nudge

Compare the agent's current fingerprint with the one in its record. If it
changed, set `nudges` to 0 and `reported` to null, and store the new
fingerprint.

Then apply the back-off before anything else:

- `last_nudge` under 30 minutes ago → nothing this tick.
- `nudges` is 2 or more and the fingerprint has not changed → do not nudge
  again. Report the agent as stuck once (Step 4) and set `reported` to
  `stuck`.

Otherwise pick the first nudge that applies:

0. **Send a waiting handoff.** The agent has a row in `queued` with
   `Result` set to `worker busy`, and its Herdr status is now `idle` or
   `done`. Send its saved brief, `~/.claude/commander/briefs/<id>.md`, for
   the row with the lowest id, as `/commander:dispatch` Step 5 does. Then
   set the row to `sent` and delete the file. When the file is missing, send
   nothing and report the row under **Faults**: the brief was lost, and the
   operator decides whether to dispatch it again. Send one
   handoff per run, so each arrives as its own turn. This is a send, not a
   nudge, so leave `last_nudge` and `nudges` as they are.

1. **Status nudge.** The agent has ledger rows in `sent` with no reply. Send
   one message that asks for each of them, with the ids in id order:

   ```text
   H-0929-3 STATUS: reply DONE | BLOCKED, or say why it is not complete
   ```

   Rows in `blocked` get no status nudge, because they wait on someone else.
   Rows in `decision` and `queued` get none either. A `decision` waits on the
   operator, and a `queued` row has not been sent.

2. **Next-item nudge.** All of these hold:
   - the agent has no rows in `sent`, `decision` or `queued` (rows in
     `blocked` do not count);
   - its day-plan check for today is `done` (see `/commander:dispatch`
     Step 3);
   - its client has open items under today's heading on the dashboard, read
     as `/commander:plan-check` Step 1 does.

   Send the message below. `/planner:next` chooses its own item (it skips
   blocked items and takes admin and quick wins first), so the commander
   cannot predict the pick. The guard for serial work therefore goes in the
   message, where the worker sees what was picked. For an agent with no
   `serial` list, leave out the last sentence.

   ```text
   Commander nudge: you are idle with agreed work for <client> today. Run /planner:next. If it picks serial work (<the agent's serial list>), do not start it: send Commander '<client> DECISION: /planner:next picked <item>' and stop.
   ```

   Serial work goes out only through `/commander:dispatch`, so a worker must
   not start it from a nudge.

3. **Nothing applies** → no nudge. An idle agent with no work is fine.

Send through Herdr when the agent has one terminal (`hc send <address> "<message>"`, found as `/commander:dispatch` Step 2 does), and otherwise with `SendMessage` to the exact roster name. Set `last_nudge` to now and
add 1 to `nudges`. A nudge adds no ledger row, because it is not a handoff.

## Step 5: Escalate to the Phone

The operator is often away from the terminal. Push with `/commander:notify`
when a state has lasted the roster's `notify.threshold_minutes` (default 30).
Each key sends once per state, because the state change in Step 2 clears it.

| When                                                                     | Key                            | Title                                 |
| ------------------------------------------------------------------------ | ------------------------------ | ------------------------------------- |
| Herdr shows the terminal as `blocked` (Step 1a), with no wait            | `agent:<name>:blocked`         | `<name> is stopped at a dialog`       |
| `requires_action` since `state_since` for the threshold or more          | `agent:<name>:requires_action` | `<name> is waiting for your approval` |
| Reported `stuck`, and `last_nudge` was the threshold or more ago         | `agent:<name>:stuck`           | `<name> looks stuck`                  |
| `idle` with a `sent` row, and `last_nudge` was the threshold or more ago | `agent:<name>:no-reply`        | `<name> has not replied to <id>`      |
| A ledger row in `decision` whose `Updated` is the threshold or more ago  | `decision:<id>`                | `Decision waiting: <id>`              |

```bash
$NOTIFY send --key "agent:Acme:stuck" --title "Acme looks stuck" \
  --message "Nudged twice since 10:32 with no change. Check the session."
```

The message is one line: what is waiting and since when. For a `decision` row,
use the row's `Result` as the message, which is the worker's one-line
question.

Then run the backstop for questions the commander itself asked:

```bash
$NOTIFY due
```

A push that fails (exit 1 or 2) is reported in Step 4 with the script's
reason, so a missing credential is seen on the next tick, not discovered when
nobody was reached.

## Step 4: Write State and Report

Write `idle.json` back with every change from this tick.

Print one line per nudge or report, and nothing else:

```text
nudged Acme: H-0929-3 STATUS
nudged Globex: /planner:next
Admin needs you: waiting for approval (requires_action)
Globex is stopped at a dialog (t12): Do you want to create notes.md?
blocked list incomplete: could not read terminal t14
unsent text in Acme (t7): "yes, go with option two"
closed ask 01abc (Acme): no longer on its To do list
Acme stuck: nudged twice with no change since 10:32. Check the session.
pushed: Acme stuck
push failed: decision:H-0929-4 (PUSHOVER_USER_KEY not set)
```

If there is nothing to print, print `No nudges`. A loop tick runs many times
a day in the commander's context, so it stays this small.

## Constraints

- Nudge only roster agents, at most once per agent every 30 minutes.
- Never nudge an agent in `requires_action`.
- Never send or clear text that sits unsent in a worker's input box
  (Step 1b). Report it and ask the operator.
- Never send keys or text to a terminal that Herdr shows as `blocked`, and
  never answer its dialog.
- Never close an ask without evidence: the worker's later To do list, an
  answer to quote, or the worker's `DONE` (Step 1c).
- Do not change the roster. This skill writes `idle.json`, and changes the
  ledger only to mark a waiting handoff `sent` (its `Sent`, `Status` and
  `Updated`) after it sends it.
