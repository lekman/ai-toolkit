---
name: wrap
description: End the commander's day across every client in one run - complete and roll tasks in the task database from evidence, release claims of sessions that are gone, close the asks the operator has answered, ask active workers for timesheet lines and repo clean-up, ask every running agent to check its own tasks and asks, close answered ledger rows, write the commander handover and the month's work log, then report. "/commander:wrap dry" prints every write and message and changes nothing. Use only when the user asks for it - "/commander:wrap", "wrap up the day" or "end of day" in the commander session. Never start it on your own initiative.
user-invocable: true
---

# Wrap the Commander's Day

Close the working day for every client from the commander session. The
commander changes the task database, its own ledger and handover, and the
vault's work log. It changes nothing in a repository: workers do that in their
own repos when asked. `Dashboard.md` is never edited, because the task
database replaced it.

Run it only in the commander session. In any other session, stop and point
the user to `/wrap:day`.

## Dry Run

When the argument is `--dry-run` or `dry`, do every read in Steps 1 to 9 and
make no write and send no message. That means no task tool that changes an
item, no `SendMessage`, no `ask.ts` or `notify.ts` call, no edit to the
ledger, the handover or the work log, and no `report_status`. A question
for the operator is a row in the table, not a question sent.

Print one **Would do** table instead, in step order, with one row per write
or message:

```markdown
| Step | Action        | Target                     | Detail                                   |
| ---- | ------------- | -------------------------- | ---------------------------------------- |
| 2b   | close ask     | 01j… Approve the release   | Decision: "yes, release it" → complete   |
| 2b   | close ask     | 01j… Say when you are done | Duplicate of 01j…                        |
| 3    | complete      | 01j… Release 2.4           | acme/app#41 merged and released          |
| 3    | move          | 01j… Renew the certificate | 2026-09-29 → 2026-09-30                  |
| 3    | release claim | 01j… Fix the importer      | held by Globex Local, not running        |
| 3    | message       | Acme                       | asks it to finish or move 01j…           |
| 4    | message       | Acme                       | timesheet line for today                 |
| 5    | message       | Acme                       | prune merged branches and worktrees      |
| 5b   | message       | Acme                       | check its open tasks and asks            |
| 6    | ledger        | H-0929-2                   | sent → done                              |
| 6    | handover      | handovers/Commander.md     | 4 open items                             |
| 7    | work log      | 2026/September.md          | Tuesday 29 September: 2 clients, 7 lines |
```

Under the table, print the full text of each message, the handover and the
work-log entry, so the operator reads what a real run would send and write.
End with the Step 9 report, marked as a dry run.

## Step 1: Load the Roster, the Day and the Live Sessions

```bash
ROSTER=~/.claude/commander.json
LEDGER=$(jq -r '.ledger // "~/.claude/commander/ledger.md"' "$ROSTER")
LEDGER="${LEDGER/#\~/$HOME}"
COMMANDER=$(jq -r '.commander // "Commander"' "$ROSTER")
TODAY=$(date +%F)
case $(date +%u) in 5) ADD=3 ;; 6) ADD=2 ;; *) ADD=1 ;; esac
# The next working day: Monday after a Friday. BSD date first, then GNU date.
NEXT=$(date -v+${ADD}d +%F 2>/dev/null || date -d "+${ADD} day" +%F)
jq -r '.agents[] | [.name, .client, .machine, (.owns|join("; "))] | @tsv' "$ROSTER"
jq -r '.out_of_scope_clients[]?' "$ROSTER"
```

Call `client_list` for the client ids. Leave out every client in
`out_of_scope_clients`.

### Which Sessions Are Running

`ListAgents` does not list every session. A session in VS Code or the
desktop app, and a session on a machine this one has no link to, can hold a
claim and not be listed. So decide in this order, for each roster agent and
each claimer:

1. **Listed by `ListAgents`**, idle or busy → running.
2. **An open session file on this machine** with that name → running:

   ```bash
   bash "<skill-base-dir>/../restart/scripts/list-sessions.sh"
   ```

3. **An Atlas status** for it from `list_agents` that is not a plain idle
   left over from an earlier day, such as `running`, `waiting` or a note
   written today → running.
