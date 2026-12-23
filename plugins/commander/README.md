# Commander

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Run one long-lived Claude Code session as a commander. It plans the day with
`/planner:today`, hands work to other named sessions, and tracks what they
are doing. The commander does not do the work itself, so its context stays
small enough to live for days.

## How It Works

The commander reaches a worker through Herdr first. `hc send` pastes the
handoff into the worker's terminal, where it arrives as a turn of its own,
and the worker answers the same way. When a session has no Herdr terminal,
Claude Code's own messaging is the fallback: `ListAgents` lists the live
sessions by name and `SendMessage` delivers to a name, and the tasks server
relays to other machines and accounts. A session's name is its address, and
its Herdr tab carries the same name, so the roster, the session names, the
tab names and the handoff messages must all use the same exact names.

| Where the worker runs                | Reachable     | Commander learns it finished                            |
| ------------------------------------ | ------------- | ------------------------------------------------------- |
| Same machine as the commander        | Yes           | Idle notice (`notify_when_idle`) and the worker's reply |
| Another machine, with Remote Control | Yes           | Only the worker's reply                                 |
| Cloud session                        | Receives only | Cannot reply today; read its transcript                 |

A worker in a different permission mode from the commander holds incoming
messages for its operator's approval. Run workers in the mode you want them to
act in without you.

## Skills

- [roll-call](skills/roll-call/SKILL.md): who is up, busy or missing against
  the roster, and which handoffs are still open, read from Herdr. Run from
  any session, it finds Commander through Herdr and hands it the call.
- [dispatch](skills/dispatch/SKILL.md): send one task to its owner as a
  self-contained brief with an id and a reply contract, and record it in the
  ledger. The first dispatch to a worker each day sends a day-plan check
  instead, and holds the task until the operator agrees the plan.
- [plan-check](skills/plan-check/SKILL.md): send the day-plan check to every
  client on today's dashboard in one command. A later run reviews the replies,
  asks the operator to agree each plan, applies the agreed changes and
  releases the waiting tasks.
- [nudge](skills/nudge/SKILL.md): find roster workers idle for 10 minutes or
  more with work still open, and ask for a status or tell them to run
  `/planner:next`. Runs on a loop, with a back-off.
- [notify](skills/notify/SKILL.md): push to the operator's phone through
  Pushover, once per state, and push a question the operator has not answered
  even while the commander session is blocked on it.
- [scale](skills/scale/SKILL.md): recommend another session, with its start
  command, when queued work could run in parallel. It never starts one.
- [ask](skills/ask/SKILL.md): ask the owner through Atlas and keep working,
  message another agent on any machine or account, and read this session's
  messages. Its hooks run in every session, not only the commander's.
- [questions](skills/questions/SKILL.md): the commander's question list,
  one entry for each open question or confirmation for the operator,
  however many sessions ask it. The commander answers what is easy to undo
  or covered by a standing rule, asks the operator the rest, and each answer
  goes back to every session that asked. Questions are not tasks.
- [brief](skills/brief/SKILL.md): start the day with one page on the
  tailnet. Scripts read the task database, a capacity log and the calendars,
  say whether the day is overloaded against a usual day of that weekday,
  order the work with quick, valuable tasks first, propose what to move to
  which day, and draft a stand-up that stays a draft until the operator
  confirms it. It moves no task, shows no financial figure, and runs from
  launchd without a model. `scripts/day/morning.ts` makes the same plan and
  carries it out, for `/planner:morning` in the planner plugin. With `weeklyHours` set on a client, the load is
  the hours agreed for the week less what is logged and the standing
  meetings. `/commander:brief respond` then clears the open asks: a script
  closes those that a merge, a logged decision or an older copy answers,
  asks each agent once which of its own are answered, and gives the rest in
  order as questions. A day has one brief page and one wrap page, and a
  refresh replaces the page under the same address. The pages are kept in
  an archive that does not expire, and its index page on the tailnet lists
  the newest brief and the newest wrap. "Waiting on you" leaves out the
  asks of a client that is off, with one line that says how many are held
  and until when.
- [wrap](skills/wrap/SKILL.md): end the day for every client in one run.
  It completes tasks in the task database from evidence, moves open items
  scheduled for today or earlier to the next working day, and releases claims
  of sessions that are gone. It leaves an item that a running session has
  claimed alone and messages that session. It closes each ask the operator
  has answered, with the answer as a `Decision:` note, and each duplicate
  of an ask. It asks
  active workers for their timesheet line and to prune their own repos,
  asks every running agent to check its own open tasks and asks,
  closes answered ledger rows, and writes the commander handover and the
  month's work log. It changes nothing in a repository and never edits
  `Dashboard.md`. `/commander:wrap dry` prints every write and message and
  changes nothing. A script moves the open items, writes the
  day's row to the capacity log, checks the morning's promise and renders
  the evening page.
- [restart](skills/restart/SKILL.md): restart the sessions in Herdr terminals
  after a plugin or Claude Code update. Each one resumes in the same terminal
  and folder with its name and Remote Control. It keeps the sessions in this
  machine's keep list and stops the rest. `/commander:restart idle` restarts
  only the sessions that are not working. A session whose transcript is more
  than a day old is not restarted. A kept Commander restarts after the other
  sessions and before the session that runs the restart. Commander is never
  stopped. Any session hands the command to Commander, which restarts the
  sessions on its own machine and itself last. Only `upgrade` reaches the
  other machines Herdr links, before Commander's own machine.
  `/commander:restart upgrade` does the whole upgrade with no hand steps:
  it updates every marketplace and every installed plugin in its own scope,
  then restarts the idle sessions. A plugin whose install command changed is
  listed for a person to accept, never accepted for them.
  `/commander:restart upgrade desktop` also quits and reopens the Claude
  desktop apps, so their MCP servers load again. A session with a scheduled
  task or background command is skipped with the reason, because `/exit`
  would ask whether to stop that work.
  `/commander:restart fresh` replaces Commander with a new session in the
  same terminal that starts from its charter, its handover and the ledger,
  and not from the old conversation. It refuses while a ledger row would be
  lost. When the new session is not up after 90 seconds and the terminal
  is back at a shell, it resumes the old conversation. Otherwise the log
  gives the resume command for a person to run.
