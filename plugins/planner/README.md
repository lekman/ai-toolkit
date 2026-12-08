# Planner

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Planning over an Obsidian vault, at four time scales: the next task
(`/planner:next`), the day (`/today`), the repo (`/planner:plan`,
`/planner:sync`), and one goal (`/planner:goal`, `/planner:execute`). Where the [obsidian plugin](../obsidian/README.md) owns
the mechanics of the dashboard (add, tick, wrap up), planner owns what goes on
it and what "done" means.

All planning state lives in the vault, never in a repo: a master note per repo
(`<Initiatives>/<repo> — Master Plan.md`) for _where the work stands_, and a
subpage per initiative (`<Initiatives>/<repo>/<kind>/<key>-<slug>.md`) for the
scope, acceptance criteria and Test Plan. The dashboard links to the subpage;
the repo holds code and shipped documentation only.

## Why Next Does Not Rank Tasks

The operator orders each client's items by hand, most important first, and that
order _is_ the priority signal. A ranking pass would fight it: the same command
would choose differently on two consecutive runs, for reasons that are not
visible in the file. So `/planner:next` reads position as intent and re-orders
for exactly two reasons — a `🧾` admin tag, and the absence of a `[Details]`
link, which by the dashboard's own content rule means the title alone is the
whole task.

The colour markers some items carry (🔴 🟡 🟢 ⚪) are **defect severity, not
priority**, and most items carry none at all. Nothing ranks by them.

State that changes what the command does is **tagged, never inferred**: `🧾`
for an administrative job, `🚧` for work waiting on someone else. A command run
several times a day cannot afford to re-read prose and decide differently than
it did yesterday, so an untagged item is simply available work. `/obsidian:add`
writes both tags; `/planner:next` only reads them, and writes nothing but the
`🔄` claim it clears through `/obsidian:tick` and `/wrap:day`.

## Research Waits for the Owner

Items in the task database have a `kind`: `work`, `admin` or `research`.
Research is open-ended, so no planner gives it a day. Every planning search
passes `kinds: ["work", "admin"]`, which keeps research out:

- `/planner:morning` and `/planner:triage` never schedule, move or unschedule
  a research item. One the owner scheduled stays on its day, and its hours
  count.
- `/planner:pull` never pulls one into today.
- `/planner:today` lists research apart from the day's work.
- `/planner:next` skips research, and `/planner:next research` picks from it.

## Why a Separate Skill

Sessions asked "what's my plan" tend to reach for calendars or a knowledge
index first, and both give confidently wrong answers, because task state
lives only in the tracker. Calendars know meetings, not tasks; a retrieval
index is always stale for state (which is why `Dashboard.md` is deliberately
excluded from indexing). The skill hard-codes the source order: dashboard
first, retrieval and calendars as supplements only.

## Commands

- `/planner:next`: pick the next task for one client and start it, with no
  discussion. The dashboard's own ordering is the priority signal, so it takes
  the first open item, moving only `🧾` admin jobs and items with no
  `[Details]` plan ahead of it, and skipping anything tagged `🚧` as blocked. Claims the item before working, because several
  agents share one dashboard. Pass `confirm`, `ask` or `dry-run` — all the same
  thing — to be told the choice and the reasoning instead of it starting.
  Pass `research` to pick an open research item instead; without it, research
  is never picked.
- `/planner:pull`: when today's list is done and there is still working time,
  take the next task out of the Tomorrow band, move it into today, and start
  it. Same selection rules and argument contract as `/planner:next`, which it
  calls rather than reimplements. Refuses while today still has unfinished
  work, and never reaches into Future — spreading days is `/planner:triage`.
  The day view reads Office 365 through the **Microsoft 365 connector** where the
  session has one — over the session's own authenticated connection, so no client
  secret, refresh token, or credential cache sits on disk. The local OAuth CLI
  remains a fallback for headless and cron runs, where an interactively
  authenticated connector may not be present. The connector is found by tool
  name, never by server id: that id is a per-install UUID.

- `/planner:triage`: reorder a day's work and move what does not fit, or with
  `week`, spread the working week by `📅` deadline and by load. It is the one
  planning skill that **always proposes and never writes unconfirmed** — every
  other skill reads item order as the operator's priority signal, and this one
  changes it.