4. **None of the three, and it runs on this machine** by the roster → not
   running.
5. **None of the three, and it runs on another machine or is not in the
   roster** → unknown. Do not release its claim and do not edit its items.
   Ask the operator whether the session is still open, and name the claims
   it holds. Ask with `AskUserQuestion`.

### How to Reach a Session

Send through Herdr when the session has one terminal, as
`/commander:dispatch` Steps 2 and 5 describe. That covers a session busy at
the time: its handoff waits in the ledger as `queued` until it is idle.
Without a terminal, send with `SendMessage` when `ListAgents` lists the
session. Otherwise send through the tasks server, which reaches any machine
and account:

```bash
ASK="bun <skill-base-dir>/../../scripts/ask.ts"
$ASK message --to "<session name>" --text "<the same brief>" --client <client id>
```

The `message_send` tool does the same when the tasks tools are loaded.

The reply line in each brief below depends on the commander, not on the
route. When the commander runs in a Herdr terminal, the brief names that
terminal. When it does not, replace the `hc send` line with `Reply with
message_send to "<commander name>"`, on any route.

The ledger row is the same on every route. When the reply comes through the
tasks server, write `via tasks` in its `Result`, so a late reply is looked
for in the inbox (`$ASK inbox`).

## Step 2: Collect the Evidence

Collect all four before changing anything. Never complete or report from
memory of the conversation.

1. **Ledger.** Rows whose `Sent` or `Updated` starts with today's date.
2. **Task report.** What the task database recorded today, per client:

   ```bash
   tasks report --from today --format json
   ```

   Without the `tasks` command, read the same with `task_search` (all states)
   and `task_get`.

3. **Pull requests merged today.** One search across every organisation, then
   a client for each repository:

   ```bash
   gh search prs --author @me --merged-at "$TODAY" --limit 200 \
     --json repository,number,title,url
   jq -r '.clients | to_entries[] | [(.key | split("/") | last), .value] | @tsv' \
     ~/.claude/obsidian.json
   ```

   The search finds pull requests this GitHub account authored. Add the pull
   requests linked on the tasks in the report, whoever authored them, so work
   by a session on another account is counted when its task links it.

   A repository belongs to the client whose path in `obsidian.json` ends with
   its name. Failing that, it belongs to the client of the roster agent whose
   `cwd` ends with its name. Only the name is compared, so a name that two
   clients share cannot be placed this way. List a repository that matches
   no client, or more than one, as unplaced in the report, with its owner.
   Do not guess its client, and do not complete a task from it.

4. **Atlas.** When the `atlas` tools are loaded, `list_agents` gives each
   agent's status and note. A note that starts with `Done:` is a worker
   saying a piece of work is finished. When Atlas cannot be read, say so in
   the report and go on.

A roster worker was **active today** when it has a ledger row from today, a
log note or state change in the task report, a merged pull request in its
client's repositories, or a `Done:` status.

## Step 2b: Close Answered Asks

Questions now live on the commander's question list, and the evening page
reads them from there. In a dry run, run `questions.ts check --dry-run`,
list each entry it would settle as a Step 2b row, and run no `answer` or
`close`. Otherwise run `questions.ts check` first, and close each entry the
conversation answered with `questions.ts answer` or `close`, as
`/commander:questions` says. The rest of this step is for the to-do tasks
that earlier versions saved.

An ask is an open task that waits on the operator: it is blocked, and its
`blockedOn.waitingFor` names the `operator` in
`~/.claude/commander/day.json`. The operator often answers an ask in the
commander's chat, and the answer is passed on while the task stays open.
The evening page then lists asks that are already answered. Close them
here, before anything else changes the task database.

`wrap.ts` closes some asks by itself when it runs, and lists them as
`asksClosed` in its output: an ask that a merged pull request, a closed
issue or a logged decision answers, an older copy of another ask, and an
ask that only asks the operator to start the wrap, with the note
`Wrap ran <time>`. So an ask that names the pull request it waits for
closes itself when that pull request merges. This step is for the asks
only this conversation can answer.

