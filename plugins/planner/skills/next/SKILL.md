---
name: next
description: Pick the next task for the active client and start it, with no discussion. Resolves the client from the working directory or from a partial-name argument, chooses by the dashboard's own ordering, claims the item, and either hands to /planner:execute or refines its plan until it is executable. Pass "confirm", "ask" or "dry-run" to be told the choice and the reasoning instead of it starting. Research items are never picked unless "research" is passed. Use when the user says "/planner:next", "what next", or "start the next task".
argument-hint: [client-filter] [research] [confirm|ask|dry-run]
allowed-tools: Bash, Read, Edit, Skill, AskUserQuestion, mcp__plugin_tasks_tasks__client_list, mcp__plugin_tasks_tasks__task_search, mcp__plugin_tasks_tasks__task_get, mcp__plugin_tasks_tasks__task_claim, mcp__plugin_tasks_tasks__task_log, mcp__plugin_tasks_tasks__task_complete
user-invocable: true
---

# Next Task

Answer "what do I work on now" and **begin it**, in one command, with as little
conversation as the situation allows. This is a high-frequency command: every
line it prints is a line the operator reads several times a day, so it prints
almost nothing by default.

## Operating Principle: The Dashboard Already Holds the Answer

Priority is **not inferred here**. The operator maintains it by hand, and the
rule is recorded:

> Within a client block, open tasks run most-important first — order is the
> priority signal.

So the default choice is the **first open item in the client's group**. This
skill re-orders for exactly two reasons (Step 4), and otherwise reads position
as intent. Anything cleverer fights the ordering the operator maintains, and
makes two consecutive runs disagree for reasons they cannot see.

Related: the colour markers on some items (🔴 🟡 🟢 ⚪) are **defect severity,
not priority**. Most items carry none. Never rank by them.

## Step 1: Parse the Argument

One optional argument, plus optional mode words. They may appear together
(`/planner:next Glob confirm`, `/planner:next research dry-run`).

- **`confirm`, `ask`, `dry-run`** — all three mean the same thing: **explain
  mode**. Report the choice and the reasoning, change nothing, start nothing.
- **`research`** — pick from research items instead of the day's work.
  Without it, research is never picked, because it is open-ended and waits
  until the operator asks for it. With it and no client filter, search every
  client, because research usually sits under the owner's own company
  client rather than the client of the working directory.
- **Anything else** — a **client filter**: a case-insensitive partial match
  against the client names in `~/.claude/obsidian.json#clients`
  (`Glob` → `Globex`). A filter is an explicit statement of intent and
  overrides the working directory.

Resolution rules for the filter:

- **One match** → that client.
- **No match** → say so and stop. Never silently fall back to the working
  directory: the operator named a client, and running someone else's work
  instead is worse than doing nothing.
- **More than one match** → ask which, via `AskUserQuestion`. This is the one
  place the low-chat rule yields, because a wrong guess starts the wrong work.

With no filter, resolve the client from the working directory exactly as
`/obsidian:dashboard` does: longest path prefix in `clients`, falling back to
`default_client`.

## Step 1b: Clients in the Task Database

