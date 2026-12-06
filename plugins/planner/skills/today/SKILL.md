---
name: today
description: Show the day's plan from the task database (the items the Atlas page shows) across all clients, with the calendar around it and weekend fall-forward to Monday. The task database is the source of truth for "what's on my plate"; calendars are a supplement, never the primary source, and it is deliberately not in any RAG index. Read-only. Use when the user says "/today", "what's my plan", "what's on my plate today", or "what's left today".
user-invocable: true
---

# Today's Plan

Answer "what is on my plate" from the task database, the store behind the
Atlas page and the `tasks` MCP server. Do not start with calendars or RAG
search. Task state lives only in the database, and a retrieval index is always
stale for state.

This skill only reads. It never adds, moves, claims or completes an item, and
it never edits `Dashboard.md`.

## Step 1: Reach the Task Database

Use the `tasks` MCP tools (`client_list`, `task_search`) from the
[tasks plugin](../../../tasks/README.md). A session started before the plugin
was installed or updated has no such tools. It uses the `tasks` command from
Bash instead, which calls the same server:

| MCP tool                                                                 | Bash                                                                            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `client_list`                                                            | `tasks clients`                                                                 |
| `task_search` with `clientId`, `kinds: ["work", "admin"]`, `scheduledTo` | `tasks search --client <id> --kind work --kind admin --until <day> --limit 200` |
| `task_search` with `clientId`, `kinds: ["work", "admin"]`, `states: [s]` | `tasks search --client <id> --kind work --kind admin --state <s> --limit 200`   |
| `task_search` with `clientId`, `kinds: ["research"]`                     | `tasks search --client <id> --kind research --limit 200`                        |

If `tasks` is not found, install it once with
`python3 ~/.claude/plugins/cache/ai-toolkit/tasks/*/scripts/tasks install`.
If the server cannot be reached (exit code 3 or 4, or HTTP 401), say so at the
top of the answer and stop. A plate shown without the database is a guess.

Call `client_list` once. Every client it returns is on the plate, in the order
it returns them.

## Step 2: Resolve the Target Day (Weekend Fall-Forward)

```bash
TODAY_ISO=$(date +%F)       # e.g. 2026-04-25
WEEKDAY=$(date +%u)         # 6 = Saturday, 7 = Sunday
MONDAY_ISO=$(date -v+mon +%F)  # next Monday (macOS date)
```

1. The target day is today.
2. **On Saturday or Sunday,** run Step 3's scheduled search for today, but
   without `kinds`, so research the owner scheduled counts. If no client has
   an item of any kind in `todo`, `doing`, `review` or `approved` scheduled
   for today or earlier, use Monday as the target day. Label the output
   `Plan for Monday <d> <Month> (weekend: showing the next working day)`.
3. If no client has anything on the target day either, say so in one line.
   Do not search calendars or RAG as a substitute for a missing plan.

Carry the target day in ISO form. Steps 3 and 4 both use it.

## Step 3: List the Plate

For each client from `client_list`, run two searches for the day's work and
merge them by item id. Both pass `kinds: ["work", "admin"]`, so research
stays out of the work list:

1. **Scheduled:** `task_search` with `clientId` and `scheduledTo` set to the
   target day, `limit: 200`. This returns open items planned for that day or
   earlier, so overdue work is included.
2. **Under way:** `task_search` with `clientId` and
   `states: ["doing", "review", "approved"]`, `limit: 200`. Keep only the
   results with no scheduled date. The first search already covers scheduled
   work, and an item scheduled after the target day does not belong on it.

Then a third search for **research**: `task_search` with `clientId` and
`kinds: ["research"]`, `limit: 200`, with no date. Research is listed apart
from the work, because no planner gives it a day and it is never part of
the day's load unless the owner scheduled it.

If either search reports more results than it returned (the CLI ends with
`(<n> more; raise --limit)`), the plate is incomplete. Narrow the search, for
example one state at a time, until nothing is left over, before you present
the plate.

`task_search` returns open items (`todo`, `doing`, `review`, `approved`,
`merged`) by computed priority, most important first. Keep that order, and do
not re-rank by your own judgement. If the order looks wrong, an item's
business value or effort is wrong, and the fix belongs in the database.

Show each item on one line:

- the tracker key or pull request reference first, when it has one;
- the title;
- the state, and `high` or `low` priority when it is not normal;
- the scheduled day when it is before the target day, so overdue work shows
  as overdue;
- `blocked` when it is blocked, with `blockedOn` when that is set;
- the claim, as the session name in brackets, when an item is claimed.

Group the lines per client:

- **Work first.** Items in `todo`, `doing`, `review` and `approved`, as a
  numbered list.
- **Research after the work**, under its own `Research` line, never in the
  numbered work list. First the research items scheduled for the target day
  or earlier, one line each with `(scheduled by you)` and the day when it is
  overdue. Then the research with no day on one line, `Research, not
scheduled: <n> (<short names>)`. Research scheduled for a later day is
  left out, as later work is. Leave the line out when the client has no
  open research.