Read every such task over all clients with `task_search` (`blocked: true`)
and `task_get`. For each one, look for the operator's answer in this
conversation and in the ledger's `Result` column.

- **Answered.** Write the answer on the task first, with `task_log` and a
  note that starts with `Decision:` and gives the operator's words. Then do
  what the answer says:
  - The ask is settled → `task_complete`.
  - The operator said no, or the ask no longer applies → `task_update`
    with `state: "dropped"`.
  - The operator named a later day → `task_update` with that
    `scheduledFor`. The task stays open.
- **The same ask under two ids or two clients.** Two sessions often raise
  one ask, and a session that works for two clients raises it under each.
  Keep the oldest. Complete each other one with the note
  `Duplicate of <id>`, and add `Also raised by <session>.` to the log of
  the one that stays, so the page still names every session that asked.
- **No answer found.** Leave the task as it is. Never close an ask because
  it is old, and never write a `Decision:` note from what the operator
  probably meant.

An ask that another running session has claimed is closed the same way. It
is the operator's answer that closes it, and the claim rule in Step 3
covers work items, not asks.

## Step 3: Bring the Task Database Up to Date

Read each client's open items with `task_search`, and each item in full with
`task_get` before changing it. Every write takes `by`, set to the commander's
session name.

Decide the claim first, for every item:

- **Claimed by a session that is running, other than the commander** → do not
  edit the item. If it is finished, or scheduled for today or earlier, send
  the claimer one message that lists its items and asks it to complete or
  move them and to release what it no longer works on. Use one message per
  claimer, not one per item.
- **Claimed by a session whose state is unknown** → leave the item and the
  claim as they are, and put it in the question to the operator (Step 1).
- **Claimed by a session that is not running** → check again first, as in
  Step 1, because a session may have started since. If the claimer is
  still not running, release the claim with `task_release` and `force: true`,
  then treat the item as unclaimed. The second look narrows the gap and does
  not close it: a session that starts in the moment between the look and the
  release still loses its claim.
- **Unclaimed, or claimed by the commander** → the two rules below apply.

Then, for the items the commander may edit:

- **Complete only with evidence.** The evidence is one of two things. Every
  linked pull request is merged and released. Or the worker said the work is
  done, in a ledger reply, a log note or an Atlas `Done:` status.

  A merge alone does not show a release, so show it per pull request and
  write what showed it in the completion note:
  - **A repository that publishes releases or deploys**: the release, tag or
    deploy run that contains the merge commit, for example
    a release from `gh release list -R <owner/repo>` whose tag contains
    the merge commit (`gh api repos/<owner/repo>/compare/<merge sha>...<tag>`
    reports `ahead` or `identical`), a green deploy run on the merge commit from
    `gh run list -R <owner/repo> --commit <sha>`, or the catalog version that
    names it.
  - **A repository with no release step**, such as documentation, notes or a
    site that publishes on merge: the merge is the release. Say so in the
    note.
  - **Neither can be shown** → the item stays open and is listed in the
    report as merged, release not shown.

  Before completing, link each pull request from Step 2 that belongs to the
  item, with `task_update` and the whole `pullRequests` list at the revision
  just read. Then call `task_complete`. An item with merged pull requests
  that waits on a release stays open; gh-events completes it when the
  release ships. If the server refuses the completion, for example because
  the item has no Details page, leave the item open and list it in the
  report. Do not write the page for a worker.

- **Move what is still open, with the script.** After the completions and
  the claim releases, run the day script. It moves each open item whose
  `scheduledFor` is today or earlier to its client's next working day, which
  is `$NEXT` unless there are days off, unless a session other
  than the commander has claimed it, and leaves unscheduled items and items
  scheduled later where they are. It never moves a research item
  (`kind: "research"`), because only the owner gives research a day. It also appends the day's row to the
  capacity log (tasks done, value points, effort, hours and meeting hours)
  and checks this morning's promise.

  ```bash
  DAY=$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts/day | sort -V | tail -1)
  bun "$DAY/wrap.ts" --no-share            # in a dry run: add --dry-run
  ```

  It prints one JSON object with what it moved, what it left as held and
  for whom, the capacity row and the promise's answer. In a dry run it moves
  nothing and writes its files to a temporary folder; put its `moved` list
  in the Would do table. Step 8 renders and shares the page, after the
  notes are in.