- [restore](skills/restore/SKILL.md): bring the sessions in Herdr terminals
  and Herdr's links to other machines back after this Mac restarts. A
  launchd job records the open sessions every few minutes; another runs at
  login, resumes each session in its terminal or a new tab in its space, asks
  the operator to unlock 1Password, and logs each machine in `needs_login`
  in again. `/commander:restore` shows the last list and the last restore,
  runs a dry run, and installs or removes the jobs.

The [commander agent](agents/commander.md) sets the session's role: plan,
delegate, watch, and do not do the work.

## Setup

1. Install the plugin: `/plugin install commander@ai-toolkit`.
2. Copy [roster.example.json](roster.example.json) to
   `~/.claude/commander.json` and edit the agents. The roster stays out of the
   repository because it names clients.
3. Copy [charter.template.md](charter.template.md) to a note of your own,
   fill it, and set the roster's `charter` key to its path, such as
   `~/Vault/Commander/Charter.md`. The charter holds the Commander's
   purpose, your rules in your own words and its start-up steps. Commander
   reads it first at every start, then the handover, then the ledger.
4. Start the commander:

   ```bash
   claude --agent commander:commander --name Commander
   ```

   To keep an existing conversation as the commander instead, give it the
   name `Commander` with `/rename` and resume it with `claude --resume`.

5. Start each worker with the name from the roster:

   ```bash
   cd ~/Repo/acme && claude --remote-control "Acme"
   ```