A client has moved when its group in `Dashboard.md` holds the line `Moved to the tasks database` ([the dashboard structure](../../../obsidian/rules/dashboard-structure.md#clients-in-the-task-database)). Its items then live in the task database, and the `tasks` MCP tools (from the tasks plugin) change them. Find the client's id with `client_list`, matching its name case-insensitively. Every write takes `by`: your session name, as other sessions address you. The dashboard guard refuses an item written under a moved client, so never fall back to `Dashboard.md` for one. If this session has no `tasks` MCP tools loaded (a session started before the plugin was installed or updated), run the same operations with the `tasks` command from Bash instead: `tasks --help` lists them, and `--by` takes your session name. If `tasks` is not found, install it once with `python3 ~/.claude/plugins/cache/ai-toolkit/tasks/*/scripts/tasks install`.

For a moved client, Steps 2 to 6 read and claim from the database instead:

- **Read**: `task_search` with the `clientId`, `unclaimed: true`,
  `kinds: ["work", "admin"]`, and `scheduledTo` the resolved day, so overdue
  items count too. If that returns nothing, search without `scheduledTo`
  for unscheduled work, still with the same `kinds`. The search returns
  items in computed priority order (business value against effort, raised
  by urgency); that order replaces file order.
- **Research mode** (`research` given): `task_search` with
  `kinds: ["research"]`, `unclaimed: true` and `blocked: false`, with the
  `clientId` only when a client filter was given, and no `scheduledTo`.
  Take the first item. Nothing found → say `no open research` and stop.
- **Choose**: skip items with `blocked: true` and report them. Take
  `kind: "admin"` items first, then the rest in search order. Do not reorder by
  your own judgement; if the order looks wrong, the item's value or effort is
  wrong, so say that instead.
- **Claim**: `task_claim` with `by` and the `id`. A claim held by another
  session is refused; take the next item. This replaces the `🔄` marker, and
  no dashboard write is needed.
- **Start**: Step 7 as written. `task_get` the item for its summary and
  `detailsId`, which plays the part of the `[Details]` link. Record progress
  with `task_log`, and finish with `task_complete`.

Explain mode (Step 5) stops before the claim, as it does for the dashboard.

## Step 2: Resolve the Day

Follow [Finding Today](../../../obsidian/rules/dashboard-structure.md#finding-today) in the dashboard structure, including the
weekend fall-forward to Monday and the promotion of a day found only inside the
collapsed `> [!note]- Tomorrow` or `> [!note]- Future` callouts. Reuse those rules rather than
restating them; a day this skill cannot see is a task it will not pick.

Run the [dashboard write protocol](../../../obsidian/rules/dashboard-write.md) before any edit: it refuses on
an iCloud conflict copy and snapshots the file first, so a later difference
can be attributed rather than guessed at. A non-zero exit stops the skill.

## Step 3: Read the Client's Group

Extract the client's `#### **<Client>**` group under the day's heading and take
its open `- [ ]` items **in file order**. Order is the priority signal, so the
order they are read in is the order they are considered.

If the client has no group under the day, or the group has no open items, say
so in one line and stop. "All done" is a valid answer and needs no ceremony.

## Step 4: Choose

Walk the items in order. Skip two kinds of line, and report what was skipped
and why; never silently pass over work.

- Items tagged `🚧`, which the operator writes on work that waits on someone
  else or on a decision that is not theirs to make right now.
- **Calendar entries**: lines that start with `📅 HH:MM–HH:MM`, such as
  `- [ ] 📅 13:30–14:00 **Daily sync**`. Earlier versions of `/planner:today`
  wrote them for the day's meetings, and the operator still writes some. They are meetings, not work, and they have no
  `[Details]` link, so without this rule they would count as quick wins below
  and win. A `📅` followed by a date (`📅 2026-10-02`) is a deadline on real
  work, not a calendar entry, and is not skipped.

Blocked is read from the tag only, for the same reason admin is (below): a
command that runs several times a day cannot decide from prose whether "await
the partner's schema" is still true, and a wrong read either burns the morning
on something unstartable or skips work that is ready.

Among the rest, two classes jump the queue, in this order:

1. **Admin jobs**, tagged `🧾` or `#admin` by the operator. These clear fast and
   clearing them first is the point: a morning spent on admin is a morning not
   spent on the work that needs a whole head. Take them in dashboard order.
2. **Quick wins**: an item with **no `[Details]` link**. The dashboard content
   rule is that every entry ends with a Details link and the explanation lives
   there, _"skip the details page only when the title alone is obvious"_ — so an
   item without one is, by the operator's own convention, small enough to need
   no plan. Take these in dashboard order.
3. **Everything else**, in dashboard order. The first one wins.

Admin is detected only by its tag, and so is blocked. Do **not** infer "this
looks administrative" or "this sounds blocked" from the item text: across a
hundred-odd items that guess decides the operator's morning, and it will
disagree with itself between sessions. An untagged item is available work.

## Step 5: Explain Mode Stops Here

In `confirm` / `ask` / `dry-run`, report and stop — no claim, no start:

```text
next (Globex, Monday 24 August): 🧾 Submit the August timesheet
why:  admin job, jumps the queue; 3 items ahead of it are project work
plan: none attached — small enough that the title is the plan
also: skipped "Await the partner's schema" (blocked on their reply)
```

Four lines at most: the pick, why it beat the others, the state of its plan,
and anything skipped. No options, no follow-up question.

## Step 6: Claim It

Before doing any work, mark the chosen item in place:

```markdown
- [ ] 🔄 **Submit the August timesheet** …
```

Several agents share one `Dashboard.md` and the last writer wins with no
conflict copy, so an unclaimed task is one two sessions pick at the same
moment. Claim first, work second.

Re-read the item's line immediately after writing and confirm the claim is
there. If it is not, another session wrote over it: **start again from Step 3**,
because that session has probably taken this task. Do this at most twice,
then report that the dashboard keeps changing under you.

Leave the claim in place while the work runs. `/obsidian:tick` and
`/wrap:day` clear it when the item is finished; an abandoned claim is a visible
loose end, which is the point.

## Step 7: Start

Branch on what the item carries:

- **A `[Details]` link whose plan has an approved `## Test Plan`** → invoke
  [`/planner:execute`](../execute/SKILL.md) on it. That skill owns autonomous
  execution and will not run against an unapproved Definition of Done.
- **A `[Details]` link with no approved Test Plan** → **refine the plan until
  it is executable**: fill in the scope, acceptance criteria, and Test Plan as
  [`/planner:goal`](../goal/SKILL.md) defines them. Then **stop** and print one
  line saying the plan is ready and needs approval. Approving a Definition of
  Done is the operator's, and executing against one they have not seen defeats
  the gate.
- **No `[Details]` link** (a quick win) → do the work directly. It carries no
  plan because it needs none.

## Step 8: Report

Default mode prints **one line**, after the work is under way or done:

```text
started: 🧾 Submit the August timesheet (Globex) — no plan needed
```

or

```text
ready: RAG Mini server plan now has a Test Plan — approve to execute
```

Nothing else. No preamble, no summary of what the dashboard contains, no
restatement of the reasoning. The operator asked for the next task, not a
report on the deliberation. Reasoning is what explain mode is for.

## Constraints

- **Never start work for a client the operator did not choose.** A filter that
  matches nothing stops the command.
- **Never execute against an unapproved Test Plan.** Refine and stop instead.
- **Never re-order beyond Step 4's two exceptions**, and never rank by the
  colour markers.
- **Never edit an item's prose** while claiming it. Add the claim marker; leave
  every word the operator wrote.
- **Never pick a `🚧` item** to have something to do. Report the block.
- **Never pick a `📅 HH:MM–HH:MM` calendar entry.** It is a meeting. Report it
  as skipped, like a blocked item.
- **Never pick a research item unless the operator passed `research`.**
  Research lives only in the task database. With a client filter that
  names a client still on `Dashboard.md`, `research` says `research items
live in the task database` and stops. Without a filter, it searches every
  client in the database, as Step 1 says, whatever the working directory.
- **Never add, move or remove a tag.** `🧾` and `🚧` are the operator's;
  `/obsidian:add` writes them. This skill reads them and writes only the `🔄`
  claim.
- Touch only `## Focus`. Never `## Initiatives` or `#### Other active work`.