**Link only the pull requests that do the item's work.** A follow-up item is
often written from a pull request: a review point deferred from it, or a
fault it showed. Do not link that pull request to the follow-up. gh-events
moves an item through `approved`, `merged` and `done` from its linked pull
requests, so the follow-up would be marked merged, and later done, by work
that never touched it. Name the source pull request in the item's summary or
a log note.

A pull request merged today that no item links is not added as a new item
here. List it in the report under its client, so the operator sees work that
has no task.

## Step 4: Ask for Timesheet Lines

For each roster worker that was active today and is running, send one
message, as `/commander:dispatch` Steps 4 to 6 do and by the route in
Step 1 (How to Reach a Session): take
the next ledger id, send, and record the row.

```text
H-0929-7 from Commander: timesheet line for today

Goal: today's timesheet entry for <client>, from what you did, not an estimate of mine.
Context: end-of-day wrap. Use your own record of today: commits, pull requests, task log.
Constraints: read only. Do not log time yourself.
Done when: you have replied.

Reply with: hc send <commander terminal> "H-0929-7 DONE: <client> | <hours, in quarters> | <entry text, one line>"
Send one line per client if you worked for more than one.
Send H-0929-7 DECISION: <why> when you cannot give the hours.
Start now.
```

Set `Task` to `Timesheet line for <date>`. A worker that is not running gets
no message; list it in the report as not asked.

**Forward the lines.** When a reply arrives, in this run or a later one,
close its row and send the line as it came to the session that owns
administration in the roster (timesheets, invoices, billing), again as a
handoff with an id. That session logs the time. Send one message with every
line that has arrived, and a second one for lines that arrive later.

**Never supply hours yourself.** When a worker cannot give its hours, when no
worker was running for a client that has activity today, or when no roster
agent owns administration, ask the operator, with the client, the day and
what the evidence shows. Ask with `AskUserQuestion`. Do not
send an estimated line to the administration session.

Do not wait for replies. Go on with Step 5.

## Step 5: Ask Workers to Clean Their Repos

The commander never runs `git` in a client repository. Send each active,
running worker one handoff, and record it in the ledger:

```text
H-0929-8 from Commander: prune merged branches and stale worktrees

Goal: your repositories hold no merged branches and no worktrees for work that is finished.
Context: end-of-day wrap. Use /git:purge where the plugin is installed.
Constraints: only your own repositories. Skip anything with uncommitted or unpushed work, and report it.
Done when: each repository is pruned or its skipped items are listed.

Reply with: hc send <commander terminal> "H-0929-8 DONE | BLOCKED: <one line>"
Start now.
```

## Step 5b: Ask Every Agent to Check Its Open Tasks and Asks

Step 2b closes what the commander can see. Each agent knows more about its
own tasks: what it finished without a note, and which of its asks the
operator answered in its own session. Send one handoff to every roster
agent that is running. That includes an agent that was not active today,
and one that gets no timesheet or clean-up handoff. Record it in the
ledger with `Task` set to `Check open tasks and asks`.

```text
H-0929-9 from Commander: check your open tasks and your asks to <operator>

Goal: the task database shows only what is really open for you and for <operator> tonight.
Context: end-of-day wrap. Use the tasks tools: your claimed and open tasks, and every task you raised that waits on <operator>.
Do: complete each work task that is done, with the evidence in the note (pull request, run, file). Close an ask to <operator> only when <operator> answered it, with the answer in the note, or when it is a duplicate of one that stays open. An ask with no answer stays open, even when the work around it has moved on. Move what is still open to the day it can happen. Do not create new asks.
Constraints: only tasks you own or raised. Keep working on your current work; this is a check, not new work.
Done when: every such task is done, dropped, or open with a reason.

Reply with: hc send <commander terminal> "H-0929-9 DONE: <n> closed, <n> open | open asks: <ids, one line each>"
Start now.
```

