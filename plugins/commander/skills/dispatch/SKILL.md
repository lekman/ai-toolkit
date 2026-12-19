---
name: dispatch
description: Hand a piece of work to the worker session that owns it, as a self-contained brief with a reply contract, and record it in the commander ledger. Use when the user says "/commander:dispatch <task>", "send this to Acme", "hand this off", "get Admin to do the timesheet", or picks an item from /planner:today to delegate.
user-invocable: true
---

# Dispatch

Send one task to one worker session. The message must let the worker start
without asking a question, and must tell it how to report back.

Dispatch only what the operator asked for, by naming the task or by choosing a
dashboard item. Do not delegate work on your own initiative.

## Step 1: Resolve the Owner

```bash
ROSTER=~/.claude/commander.json
jq '.agents' "$ROSTER"
jq -r '.out_of_scope_clients[]?' "$ROSTER"
```

Pick the agent in this order:

1. The operator named one → use it.
2. The task belongs to a client (dashboard group, repository, ticket key) → the
   agent whose `client` matches. If two match, prefer the one whose `owns`
   describes the task, then the `always_on` one.
3. Administration (timesheets, invoices, billing, expenses) → the agent that
   owns it in the roster.

If the client is in `out_of_scope_clients`, stop and say so. If nothing
matches, ask the operator which agent takes it, with up to four roster agents
as options, and hold the task until the answer arrives. Ask with
`AskUserQuestion`, which the operator answers in the terminal or from Atlas.

Work in an agent's `serial` list (for example deployments and releases) always
goes to that agent and is never split across sessions, because two sessions
applying to one environment race each other.

Work for several sessions is one handoff per session, each with its own id
and ledger row. Never ask a worker to pass a message on to another session:
the worker has to guess the session's name, and nothing confirms that the
message arrived.

### Step 1a: Check It Is Not Done Already

A request can arrive after the work has landed. Before you route a change to
a repository, list its pull requests merged in the last day and the ones
still open:

```bash
gh pr list --repo <owner/repo> --state merged --search "merged:>=$(date -v-1d +%F)" --limit 200 --json number,title,url
gh pr list --repo <owner/repo> --state open --limit 200 --json number,title,url,headRefName
```

- **A merged pull request does the work** → do not send. Tell the operator
  in one line, with its link.
- **An open pull request does it** → send nothing new. Add its link to the
  `Context` of any brief that touches the same work.
- **Neither** → continue.

## Step 2: Check the Owner Is Up

Herdr is the channel from agent to agent, because a paste into the
session's terminal arrives as a turn and needs no relay. Find the owner's
terminal by its Claude name, the `--name` it was started with:

```bash
$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts | sort -V | tail -1)/find-session.sh "<name>"
```

It prints one line per match, `<address><TAB><status>`, and reads the name
from the command each Claude terminal runs, or from the terminal title when
there is no `--name`. Never match on the Herdr space or tab. A session
started from another session's terminal lands in that session's space, so a
worker started from the commander's terminal shows as
`Commander / Commander` and would read as a second commander.

- **One terminal** → continue. Send through Herdr in Step 5.
- **Two or more** → a naming fault. Send through the relay in Step 5, and
  report the duplicate to the operator.
- **Exit code 3** → a terminal could not be read, so the lookup is
  incomplete. Send through the relay in Step 5.
- **None, or no Herdr** → call `ListAgents` and find the exact name. A listed
  session gets the message through the relay in Step 5.

If neither Herdr nor `ListAgents` finds the session:

- **Missing, `always_on: true`** → a fault. Tell the operator and give the
  start command as a To do item (Step 2a). Do not send.
- **Missing, `always_on: false`** → record the row as `queued` in the ledger
  and give the start command as a To do item. Send when it appears.

### Step 2a: Start Command

Start it in a Herdr terminal of its own, in its own space:

```bash
hc run [--on <machine>] --bg --keep --no-parent --outlive-parent --no-notify \
  --label "where=<space> / <name>" --cwd <cwd> \
  zsh -lc 'env -u CLAUDE_CODE_CHILD_SESSION CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false claude --name "<name>" --remote-control "<name>"'
```

- **To resume** a session, add `--resume <session id>` after the name.
- **`CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`** turns off the grey
  suggestion Claude Code puts in an empty prompt. A session that reads the
  worker's terminal cannot tell a suggestion from text a person typed.
- **`--no-parent`** keeps the worker out of the terminal it was started from.
  Without it, a worker that the commander starts gets the commander's
  terminal as its parent, lands in the commander's space, and ends when the
  commander's program ends.
- **The `where` label** names the worker's own space and tab, so `hc ls`
  shows where it belongs. `<space>` is the agent's `space` in the roster,
  then its `client`, then its name.