- **Merged last, on one line.** A `merged` item has no work left, but it is
  not done until gh-events sees its release ship or someone marks it done. List
  these as one line, `Merged, not yet done: <n> (<short names>)`, so they stay
  visible without crowding the work.
- **Never drop a client.** A client with nothing open shows as
  `<Client>: All done ✅`. An empty client means the day went well, not that
  the client vanished.

Options:

- `--client X` narrows the plate to one client, matched case-insensitively
  against the names from `client_list`. The All-done rule still applies.
- `--done` adds what was finished on the target day, from
  `tasks report --from <day> --to <day>`, marked ✅.

Output: the target day as a heading line, then each client's group. Keep it
scannable: no tables, and no commentary between items.

## Step 4: Day Shape: Travel and Meetings (Live ICS)

The overview is **weighted by the calendar**: travel and appointments are
the fixed shape of the day; tasks fill the space around them. When
`~/.claude/calendars.json` exists, fetch the day's events live (no cache,
no index, always fresh):

```bash
# TARGET_ISO is the target day from Step 2. The skill's base directory is
# <plugin>/skills/today, so the script is two levels up.
bun "<skill-base-dir>/../../scripts/ics-today.ts" --date "$TARGET_ISO"
```

(The script lives at `scripts/ics-today.ts` in this plugin. It expands
DAILY/WEEKLY recurrences, spans multi-day events, so a trip started
yesterday still shapes today, and prints unsupported recurrence rules as
explicit warnings rather than dropping them. Calendars marked
`"kind": "travel"` in the config render in their own Travel section.)

Use the **target day** from Step 2: on a weekend fall-forward, fetch
Monday's events, not today's.

## Step 4b: Office 365 Calendar (Microsoft 365 Connector)

**Prefer the Microsoft 365 connector.** It reads the calendar over the
session's own authenticated connection, so nothing needs a client secret, a
refresh token, or a credential cache on disk.

Find it by **tool name, never by server id**. The MCP server id is an opaque
per-install UUID, and hardcoding one breaks the skill on every other machine:

```text
ToolSearch: "select:outlook_calendar_search"
```

Then query the target day from Step 2:

```text
outlook_calendar_search(query: "*", afterDateTime: "<TARGET_ISO>T00:00:00",
                        beforeDateTime: "<TARGET_ISO>T23:59:59",
                        order: "oldest", limit: 25)
```

Reading the result:

- **`start` and `end` are `{dateTime, timeZone}` wall-clock pairs.** `dateTime`
  is local time in the named zone. **Never re-interpret it as UTC.** Present it
  with its zone.
- **`attendees` present → a meeting.** `attendees` empty or null with the user
  as `organizer` → a **self-event**, which by convention is a todo: the subject
  is the task.
- **Skip `isCancelled`.** A cancelled event is not the shape of the day.
- **`calendarName`** maps the event to a client, same as an ICS feed name;
  fall back to `default_client` in `~/.claude/obsidian.json` when it is null.
- **Paginate** while the response carries `nextOffset`. A day with more than 25
  events is rare, but silently truncating one is not acceptable.

### Fallback: the Local CLI

Only when the connector is unavailable (a headless or cron run, where an
interactively authenticated MCP server may not be present), fall back to
`~/.claude/calendar.json` if it exists:

```bash
bun "$(jq -r .cli ~/.claude/calendar.json)" --date "$TARGET_ISO"
```

It returns **Meetings**, **Todos (from calendar)** and **Admin** sections.
Neither path available → skip this step silently; the plate alone is the
answer. A path that is available but **fails** is stated loudly, same rule as
ICS.

### Both Paths

Merge Meetings with the ICS ones, sorted by time, and collapse duplicates on
(start time, title, calendar): a recurrence and its override, or one meeting on
two feeds, arrive twice.

Everything from the calendar is **display only**. A meeting is not written to
the task database, because the calendar already holds it and an item for it
would only wait to be ticked. A calendar todo or admin item is a reminder, not
a commitment. To make one a tracked item, add it with `task_add` as described
in [`/tasks:work`](../../../tasks/skills/work/SKILL.md).

## Step 5: Present the Overview

Order matters. Fixed commitments first, then the plate:

1. **Travel**, if any: lead with it. Being on a trip reframes everything
   below.
2. **Meetings**: timed list (ICS and O365 merged).
3. **Admin**: the admin-calendar checklist, if any.
4. **From calendar**: O365 todo items, if any, clearly separated from the
   plate.
5. **Tasks**: the full plate from Step 3, grouped per client.

When two timed events overlap, say so in one line above the lists.

Rules that always hold:

- The task list is never omitted, however busy the calendar looks. The
  transcript failure this skill exists to prevent was a calendar-only answer.
- A failed calendar fetch is stated loudly ("day view incomplete"), never
  smoothed over.
- No `calendars.json` → skip Step 4 silently; the plate alone is the
  answer.

If the user asks about more than one day ("next week"), use the same order
for each day: the task database first (`scheduledFrom` and `scheduledTo` set
to that day), then the calendar for that day, then RAG for context.