The timesheet request, the clean-up request and this one are three
handoffs, because they are answered at different times. Send each as its
own message, with its own ledger row. When the worker is still busy with
an earlier one, the next waits as `queued` and `/commander:nudge` sends
it, so no two arrive in one turn.

## Step 6: Close the Ledger and Write the Handover

**Ledger.** For each open row (`sent`), a reply in this conversation with the
row's id moves it to `done`, `blocked` or `decision`, as `/commander:roll-call`
Step 3 describes. Update `Status`, `Updated` and `Result`. A row whose agent
is not running becomes `orphaned`. Do not close a row that has no reply.

**Handover.** Write `~/.claude/commander/handovers/$COMMANDER.md`, replacing
the old one. The next commander start reads it before anything else, so it
holds only what that start needs:

```markdown
# Commander handover, <day and time>

## First steps

1. Start the dash-events waiter again: the background loop on
   ~/.claude/commander/dash-events.log.
2. Run /commander:roll-call, then /planner:today and /commander:plan-check.

## Open items

- <ledger rows still open: id, agent, task, and what it waits on>
- <questions the operator has not answered, from pending.json>
- <claimers that were asked to finish or move items>
- <timesheet lines not yet received or not yet forwarded>

## Faults

- <always-on agents that are missing, orphaned rows, unplaced repositories>
```

Keep the first step even when nothing else is open. Leave out a section that
would be empty, except First steps. No secrets and no tokens in the file.

## Step 6b: Check the Memory Indexes

```bash
M=$(ls -d "<skill-base-dir>/../../../wrap/scripts" 2>/dev/null ||
  ls -d ~/.claude/plugins/cache/*/wrap/*/scripts 2>/dev/null | sort -V | tail -1)
[ -n "$M" ] && bun "$M/memory-check.ts"
```

The first path is the source tree, and the second is the newest installed
wrap plugin.

It lists near-duplicate entries, dead links and oversized indexes in every
project's memory on this machine, and changes nothing. Put its findings in
the Step 9 report. Skip the step when the wrap plugin is not installed.

## Step 7: Append the Day to the Work Log

Run the task report again after Step 3, so the log holds the day as it ended.
Without the `tasks` command, build the same from `task_search` (all states)
and `task_get`, as in Step 2:

```bash
tasks report --from today --format md
VAULT=$(jq -r .vault ~/.claude/obsidian.json)
LOG="$VAULT/Archive/Work Logs/$(date +%Y)/$(date +%B).md"
```

Write one entry for today into the month file, in the shape `/wrap:day` and
`/planner:archive` use:

- Create the file if it is missing, with the frontmatter and the
  `# Work Log: <Month> <Year>` heading that `/wrap:day` gives.
- The day heading is `#### <Weekday> <D> <Month>`. Days run newest first, so
  a new day goes directly under the file's top heading.
- Under it, one `**<Client>**` paragraph per client with activity, then one
  line per outcome: `- [x] <task title> ([#41](url))` for a completed task,
  and `- <task title>: <the last log note>` for work that went on.
- **One day, one entry.** When today's heading is already there, add to it.
  Merge each client's lines into its `**<Client>**` block, and add a block
  only for a client that has none.
- **Deduplicate on the line.** A line already in the day's entry is not
  written again, so a second run adds nothing.

Read the entry back after writing it, and count its lines against what was
there before plus what was new.

## Step 8: The Evening Page

The page has six tabs: Tasks (done, moved and held per client), Pull
requests (where every open pull request stands, per client, with stacks
drawn bottom first), Outcome (value closed and whether the morning's
promise was kept), Finance, Meetings and travel (today and the next working
day side by side, then trips), and Preparation. The script filled Tasks and
Outcome from the task database, Pull requests from `gh`, and the agenda
from the calendar feeds. Add the rest to the day's file,
`~/.claude/commander/days/<date>.json`:

- `wrap.summary`: one paragraph for the top of the page that sums up the
  day: the work closed against a usual day of this weekday (the capacity
  log), the value delivered, and the money in short when Admin sent it.
- `wrap.notes`: at most five sentences on what the numbers do not show,
  such as why a client's value is low today.