- **`--remote-control`** makes the session reachable from other machines.
  The name must match the roster exactly, because the name is the message
  address.

- **A permission rule for the memory folder.** A session writes its memory
  files under its Claude configuration folder, in
  `projects/<project>/memory/`. When the worker runs under a second
  configuration folder (`CLAUDE_CONFIG_DIR`) whose `projects` folder is a
  link to another folder, its first memory write stops at a permission
  dialog, and the session waits there until someone answers. Before starting
  such a worker, check that its settings allow those writes (see
  [Setup](../../README.md#setup), step 6). The rule is the operator's to
  add. The commander does not change a session's settings.

Give this command to the operator as a To do item, unless the operator asked
the commander to start or resume the session. Then run it, and check with
`find-session.sh` that the session is up.

## Step 3: Check the Day Plan

The first message a worker gets each day asks it to confirm the day plan. No
task goes to that worker until the operator has agreed the plan, because a
task sent against a stale plan can be done, moot or in the wrong order.

Find today's plan-check row for the agent in the ledger. Its `Id` starts with
`H-<MMDD>-` for today and its `Task` starts with `Day-plan check`. The ledger
is the only state, so a fresh commander reaches the same answer.

- **No plan-check row** → send the plan check first (Step 3a), then record the
  requested task as `queued` with `Result` set to `waits on <plan-check id>`.
- **Plan-check row not `done`** → the operator has not agreed the plan yet.
  Record the task as `queued`, `waits on <plan-check id>`. Do not send it.
- **Plan-check row `done`** → continue to Step 4.

If the operator says to send without the check (an urgent task, say), send it
and write `plan check skipped` in its `Result`. Only the operator can skip it.

### Step 3a: Plan-Check Brief

Take the next id for the plan check and the one after it for the queued task.
The brief is read-only. The worker reports and the operator decides.

```text
H-0929-1 from Commander: day-plan check before today's work

Goal: an agreed day plan for <client> before any task starts.
Context: first message to you today. Read today's dashboard items for <client>
  with /planner:today. Change nothing and start nothing.
Answer three questions:
  1. Which of today's items are done, moot or wrong?
  2. Is the priority order right? If not, give the order you propose.
  3. Should anything from Tomorrow, Future or Unscheduled come into today?
Constraints: read only. Tasks are held until the operator agrees the plan.
Done when: you have answered all three.

Reply with: hc send <commander terminal> "H-0929-1 DECISION: <n> changes proposed | no changes"
Then one line per proposed change. Do not send transcripts or logs.
Start now.
```

Record it with `Task` set to `Day-plan check: today's items, order, pull-ins
from later days`. The reply arrives as `decision`. Show it to the operator. A
row that stays in `decision` past the notify threshold is pushed to the
operator's phone by `/commander:nudge` Step 5.

### Step 3b: Release the Queue

When the operator agrees the plan, with or without changes:

1. Apply the agreed changes to the dashboard from this session, as
   `/commander:plan-check` Step 7 describes. Workers do not edit the
   dashboard, because several sessions writing it at once overwrite each
   other.
2. Set the plan-check row to `done`, with the agreed changes in `Result`.
3. Take the agent's rows that `wait on` it, in id order. Check each against
   the agreed plan. Ask the operator about a task that the plan made moot, and
   set it to `cancelled` if they drop it.
4. Send each remaining task through Steps 4 to 6 under its existing id. Start
   the first brief's `Context` with `Day plan agreed and applied: <one line>`,
   so the worker starts from the current dashboard.

## Step 4: Write the Brief

Allocate the next id: `H-<MMDD>-<n>`, where `n` counts today's rows in the
ledger. A queued task keeps the id it was given when it was queued. The first
line of the message is the only part the worker's operator sees without
expanding it, so it starts with the id, then the task.

```text
H-0929-1 from Commander: <task in one line>

Goal: <the outcome, not the steps>
Context: <what is already done, and the open or merged pull requests from Step 1a>
Links:
  - Read first: <the brief note, the ticket or the file the work starts from>
  - For reference: <anything to look up only when needed>
Data: <each file the work needs: its path where the worker runs, or the exact
  command that reads it; for private data, its shape only>
Constraints: <what not to touch; approvals needed; deadlines>
Done when: <an observable check: PR URL open and green, file exists, deploy recorded>

Reply with: hc send <commander terminal> "H-0929-1 DONE | BLOCKED | DECISION: <one line>"
Then links only (PRs, runs, notes). Do not send transcripts or logs.
Send DECISION when the choice is the operator's; do not guess.
Start now. | Wait for <operator>.
```

- **Start or wait.** The last line is `Start now.` or `Wait for <operator>.`
  and nothing else. A line such as "the operator will talk to you after
  this" leaves the worker to guess.
- **Links.** Mark each link `Read first` or `For reference`. Leave out
  `Links:` when there are none.
- **The reply address.** `<commander terminal>` is this session's own Herdr
  address, from `hc ls` (for example `server/t17`), so the worker does not
  guess it. Without Herdr, write `Reply with message_send to "Commander"`.
- **Data where the worker is.** A file on another machine goes in as the
  command that reads it there, such as
  `hc exec --on server sh -c 'cat "$HOME/.claude/commander/day.json"'`.
  Keep the remote command in single quotes, so `$HOME` is the home folder on
  that machine, which can differ from this one. Never write "ask me
  for a copy", because that costs a round trip.
- **Private data by its shape.** When the work needs the layout of a private
  file and not its figures (a finance report for a design task, say), give
  the command that prints its keys and types only. Then no agent opens the
  money data:

  ```bash
  $(ls -d ~/.claude/plugins/cache/*/commander/*/scripts | sort -V | tail -1)/shape.sh <file.json|file.md>
  ```

- **Task fields.** A brief that asks for a task that waits on someone gives
  the exact form. The CLI is `tasks add --client <id> --title "…" --day <date>
--waiting-on <who>`. With the MCP tool, `task_add` takes `blocked: true` and
  `blockedOn: {waitingFor: "<who>", since: "<date>"}`. The CLI writes the
  same two fields. There is no `waitingOn` field.
- Send text, not `@file` references. The receiver reads the message literally
  and an `@path` attaches nothing on its side.
- If the context runs past about 30 lines, write it as a vault note with
  `/wrap:handover` and put the note's path under `Read first`.
- Do not include secrets. A worker that needs a credential gets it through its
  own login, not from this message.

## Step 5: Send

Send each handoff as its own message, to the one session it is for. Never
put two handoffs in one message. Claude Code joins messages that arrive
while a session is working into one turn, so a second handoff sent to a busy
session can be read as part of the first, and missed.

**Through Herdr** (Step 2 found one terminal). Read the status again just
before you send, because a turn can start while you write the brief:

```bash
hc get <address> --json | jq -r '.status.state'
```

- **`idle`** → send only if it is still idle. Exit code 10 means the session
  started a turn and nothing was typed; treat it as `working`.

  ```bash
  hc send --if idle <address> "<the brief>"
  ```

- **`done`** (a finished turn nobody has looked at) → `--if` takes only
  `idle` or `working`, so send without it. A `done` session starts a turn
  only when something is typed into it.

  ```bash
  hc send <address> "<the brief>"
  ```

- **`working` or `blocked`** → do not send. Save the brief and record the
  row as `queued` with `Result` set to `worker busy`. `/commander:nudge`
  sends the saved brief once the session is idle. Send nothing else to that
  session in the meantime.

  ```bash
  mkdir -p ~/.claude/commander/briefs
  # Write the full brief, exactly as it would be sent:
  #   ~/.claude/commander/briefs/<id>.md
  ```

After a send, record the row as `sent` and delete its saved brief, if there
is one. Each task released from the queue (Step 3b) goes through the same
check.

**Through the relay** (no terminal, or two): call `SendMessage` with `to` set
to the exact roster name. When the session runs on another machine or
another Claude account, use the tasks server's `message_send` with the same
name.

- Set `notify_when_idle: true` when the agent's `machine` equals the roster's
  top-level `machine` (where the commander runs). The idle notice is how the
  commander learns that a local worker stopped without reporting.
- For a session on another machine, no delivery notice comes back. A
  successful send means it reached the session, not that the worker accepted
  it. A worker in a different permission mode holds the message for its
  operator's approval.

## Step 6: Record

Append a row to the ledger, creating the file with its header if missing. A
queued task that is now sent updates its own row (`Sent`, `Status`, `Updated`)
instead of adding one.

```markdown
# Commander ledger

| Id       | Agent | Task                   | Sent             | Status | Updated          | Result |
| -------- | ----- | ---------------------- | ---------------- | ------ | ---------------- | ------ |
| H-0929-1 | Acme  | Release 2.4 to staging | 2026-09-29 10:12 | sent   | 2026-09-29 10:12 |        |
```

Statuses: `queued`, `sent`, `done`, `blocked`, `decision`, `orphaned`,
`cancelled`. A `decision` row waits on the operator. `/commander:nudge` pushes
it to their phone once its `Updated` time is past the notify threshold, so keep
`Updated` as the time the decision arrived, and put the worker's one-line
question in `Result`. When a reply arrives, update `Status`, `Updated` and `Result`
(one line plus links). Remove `done` and `cancelled` rows older than seven
days, because the ledger tracks what is open, and the vault and GitHub keep the
history.

Report to the operator in one line: the id, the agent, and whether it was sent
or queued.