6. Allow memory writes for a worker that runs under a second configuration
   folder. Claude Code writes a session's memory files under
   `projects/<project>/memory/` in its configuration folder, and its
   [permissions page](https://code.claude.com/docs/en/permissions) lists
   auto memory files among the edits that need no approval. A worker
   started with `CLAUDE_CONFIG_DIR=~/.claude-second`, whose `projects`
   folder is a link into `~/.claude`, still stopped at "Do you want to
   create" on its first memory write, and waited there for hours. Add one
   rule for each of the two folders to `permissions.allow` in that worker's
   settings, with your own home folder in place of `/Users/you`:

   ```json
   {
     "permissions": {
       "allow": [
         "Edit(//Users/you/.claude-second/projects/*/memory/**)",
         "Edit(//Users/you/.claude/projects/*/memory/**)"
       ]
     }
   }
   ```

   An `Edit` rule covers writes too, and `//` starts a path at the root of
   the disk. Both rules are needed, because with a link Claude Code checks
   the path it was asked for and the path the link leads to. You add this
   yourself. The commander does not change a session's settings, and
   `/commander:nudge` reports a session stopped at a dialog but never
   answers it.

## Daily Routine

The commander session runs these, in this order:

```text
/planner:today              # the day's plan from the task database
/commander:plan-check       # send plan checks; run again to review replies
/loop 10m /commander:nudge  # every 10 minutes: nudge idle workers that still have work
```

### Reaching the Operator Away From the Terminal

In the terms of [Always-On Agents](../../practices/always-on/README.md), this
is the outbox.

A session stopped at a dialog is pushed at once, with the dialog's question.
Herdr shows its terminal as `blocked`, and the nudge loop reads that on every
tick. The commander never answers the dialog.

The commander also pushes to the operator's phone through
[`/commander:notify`](skills/notify/SKILL.md) when something waits on them for
the roster's `notify.threshold_minutes` (default 30):

- a worker waiting for approval (`requires_action`), stuck after two nudges,
  or silent on a handoff after its last nudge;
- a `decision` row in the ledger;
- a question the commander asked with `notify ask`.

Every session asks the operator through
[`/commander:ask`](skills/ask/SKILL.md), which returns at once, so the
session keeps working while it waits. `AskUserQuestion` is for a turn the
operator started in that session. See
[Questions and Messages Across Accounts](#questions-and-messages-across-accounts).
The commander can also ask with `notify ask`, with up to four choices in
`--options`. The question goes to `pending.json`, which the Atlas sidebar
shows under Waiting on you, and the answer returns as a dash request.

A question asked with `notify ask` also starts a detached timer, an
operating-system process outside the session, and is removed from
`pending.json` when the answer arrives. A timer that fires on an answered
question does nothing. The nudge loop pushes any question still pending past
the threshold as a backstop, for a timer lost to a restart.

The commander session needs `PUSHOVER_APP_TOKEN` and `PUSHOVER_USER_KEY` in
its environment. Quiet hours are off unless the roster sets them.

### The Nudge Loop

Each tick of the loop runs `/commander:nudge` once. It first lists the roster
sessions that are stopped at a dialog and pushes each one to your phone. Then
it checks which roster workers are idle, busy or waiting on you. A worker that has been idle for 10
minutes or more while it still has work gets one nudge. The nudge asks for a
status on an unanswered handoff, or tells the worker to run `/planner:next`
when it has agreed dashboard work and nothing open. A tick with nothing to do
prints `No nudges`.

- **Why 10 minutes.** `ListAgents` says whether a worker is idle now, not for
  how long. The skill records when it first saw a worker idle, so idle time is
  known only to within one interval. A nudge therefore lands 10 to 20 minutes
  after a worker stops. The scheduler delays each fire by an offset
  ([Jitter](https://code.claude.com/docs/en/scheduled-tasks#jitter)), but the
  offset comes from the task ID and is the same on every fire, so ticks stay
  10 minutes apart. A shorter interval nudges sooner but costs a tick in the
  commander's context each time.
- **Only while the session is open.** The loop fires between turns, waits
  while the commander is busy, and stops when the session exits. The docs say
  `claude --resume` or `--continue` restores it unless its seven days have
  passed
  ([Limitations](https://code.claude.com/docs/en/scheduled-tasks#limitations)),
  but the `CronCreate` tool in some versions describes its jobs as
  session-only. After a resume, check with `CronList` and start the loop again
  if it is missing. A fresh conversation never has it. A recurring loop also
  expires after seven days, so start it again at least once a week.
- **The plugin reminds the commander.** A `SessionStart` hook
  (`scripts/loop-reminder.ts`) runs when a session starts, resumes, is
  cleared or is compacted. In the session whose name is the roster's
  `commander`, it adds context that tells the commander to call `CronList`
  and to start the loop when it is missing. A hook cannot create a scheduled
  task, so the commander does that itself. Every other session gets nothing
  from this hook.
- **Stopping it.** Ask the commander to cancel the nudge loop, or list the
  scheduled tasks with `CronList` and remove it with `CronDelete <id>`. `Esc`
  does not stop a loop with a fixed interval; it only stops a loop that picks
  its own interval
  ([Stop a loop](https://code.claude.com/docs/en/scheduled-tasks#stop-a-loop)).

## Day-Plan Check

The first message to a worker each day asks it to check the day plan before
any work starts. The worker reads its dashboard items and answers three
questions:

1. Which of today's items are done, moot or wrong?
2. Is the priority order right?
3. Should anything from Tomorrow, Future or Unscheduled come into today?

It replies with `DECISION`, and the operator agrees the plan. Until then, the
tasks for that worker wait in the ledger as `queued`, each marked
`waits on <plan-check id>`. After the operator agrees, the commander applies
the agreed changes to the dashboard itself, then sends the tasks in id order.

The ledger is the only record of whether today's check happened, so a fresh
commander asks once, not twice.

## Handoff Format

Each handoff is one message, to one session, with its id first:

```text
H-0929-1 from Commander: <task in one line>

Goal: <the outcome>
Context: <what is already done, and related pull requests>
Links:
  - Read first: <where the work starts>
  - For reference: <look up only when needed>
Data: <each file as a path where the worker runs, or the command that reads it>
Constraints: <what not to touch>
Done when: <an observable check>

Reply with: hc send <commander terminal> "H-0929-1 DONE | BLOCKED | DECISION: <one line>"
Start now. | Wait for <operator>.
```

- **One per message.** Claude Code joins messages that arrive during a turn
  into one, so the commander sends a handoff only to a session that is idle.
  For a busy one, the handoff waits in the ledger as `queued`, its brief is
  saved in `~/.claude/commander/briefs/<id>.md`, and `/commander:nudge`
  sends it later.
- **No relays.** The commander sends to every session itself and keeps one
  ledger row per handoff. It never asks a worker to pass work on.
- **Found by name.** [scripts/find-session.sh](scripts/find-session.sh)
  finds a session's terminal by its Claude name (`--name`), not by its Herdr
  space. It reads the name from `claude` and from a launcher named
  `claude-<word>`, such as one that sets `CLAUDE_CONFIG_DIR` for a second
  account. A session started from another session's terminal lands in that
  session's space, so the space can name the wrong session. When the
  commander starts or resumes a worker, it uses `hc run --no-parent` with a
  `where` label for the worker's own space.
- **Not done already.** Before it routes a change to a repository, the
  commander checks that repository's pull requests merged in the last day,
  and the open ones.
- **Data where the worker is.** A file on another machine is given as the
  command that reads it there (`hc exec --on <machine> cat <path>`). For
  private data, the brief gives only its shape:
  [scripts/shape.sh](scripts/shape.sh) prints a JSON file's keys and types,
  with no values.
- **Start or wait.** The last line says whether the worker starts now or
  waits for the operator.

## Reply Contract

The worker replies to the terminal the brief names, with a first line of
`H-0929-1 DONE | BLOCKED | DECISION: <one line>`, then links. Without Herdr
it replies with `message_send` to `Commander`. No transcripts, because every
reply lands in the commander's context.

### To-dos Are Not Tasks

The task database holds work only. A To do item is a question or an act
for the operator, so it is not saved as a task. Earlier versions saved each
item as a task that waits on the operator, and those tasks still close by
the ways below.

When a reply passes the hook and ends with a To do list, the hook starts
[scripts/todo-tasks.ts](scripts/todo-tasks.ts) in the background. It keeps
the list as the session's last one and closes the session's earlier to-do
tasks that the list no longer holds. It adds no task.

- It is off until `~/.claude/commander/day.json` names an `operator`, and
  says so in its log. On a machine without one, the hub does it instead:
  the [event listener](#events-for-commander) hands it each waiting event's
  To do list, when the event carries its text.
  1. A client the item names. First a GitHub repository, as `owner/repo`
     or a github.com address. The repository's client comes from
     `repoClients` in `day.json` and the gh-events config, the same map the
     pull request tab uses, or is the client whose id or name equals the
     owner. Then a ticket key such as `PROJ-12`, whose prefix maps to a
     client in `ticketClients` in `day.json` or is a client's Jira
     `project` in the `planner` block of `~/.claude/obsidian.json`. Then a
     client's id or name as whole words, from the task database,
     `day.json`'s `clients` and obsidian.json.
  2. A roster agent the item names: that agent's client.
  3. The session's own client: the roster agent the session's name falls
     under, then the roster agent whose folder the session runs in. The
     commander works for every client, so its own client is `homeClientId`
     in `day.json`, else `default_client` in obsidian.json, and never the
     client of the folder it runs in.

  An item with no client is not recorded, and the log says so. A mapping
  to a client the task database does not have counts as no match.

- A to-do is recorded once. Before it adds one, it reads the client's open
  tasks that wait on the operator and skips the item when one is about the
  same thing (`sameSubject` in
  [scripts/day/waiting.ts](scripts/day/waiting.ts)). That is so when the two
  have the same text (lower case, one space between words, no emphasis
  marks, no "please" in front and no full stop at the end), when only the
  reason in brackets differs or a leading name such as `Acme:` that one of
  them lacks, or when they name the same pull request with its repository,
  the same ticket key or the same address, start with the same word (such
  as "approve") and name no pull request or ticket that tells them apart.
  A standard's name such as `UTF-8` is not a ticket key.
  A worker's ask and the commander's relay of it are so one task. The
  to-do updates the task instead. When another session raised it, it adds
  `Also raised by <session>.` to its log, once per session, and new words
  go on the log once as `Asked again by <session>: <words>`. Words that
  only look alike never file a to-do on another task.
- A new task carries every handoff id the reply names. A task that is
  already there gets only the handoff ids the to-do names in its own text,
  because the reply's other handoffs need not be about that ask.
- Two recorders can read a reply at the same moment, and then neither sees
  the other's task. After adding, the recorder reads the open asks again
  and drops the task it added when an older open one has the same text,
  with the note `Decision: same ask as <id>, which stays open.` When the
  database adds a task and gives no id back, the recorder takes its own
  newest task with that text as the one it added.
- Two to-dos are the same ask, for the wrap and the brief, when they name
  the same pull request, ticket key or address, when their titles share
  0.6 or more of their words after lower case, punctuation and stop words
  are taken out, or when they share a name (a person or a product) and one
  more word. Two different pull requests or ticket keys keep them apart,
  however alike the words are. The test is one function, `sameAsk` in
  [scripts/day/waiting.ts](scripts/day/waiting.ts). It groups rows on a
  page and writes nothing.
- The wrap and the brief group the open tasks with that test, and
  across clients when a pull request, ticket key or address matches. Each
  group is one row and counts once: the oldest title, its age, and every
  session that raised it. What blocks a worker comes first, then the
  oldest.
- Each task carries who raised it. Its summary names the session and the
  handoff ids the reply named, as `Handoff: H-0929-3.`, and the note of a
  second session reads `Also raised by <session> (handoff H-0929-4).`
- A task stays waiting until an answer or evidence closes it. Nothing
  closes it by a timer, and the wrap shows it as done today on the day it
  is closed. The wrap counts it as a question answered, in the day file's
  `wrap.answered`, once for each ask of a client, and never in `wrap.done`,
  the value points or XP. A dropped copy counts nowhere. It is closed in one of four ways.
  1. Commander records an answer or a worker's DONE with
     `bun scripts/day/respond.ts answered --for <id> --answer "<text>"`.
     `--for` takes a handoff id, a session's name or a task id. The answer
     becomes the task's note, as `Decision: <text>`. Without `--answer` the
     command lists the matching asks and writes nothing. When several asks
     match, it writes nothing and exits 3 until `--id` names the ones the
     answer covers, or `--all` says it covers each of them. When an answer
     closes nothing, because no open ask matches or none could be closed,
     it prints the open asks with their ids, handoffs and sessions, and
     exits 4.
  2. The session's later To do list no longer holds the item. The hook
     checks this each time a list is written, and `/commander:nudge` runs
     the same check with `bun scripts/todo-tasks.ts sweep`, from each
     session's last list in `~/.claude/commander/todo-last.json`. The note
     reads `Closed: no longer on <session>'s To do list.` A to-do that
     another worker also raised stays open, and a reply with no To do list
     closes nothing. A list holds an item when one of its items is about
     the same thing, as recording matches. The commander passes on asks
     from every worker, and one of its replies does not hold them all. So
     its own list closes an ask that it alone raised, and only when an
     answer is also recorded on it, a `Decision:` note since the ask began that does not
     only put it off. The note then reads
     `Closed: answered, and no longer on <session>'s To do list.` An ask it
     passed on still closes by the list of the worker that raised it.
  3. A session that sees the evidence closes it with `tasks done <id>`.
  4. The brief and the wrap check each open ask's evidence before they
     render (`settleAsks` in
     [scripts/day/close-asks.ts](scripts/day/close-asks.ts)), and write a
     note on each ask they change that names the evidence:
     - a linked pull request merged or an issue closed since the ask
       began, or a `Decision:` note since then: the ask is closed;
     - a copy with the same text as an older open ask: the copy is
       dropped;
     - every handoff the to-do carries is `cancelled` in the ledger: the
       to-do is dropped. A `done` row does not close it, because a worker
       that reports DONE can still leave an ask for the operator, and an
       ask that took in a copy stays, as the copy's handoff may be open;
     - its latest `Decision:` note, written since the ask began, says it
       waits on somebody else, such as
       `Decision: waits on Robin until the 5th`: it moves to that person
       with `tasks wait <id> --on <name>`, and leaves the operator's list.
       The wrap also closes the asks that only ask for the wrap. The brief
       lists what it settled as `asksClosed` in the day's file. With
       `--dry-run`, both list what they would settle and change no task.
- `TODO_TASKS=off` turns the check off for a session. What it closed, and
  why it skipped a reply, is in `~/.claude/commander/todo-tasks.log`.
- A switch adds TypeSafe's Jev as a second judge for ways 1 and 2.
  `"jev": { "on": true }` in `day.json` turns it on for the sweep (way 1)
  only. Way 2, which of several asks an answer settles, also needs
  `"answers": true`. Merging a new to-do into an open task never asks Jev. Jev returns the
  probability that the list still holds the ask, or that the answer settles
  it. At or above `yes` (0.7) or at or below `no` (0.3), Jev's answer
  stands. Between them, or when Jev was not asked, the text rule decides
  as before. Only the ask's text and the reply's text are sent, and only
  for the clients in `jev.clients` (default: `homeClientId`). A text that
  names a client from `day.json`, matches a line of `jev.termsFile`, or
  holds an email address or a long number is not sent. Before that check,
  each name in `jev.roles` is replaced by its role, such as "the reviewer",
  and the operator's name by "the operator". One sweep or one answer makes
  at most `jev.maxCalls` (10) calls, and none after one fails. After a
  failed call the sweep keeps every ask left in the run open; when the
  calls are used up, the rule decides the rest. A clear no
  from Jev on an ask the rule saw listed closes it and is noted in the log. The key is read from
  1Password with the service account's token in `jev.tokenFile`, in the
  same command as the call. `"on": false` turns it off again.
  `bun scripts/day/jev-trial.ts --cases <file>`
  scores both judges against cases whose answers a person has set.

### Pull Requests and the Calendar on the Day Pages

Both day pages have a **Pull requests** tab. The scripts read it from `gh`:
the operator's open pull requests, the reviews asked of them and what merged
on the day. Each open pull request gets one stage, by the first rule that
fits: draft; fix (a failed check or a merge conflict); approved; in review
(a reviewer is asked or a review is required); checks (still running); no
reviewer. A pull request whose base branch is another open pull request's
branch sits above it in a stack, and says which one below it holds it up.

- The wrap shows every open pull request per client, stacks bottom first.
- The brief shows what to do: the stack bottoms that hold up the most
  approved pull requests, what can merge now, and what needs a fix.

A repository's client comes from the
[gh-events](../../packages/gh-events/README.md) config
(`~/.config/gh-events/config.json`), when there is one, and from
`repoClients` in `day.json`, which wins. An owner with neither takes the
client whose id or name equals the owner's name, or is shown under its own
name. When the gh-events config names several GitHub accounts, each is read
with its own `gh` login. `COMMANDER_PRS=off` skips the reading.

A review asked of the operator by name counts in every repository. A review
asked of a team they are in counts only in the owners the gh-events config
lists for that account. Add `"reviews": "named"` to an owner there to leave
its team requests out as well. With no gh-events config, every review
request counts.

The meetings are drawn as a calendar column from 07:00 to 18:00. Meetings
that overlap sit side by side, with a clash line above the day. The wrap
shows today and the next working day. The brief shows the day ahead and its
free blocks. A calendar takes the colour of the client whose name it
carries: the client's `colour` in `day.json`, or one picked by its `rank`.

The meetings come from the ICS feeds in `~/.claude/calendars.json`, read
by planner's `ics-today.ts`, so a script can read them with no model and no
connector. To add a calendar, publish it as an ICS address and add
`{ "name": "<client name>", "url": "<address>" }` to that file:

- **Outlook (Microsoft 365)**: Outlook on the web, Settings, Calendar,
  Shared calendars, Publish a calendar. Pick the calendar and "Can view all
  details", publish, and copy the ICS link.
- **Google Calendar**: Settings, the calendar under "Settings for my
  calendars", Integrate calendar, "Secret address in iCal format".

Both addresses let anyone who has them read the calendar. Keep them in
`calendars.json` only, never in a repository or on a page.

### The Day File Is a Contract

Each day's brief, wrap and stand-up are stored in one file,
`~/.claude/commander/days/<date>.json`. The two pages are drawn from it, and
another tool may read it. Its shape is the contract in
[scripts/day/contract.ts](scripts/day/contract.ts), and
[scripts/day/day.schema.json](scripts/day/day.schema.json) is the same
contract as a JSON Schema.

- The file names the contract's version. The version goes up when a field is
  removed, renamed or changes its meaning. A new optional field does not
  change it, so a reader must accept fields it does not know.
- Four parts are private. Two hold money: the wrap's finance pack
  (`wrap.admin`) and the brief's account actions (`brief.adminActions`). The
  wrap's summary (`wrap.summary`) names the money in short, and `links`
  leads to the archived pages, which show all of it. The schema lists the
  four under `x-private`.
- Code at one version refuses a day file at another. It does not put its own
  version number on fields it may read wrongly.
- `bun scripts/day/export.ts --date <day>` prints a day without its private
  parts. A tool that asks for a day therefore gets no money and no link to it
  unless it adds `--private`.

The schema is made from the types by
[packages/day-report](../../packages/day-report/README.md), where a test
fails when the committed schema is out of date.

## Files

- `~/.claude/commander/decisions/questions.jsonl`: every question an agent
  asked and its answer, from the [question log](#the-question-log).
- `~/.claude/commander/todo-tasks.log`: what the to-do check closed,
  skipped or failed on.
- `~/.claude/commander.json`: the roster. Who exists, where they run, what
  they own, and which work is serial.
- The note at the roster's `charter` key: the Commander's purpose, the
  operator's rules and the start-up steps. It can live anywhere, such as an
  Obsidian vault.
- `~/.claude/commander/handovers/<commander>.md`: what was open when the
  last Commander stopped. `/commander:wrap` and `/commander:restart fresh`
  write it.
- `~/.claude/commander/ledger.md`: open handoffs. The commander reads it
  instead of its own memory, so a fresh commander can pick up from it.
- `~/.claude/commander/briefs/<id>.md`: the brief of a handoff that waits as
  `queued` for a busy worker. `/commander:nudge` sends it and deletes it.
- `~/.claude/commander/notify.json`, `pending.json` and `notify.log`: when each
  push key last sent, the questions waiting on the operator, and a log of
  pushes. No credentials.
- `~/.claude/commander/idle.json`: when `/commander:nudge` first saw each
  worker idle, and when it last nudged it. Safe to delete; the next tick
  starts again.
- `~/.claude/commander/restart.json`: the sessions `/commander:restart` keeps
  on this machine, as `{"keep": ["Acme", "Globex"]}`. The skill suggests a
  list and writes the file after the operator agrees.
- `~/.claude/commander/last-sessions.json`: the sessions open in Herdr
  terminals at the last snapshot, and `last-sessions.previous.json`, the list
  before a snapshot dropped sessions. `last-restore.md` and `.json`: what the
  last restore did. `bin/restore-run.sh`: the launcher the launchd jobs call.

## The Question List

The task database and the dashboard hold work only. A question or a
confirmation for the operator is one entry on the commander's list, kept by
[scripts/questions.ts](scripts/questions.ts) in
`~/.claude/commander/questions.json`, with `questions.md` beside it as a
page. Only the roster's commander writes it; every other command but `show`
refuses in another session, and says to send the question to the commander.

- **One entry per question.** A question that matches an open entry of the
  same client, by the same rules that match to-dos (`sameSubject` in
  [scripts/day/waiting.ts](scripts/day/waiting.ts)), joins it with its
  session as one more asker.
- **The commander answers or asks.** It answers what is easy to undo or a
  standing rule covers, and names the rule. It asks the operator the rest.
  An entry whose text names money, credentials, customers, production or a
  permanent change is the operator's alone, and an answer by the commander
  is refused.
- **An answer closes the entry** in the same step, and goes to every session
  that asked, through the tasks server. So does an entry that its work
  settles. `merge` folds a duplicate into the older entry, with its askers.
- **An entry closes by itself** when its task is done or dropped, or its
  pull request merged: `questions.ts check`, which `/commander:nudge` runs
  on each tick. It also lists the entries open for a day or more for the
  commander to check.
- **Work that waits says so on its own task.** An entry added with `--task`
  marks that task as waiting on the commander, and the mark comes off when
  the entry closes. `QUESTIONS_TASKS=off` leaves tasks alone.
- The brief's and the wrap's **Waiting on you** read the list, together with
  the to-do tasks that earlier versions saved until those close.

## A To Do List Says What Waits on the Owner

Herdr reports a finished turn as done whether or not it ended on something
for the owner. Atlas tells the two apart from the turn's ending, which
[SOUL.md](../../standards/SOUL.md) asks for: a **To do** heading with a
numbered list when something waits on the owner, and no closing line when
nothing does. Atlas reads a reply with no To do heading as asking nothing.

[scripts/closing.ts](scripts/closing.ts) is a `Stop` hook that holds agents
to it. When the last reply reads as an ask and does not end with a To do
list, it blocks the stop once and asks the agent to add the list. A reply
reads as an ask when its last line is a question, when one of its last
sentences names the owner's part (such as "needs your approval"), or when it
has a To do list that is not its ending. A Decide table may follow the list.
Every other reply stops as it is, so an ask in plain prose with none of
these signs passes the hook, and Atlas shows nothing for it.

A reply that ends with a To do list is sent back once when an item does not
say what stopped the agent. SOUL.md allows three reasons, written in
brackets in the item: `(identity)`, `(money)` or `(judgement)`. A few words
may follow, as in `(identity: only a code owner can approve)`. The hook
names the items without a reason and asks for the corrected list.

In the roster's commander session, a reply that ends with a To do list is
also sent back once when fewer questions were put to the owner than the
list has items since the owner's last message. A question counts when
`AskUserQuestion` shows it, or when the ask script's `ask` puts it through
Atlas, as it does for a card-only client. A turn longer than the 512 KB
the hook reads is let through. A turn that a loop tick or
another agent's message started counts as well. The reason asks the commander to put every item to the owner
with `AskUserQuestion`, so the owner clicks an answer and never types one:
up to four items in one call and more calls for the rest, the recommended
option first, and Done, Explain further and Not yet for an act only the
owner can take. An item the owner answered in their last message or in an
earlier question is not asked again. The hook knows the commander by the
session's name in `~/.claude/sessions`: the roster's `commander`, or that
name with a number after it, such as `Commander-2`. Other sessions are not
checked for this. When a reply has more than one problem, the one send-back
names them all.

- It runs only in a Herdr terminal, where `HC_TERMINAL_ID` is set.
- It asks once per stop: never while `stop_hook_active` is set.
- `CLOSING_CHECK=off` turns it off for a session.
- Without the reply in the hook's input, it reads the transcript twice, a
  quarter of a second apart, before it lets a reply through.
- It reads only the transcript's last 512 KB, and lets the stop through when
  the transcript cannot be read.

## The Question Log

[scripts/question-log.ts](scripts/question-log.ts) runs on `PreToolUse` and
`PostToolUse` for `AskUserQuestion`. It appends one record when an agent asks
and one when the answer comes back, to
`~/.claude/commander/decisions/questions.jsonl` (in the account folder). It
never answers, blocks or changes a question.

The records use the decision log's shape from
[Agent Channel and Steering: What We Tried](../../practices/factory/steering-what-we-tried.md):
an `id`, the time, the project (the session folder's name), the session,
`decided_by`, and the question in `input`. The answer record points at its
question with `answers`, and keeps the tool's response whole in `outcome`,
because the hooks reference does not document its shape. The two times give
how long the work waited on the operator.

- `QUESTION_LOG=off` turns it off; `QUESTION_LOG_FILE` writes somewhere else.
- The file holds the question text, which can be client text, so it stays on
  the machine. Never copy it into a repository or onto a shared page.
- Every failure is silent, and the question goes ahead.

## Share of Use per Model

[scripts/model-share.ts](scripts/model-share.ts) measures the experiment in
[Choose a Subagent's Model by Its Job](../../standards/SESSIONS.md#choose-a-subagents-model-by-its-job).
It reads the local transcripts of every `~/.claude*` account folder, or the
`--root` folders given, and prints the share of use per model family for
main sessions, reading subagents and writing subagents, weighted by the
list price of each kind of token.

```sh
bun scripts/model-share.ts --from 2026-12-15 --to 2026-12-22
```

- A subagent counts as writing when it calls `Edit`, `Write` or
  `NotebookEdit`, or runs a git or `gh` command that changes a repository.
  This is a heuristic, and it misses a change made inside a script.
- Each reply counts once, by its message id, on the day of its timestamp,
  across all transcripts. Account folders that link to one projects folder
  are read once. A forked subagent's copy of its parent's last reply stays
  with the parent.
- A workflow agent's transcript, under `subagents/workflows/`, counts as a
  subagent's.
- Prices come from Anthropic's pricing page and are written in the script
  with the date they were read. A model with no known price counts as zero.
- It prints counts and shares only, never transcript text, and says how many
  transcripts it could not read. `--json` gives each share as a percentage
  with its reply count.

## Events for Commander

A worker that asks a question or ends a turn that waits on the operator
tells Commander within seconds, on every machine, with no polling and no
model. [scripts/events.ts](scripts/events.ts) runs on three hooks:
`PreToolUse` for `AskUserQuestion`, `UserPromptSubmit` and `Stop`. It hands
the hook's input to a detached child and returns at once, so the session
never waits and a failure never stops it. The input goes through a file
that only the user can read and that is removed at once, because a pipe
closes when the hook exits, before the child has read it.

The child sorts the call by rule, with the rules in
[scripts/events-logic.ts](scripts/events-logic.ts):

| Call                                     | Kind       | Wakes Commander |
| ---------------------------------------- | ---------- | --------------- |
| A question                               | `question` | Yes, always     |
| A reply that names a handoff and BLOCKED | `blocked`  | Yes             |
| A reply that ends with a To do list      | `waiting`  | Yes             |
| A reply that names a handoff id          | `done`     | Yes             |
| Any other reply                          | `idle`     | No              |
| A new prompt                             | `resumed`  | No              |

`idle` and `resumed` exist so a display can clear a waiting state. The same
event is written once: a stop that another hook sends back ends again with
the same reply, and is skipped.

**Transport.** The child writes the event as JSON in the `commander.event`
label of the session's own Herdr terminal. Herdr carries labels to every
machine that links to this one, so a machine that cannot reach the tasks
server still reaches the hub. On the hub, `bun events.ts listen` follows
`hc events --json`, a stream, and for each new event of a kind that wakes
Commander sends one message to Commander's address through the tasks
server. Commander's inbox waiter wakes it. The listener also hands a
waiting event's To do list to `todo-tasks.ts` on the hub, whose `day.json`
names the operator, to close the earlier to-do tasks the list no longer
holds. An event older than an hour, seen when the stream
starts, is recorded and not sent. A send that fails stays pending,
and the listener tries it again at most once a minute, after the next line
from the stream. A session outside Herdr sends a waking
event to the tasks server itself, when it can reach it.

**The event.** Each label holds `v`, `id` (unique, so a later event
replaces an earlier one), `at` (ISO time), `kind`, `machine`, `session`,
`terminal`, `turn` (Herdr's turn count), `handoffs`, `items` (the number
of To do items) and `payload` (the question with its options, or the To
do list). The hub adds Herdr's `address` (`machine/tN`), `space`, `tab`
and `where` from the same labels change. The message to Commander starts
with `[commander-event]` and the event as JSON without its payload, then a
one-line summary, then the payload.

**Payload setting.** `<account folder>/commander/events.json` sets it per
machine:

```json
{ "payload": "kind" }
```

- `"full"` (the default) carries the text.
- `"kind"` carries the kind, the place, the handoff ids and the item count,
  and no text, so no client text reaches Herdr's labels or the tasks
  server. A client listed in `cardOnly` in `ask.json` gets the same on every
  machine.
- Other fields: `to` (Commander's address, default `commander`),
  `clientId` (the client the tasks server files the hub's messages under),
  `machine`, `handoffPattern`, `alertChange` and `alertIntervalSeconds`.

**Alerts.** A script such as a watchdog calls
`bun events.ts alert --source S --title T --message M [--value N]`. The
alert is keyed on its source, title and text with every number blanked, so
"10.5 GB" and "10.3 GB" are the same alert. It reaches Commander the first
time, then again only when its value (`--value`, or the first number in the
message) moves by `alertChange` (default 0.2, a fifth), or after
`alertIntervalSeconds` (default six hours). It prints what it did.

**The record.** Every event is one line in
`<account folder>/commander/decisions/events.jsonl`, in the decision log's
shape: `id`, `at`, `project`, `session`, `event` (`question`, `prompt`,
`stop` or `alert`), `decided_by: "hook"`, `class: null`, `rule`, `input`
(kind, machine, terminal, address, handoff ids, item count) and `outcome`
(written, sent, repeat, wakes nobody, from the commander itself, or why it
was not sent). A worker records what it wrote, and the hub records what it
sent. The hub sends nothing for the commander's own turns: a session whose
name is the roster's `commander`, or whose address is the one in `to`. Its
To do list still closes its earlier to-do tasks. Records hold no
question or reply text.

- `COMMANDER_EVENTS=off` turns it off for a session or a script.
- It needs `hc` and Bun on the machine, and runs only in a Herdr terminal
  unless the tasks server can be reached.

**Setup on the hub.** Two things must be in place, or no event reaches
Commander:

1. `<account folder>/commander/events.json` names the client that the
   tasks server files the hub's messages under. Without it every send ends
   as `not sent: no client id`.

   ```json
   { "clientId": "home" }
   ```

2. The listener runs all the time. Nothing in the plugin starts it. On
   macOS, save this as
   `~/Library/LaunchAgents/com.example.commander-events.plist`, with your
   own label, and load it with
   `launchctl bootstrap gui/$(id -u) <the file>`. It starts the newest
   installed version of the plugin, so run
   `launchctl kickstart -k gui/$(id -u)/com.example.commander-events`
   after a plugin update. A second configuration folder that links its
   `commander` folder to the first one needs no listener of its own.

   ```xml
   <?xml version="1.0" encoding="UTF-8"?>
   <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
   <plist version="1.0">
   <dict>
     <key>Label</key><string>com.example.commander-events</string>
     <key>ProgramArguments</key>
     <array>
       <string>/bin/zsh</string><string>-lc</string>
       <string>export PATH="$HOME/.bun/bin:$HOME/.local/bin:/opt/homebrew/bin:$PATH"; exec bun "$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts | sort -V | tail -1)/events.ts" listen</string>
     </array>
     <key>RunAtLoad</key><true/>
     <key>KeepAlive</key><true/>
     <key>StandardErrorPath</key><string>/tmp/commander-events.log</string>
   </dict>
   </plist>
   ```

To check the whole path, end a turn in a worker with a To do list and read
the last lines of `<account folder>/commander/decisions/events.jsonl` on
both machines. The worker's line ends with `written to the Herdr label`
and the hub's with `sent to Commander`. A line that holds only `failed`
gives the error that stopped the hook's child. `JSON Parse error` there
means the child could not read its input.

## Text Typed Into a Worker and Not Sent

The operator talks to Commander, and Commander talks to the workers. Text
that the operator typed into a worker's input box and did not send is
therefore a message nobody got. [scripts/unsent.ts](scripts/unsent.ts)
lists the roster sessions that wait for a prompt and hold such text, and
the nudge loop reports them on every tick (Step 1b of
[skills/nudge/SKILL.md](skills/nudge/SKILL.md)).

Claude Code shows its own suggestion for the next prompt in an empty input
box. On a plain screen it reads like typed text. Claude Code draws the
suggestion dim and typed text plain, so the script watches each such
terminal for two seconds with `hc attach --observe`, which gives the
styles and never types, and keeps only text that is not dim. It never
sends or clears the text.

## Questions and Messages Across Accounts

These hooks run in every session where the plugin is enabled, on every
Claude account and machine, not only in the commander and its roster. In the
terms of [Always-On Agents](../../practices/always-on/README.md), `deliver.ts`
is the reader of the event inbox.

| Hook                                     | Script                             | Does                                                                                        |
| ---------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------- |
| `SessionStart`                           | [deliver.ts](scripts/deliver.ts)   | Adds new messages for this session as context                                               |
| `UserPromptSubmit`                       | [deliver.ts](scripts/deliver.ts)   | The same, beside the prompt                                                                 |
| `Stop`                                   | [deliver.ts](scripts/deliver.ts)   | Blocks the stop with new messages as its reason, so the agent reads them and goes on        |
| `Stop`, background                       | `deliver.ts watch` (`asyncRewake`) | Waits while the session is idle, 55 minutes by default, and wakes it when a message arrives |
| `PreToolUse`, `UserPromptSubmit`, `Stop` | [events.ts](scripts/events.ts)     | Writes one [event for Commander](#events-for-commander) to the session's Herdr label        |

**Questions.** No hook answers or changes `AskUserQuestion`, so a session
asks the operator with the real dialog wherever it runs. The
[question log](#the-question-log) only records it. A question asked with the
[ask](skills/ask/SKILL.md) skill does not stop the session. The owner
answers it in Atlas. Atlas closes the question on its first answer and
sends the answer to the session as a message through the tasks server,
which every machine and account reaches. The delivery hooks show it and
mark it delivered, and Atlas reads that back.

**Addresses.** A session goes by the name the owner gave it, in the tasks
server's form ("Ops Portal" is `ops-portal`), and always also by `session-`
and the first eight characters of its id. A session with only an automatic
title goes by the id form. Names must be unique across machines and
accounts, as roster names already are.

**Accounts.** The hooks read the session records in `CLAUDE_CONFIG_DIR`
(default `~/.claude`), so a session under a second account folder is found.
The account is the folder's name without `.claude-`.

**Fails open.** No tasks server means no messages this time.

### Instructions From a Folder

A supervisor that can only write files, such as a chat session with access
to one synced folder, gives a session numbered instructions through that
folder. Name the folder and the session in `ask.json`, on the machine where
the session runs:

```json
{
  "instructions": [{ "folder": "~/notes/acme/agent", "session": "Builder" }]
}
```

Each file in the folder has one writer:

| File                 | Writer         | Holds                                                             |
| -------------------- | -------------- | ----------------------------------------------------------------- |
| `instructions.jsonl` | The supervisor | One instruction a line, appended, with its number in `n`          |
| `agent.json`         | The agent      | The highest entry it has read, in `read_to`                       |
| `delivery.json`      | These hooks    | The last delivery: the unread entries, wakes, errors and the time |

```json
{ "n": 39, "at": "2026-12-11", "authority": "operator", "body": "…" }
```

An entry is unread while its number is above `read_to`. The same hooks
deliver it, with or without the tasks server:

- **At a stop**, the hook blocks once for each new top entry.
- **While the session is idle**, the watcher wakes it for a new top entry at
  its next check. While the entry stays unread it wakes the session again
  after 5 minutes, then 10, 20 and 40, then every hour, up to 8 times for one
  top entry.
- **At a session start and at each prompt**, unread entries are added as
  context.

The notice gives the entry numbers and the folder, and never an
instruction's text. Read `delivery.json` to see that delivery works. Its
`error` names a missing file or a line that cannot be read, and an old `at`
means the hooks do not run for that session, for example because its name
differs from the one in `ask.json`.

The watcher ends after 55 minutes idle, at the time in `watching_until`. An
entry that arrives later waits for the session's next start, prompt or stop.

### Configuration

Atlas's address is `ATLAS_MCP_URL` (or `atlasUrl` below, or the `env` block
of `settings.json`), and its machine token is the Keychain item
`atlas-token` (or `ATLAS_TOKEN`), as the Atlas plugin uses. An address on
localhost needs no token. The tasks server is `TASKS_MCP_URL` and the
Keychain item `tasks-mcp-token` (or `TASKS_MCP_TOKEN`), as the
[tasks plugin](../tasks/README.md) sets up.

`ask.json` in the account folder, else `~/.claude/ask.json`, holds the rest.
Every field is optional, and the file stays out of this repository because
it names clients:

```json
{
  "watch": true,
  "client": "home-client-id",
  "clients": { "/path/to/client/repositories": "client-id" },
  "cardOnly": ["client-id"],
  "askIn": { "client-id": "as a comment on the task's ticket" },
  "links": { "client-id": "https://tracker.example/browse/{task}" }
}
```

- **The watcher** is off with `ASK_WATCH=off` in the session's environment,
  or `"watch": false`.
- **The client** comes from `clients` (the longest folder prefix), then the
  folders in `~/.claude/obsidian.json`, then `client`, then the dashboard's
  default client. Atlas files a question with none under its home client.
- **A card-only client** keeps its questions inside its own tools, so its
  sessions ask with the ask skill and not `AskUserQuestion`. A
  question asked with the ask skill sends Atlas a fixed title, the task the
  session claimed last and a link made from `links`, and never the question.
  The skill tells the agent to write the question as `askIn` says. The owner answers there and
  closes the card in Atlas, and the session is told where to read the
  answer.