- `wrap.tomorrow`: what to prepare for the next working day, one sentence
  each, most important first.
- `wrap.promiseKept`: when the script's answer is `Unclear`, read the
  evidence and set `answer` to Yes, No or Partial and `evidence` to one
  line. The page shows this field.

Finance comes from the Admin session as a JSON file, at the path
`adminPack` in `~/.claude/commander/day.json`. When the `.json` is not
there, a note of the same name ending in `.md` is read, with the same JSON
in a `json` code block, because some vault syncs do not carry `.json`. The
page reads `tiles`, `movements`, `forecast.rows`, `bank`, `equity`,
`waterfalls`, `profitByMonth`, `bankByMonth`, `hoursByMonth`,
`expensesOwed` and `actions` as Admin's script writes them. The equity
release, its rows and the cash check come from Admin: the page draws the
waterfalls it is given and warns only when `equity.checkPassed` is false.
History charts show the last 13 months. Ask Admin for the pack in the Step 4
message. The page draws every chart from these numbers and shows no
screenshot. Without a pack, the tab says so.

The Tasks tab opens with **Waiting on you**: every open task that waits on
the `operator` named in `day.json`, over all clients, with its client, its
age in days and the sessions that raised it. The same ask from several
sessions is one row. Asks closed today show as done today. When the
operator says one is done, or you see the evidence, close it with
`tasks done <id>` before the render.

**Render after the Step 5b replies.** Each reply closes asks, so a page
rendered before them lists asks that are gone a minute later. When every
running agent has replied, close its row and render once. When some have
not, do not wait for them: render now, and run the same `render` command
again each time a reply arrives. Each render reads the waiting list from
the task database again, and changes no task. An ask closed since the last
render shows as done today, and a dropped one leaves the page. Each render
replaces the day's page, so its link stays the same and the operator
reloads the page they have open. The `latestUrl` the command prints always
opens the newest wrap page. Say in
the Step 9 report which of the two happened, and which agents had not
replied at the last render.

Then render, archive and open the page. A day has one wrap page, kept as
`<YYYY-MM-DD>-wrap` in the archive folder with the day's JSON beside it,
and a later render replaces it. The archive's index page lists only the
newest brief and the newest wrap. The run prints both links. Nothing in
the archive expires. The archive is outside the vault, because HTML does
not sync through Obsidian.

```bash
bun "$DAY/wrap.ts" render --date "$TODAY" --open    # in a dry run: skip this
```

On the page, never describe where the data came from, and never write a
sentence that restates what a section plainly holds. Keep only text that
adds a fact.

Give the operator the page's link and the index's link exactly as printed.

## Step 9: Report

End with this, kept to one screen:

```markdown
**<Client>**

- Achieved: <one bullet per outcome: merged pull request, completed task, decision>
- Tomorrow: <the items moved to the next working day, most important first>
```

One block per client with activity or with items moved. Then, only when not
empty, one line each for: asks closed in Step 2b with how many were
duplicates, pull requests with no task, completions the server refused,
workers that were not asked, and what could not be read. Add one line on
the page: rendered after every Step 5b reply, or rendered early and
rendered again, with the agents still to reply.

End the reply with one **To do** list of what waits on the operator: the
questions asked in Step 4, rows in `decision` or `blocked`, start commands
for always-on agents that are missing, and anything a worker reported as
skipped. Leave the list out when nothing waits.

Then call the Atlas `report_status` tool with status `idle`, a note that
starts with `Done: end-of-day wrap`, and the per-client report as the detail.

## Constraints

- Never run `git`, or edit a file, in a client repository.
- Never edit `Dashboard.md`.
- Never edit an item that a running session other than the commander has
  claimed.
- Never complete an item without the evidence in Step 3.
- Never close an ask without the operator's answer or a duplicate that
  stays open (Step 2b).
- Never send hours the commander estimated.
- Ask the operator with `AskUserQuestion`, which they answer in the terminal
  or from Atlas.
- A dry run changes nothing and sends nothing.
- Never put a secret, a token, an account number or patient data on the
  page. Money figures may show, because the page is on the tailnet only.