- `/planner:morning`: the unattended counterpart to triage, built for a
  scheduled routine. It rolls the board to today, then places each client's
  open items across the week against the hours in `capacity`
  (`~/.claude/obsidian.json`), using `⏱` estimates where items carry them.
  Unscheduled only receives overflow, and is never pulled from. It
  only moves items, and `scripts/check-moves.ts` proves that against a
  snapshot before the run ends; a failed check restores the snapshot. Its
  ranking (dates, then unblocking, then `🔴`/`🟡`) decides only which items
  move when a day overflows. It never reorders the items that stay. Every move
  goes to `Planner/Log — <date>.md` in the vault. Before it takes the
  snapshot it runs `scripts/repair-markdown.ts`, which escapes a bare
  `<name>` and a lone `*` inside a word so that Obsidian renders the line,
  and changes no word.
- `/planner:plan`: create or update the current repo's master-plan note in
  the Obsidian vault. State (backlog tables, status balls) lives only in the
  vault; repos keep detail pages. Client and tracker (Jira / GitHub / Monday /
  none) resolve silently from cwd via `scripts/resolve-context.ts` and the
  `planner` block in `~/.claude/obsidian.json`. Monday needs
  `monday: {account, board}`: `account` is the subdomain, and without it no
  item URL can be built.
- `/planner:sync`: reconcile that note against merged PRs and closed
  tickets: move finished rows to Done, report drift, change nothing else.
- `/planner:goal` + `/planner:execute`: the goal workflow (moved here from
  the retired goal plugin): agree a Definition of Done as a `## Test Plan` in
  the initiative's subpage, link it from the dashboard (ticket link first,
  `[Details](path)` last), then execute it autonomously to a validated result.
- `/planner:archive`: move completed items off the dashboard into
  `Archive/Work Logs/<year>/<Month>.md`, across **all** clients. A client
  group with nothing left open moves entirely; a day with no groups left
  loses its heading. Deliberately silent: it prints `Done` or
  `No items found to archive` and nothing else, because the point is to
  reduce what there is to read.
- `/today`: the day's open items across **all** clients from the task
  database (the items the Atlas page shows), grouped per client, with the
  calendar around them. Read-only. Rules it encodes:
  - **Scheduled and under way**: items scheduled for the day or earlier, so
    overdue work shows, plus items in `doing`, `review` or `approved` with no
    date. Merged items, which have no work left, fold into one line.
  - **Weekend fall-forward**: on Saturday or Sunday with nothing scheduled
    for the day, it shows next Monday's plan, labelled as such.
  - **Done items hidden** unless `--done` is passed.
  - **Clients never vanish**: a client with nothing open renders as
    `All done ✅` instead of being dropped.
  - `--client X` narrows to one client.
  - **Meetings are shown, not written.** Earlier versions wrote each meeting
    onto `Dashboard.md`; the calendar already holds them.

## Configuration

Reuses the obsidian plugin's config at `~/.claude/obsidian.json` (`vault`,
`dashboard`). See
[obsidian.example.json](../obsidian/obsidian.example.json).

Dashboard layout assumed: today's day section sits unprefixed under
`## Focus`; every other day is inside a collapsed `> [!note]- Future` callout
with each line `"> "`-prefixed (the skills promote today out of the block and
write future days into it). Day headings as `## <Weekday> <d> <Month>` or
`### …`, client groups as `#### **<Client>**` inside each day, tasks as
`- [ ]` / `- [x]` checkboxes.

## Live Calendar Reading (ICS)

`scripts/ics-today.ts` fetches every feed in `~/.claude/calendars.json` on
each run: live query, never cached, so it is always fresh. It handles the
two things naive ICS grepping gets wrong: recurring events (DAILY and WEEKLY
rules, MONTHLY rules on an nth weekday, and YEARLY rules on a day of a month
are expanded; anything else is surfaced as an explicit warning) and
multi-day events (a trip that started yesterday still shapes today).
Calendars marked `"kind": "travel"` render in a Travel section that leads
the day view. Copy [calendars.example.json](calendars.example.json) to
`~/.claude/calendars.json` and add your feed URLs (they are secrets; the
config never enters a repo).

A published ICS feed often gives busy blocks with no titles. A feed written
as `{ "name": "Office", "graph": "globex" }` is read through Microsoft Graph
instead, by the [calendar](../../packages/calendar/README.md) package's
`events.ts` for that signed-in account, and shows each meeting's title and
the people invited. The script finds `events.ts` beside the `cli` named in
`~/.claude/calendar.json`, or at `graphCli` in `calendars.json`. A read that
fails prints a warning that the day view is incomplete.
