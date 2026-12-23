---
name: brief
description: Start the day with one page that says whether today is overloaded, orders the work with quick, valuable tasks first, proposes what to move to which day, lists key dates, meetings and trips, and ends with a draft stand-up. Scripts collect, score and render; the model only adds notes. "/commander:brief respond" then clears the open asks, has the agents say which are answered, and puts the rest to the user in one pass. "/commander:brief dry" changes nothing. Runs unattended from launchd. Use when the user says "/commander:brief", "morning brief", "am I overloaded today", "respond to the brief", "clear my asks", or "confirm the stand-up".
user-invocable: true
---

# Brief the Day

One script reads the task database, the capacity log and the calendars,
decides the order and the load by rule, and renders one HTML page on the
tailnet. The model's part is small: add notes the numbers do not show, keep
the trips current, and take the operator's answer on the stand-up.

The brief moves no task. Its moves are proposals; `/planner:triage`, the
operator or [Respond](SKILL.md#respond) applies them. `/planner:morning` makes
the same plan and carries it out, when it is scheduled to run before the brief.

A task that is blocked or claimed by a session keeps its day and counts no
effort, so the load is the work that is the operator's to do.

With the argument `respond`, do Step 1 and then go to [Respond](SKILL.md#respond).
Steps 2 to 5 are for the brief itself.

## Step 1: Hand the Run to the Commander

The brief belongs to the commander session, because that session holds the
day. Read the commander's name, then check where this session is.

```bash
COMMANDER=$(jq -r '.commander // "Commander"' ~/.claude/commander.json)
$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts | sort -V | tail -1)/find-session.sh "$COMMANDER" | cut -f1
```

- **This is the commander session** → go to Step 2.
- **Another session, and the command printed a terminal** → send the run to
  it and print the link of today's page. Then stop.

  ```bash
  # Pass on the arguments you were given, such as dry, so a dry run stays one.
  hc send <address> "/commander:brief <arguments>"
  jq -r '.links.brief // "No brief page is archived for today yet."' ~/.claude/commander/days/$(date +%F).json
  ```

- **No commander terminal** → run Step 2 here. The scripts need no session.

## Step 2: Run the Script

```bash
DAY=$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts/day | sort -V | tail -1)
bun "$DAY/brief.ts" --open
```

`--date YYYY-MM-DD` briefs another day. With the argument `dry` or
`--dry-run`, add `--dry-run`: nothing is written under
`~/.claude/commander`, no catch-up wrap runs, and the page goes to a
temporary folder and is not archived. Add `--share` to a dry run to get a
link that lasts a week.

A working day is Monday to Friday and not a day off. The days off are the
`holidays` list in the file `holidaysFile` in `day.json` names, by default
the FreeAgent plugin's `~/.config/freeagent/finance.json`. Each entry is a
date or a `{"from", "until"}` range. Without the file there are no days off.
A day off gets no plan, no move is proposed onto it, and the wrap adds no
capacity row for it, so it never reads as a day of low capacity. Run on a
day off, the brief orders nothing and its top line says "Day off, back 6
Jan." On other days the top line names the next block of days off, as "Off
21 Dec to 5 Jan, back 6 Jan.", with weekends inside the block joined to it.

A client can have days off of its own, as `daysOff` on the client in
`day.json`, with the same kind of entries. They join the shared list for that
client alone. On such a day the client has no hours, and its work is proposed
for its next working day. No task is moved onto one of its client's days off.
A task due within two working days stays, and so does research.

The script does these in order:

1. **Catch up.** For each past working day with no row in the capacity log,
   it runs a catch-up wrap, which records what was done and moves nothing.
2. **Collect.** Open items scheduled up to the day that are still to do,
   and the day's meetings from the calendar feeds in
   `~/.claude/calendars.json`.
3. **Order.** Priority first, then what is due soonest, then the most
   business value (low 1 to very high 4) for the least effort (XS 1, S 2,
   M 3, L 5, XL 8). The priority is the task database's own, which comes
   from the same value and effort matrix.
4. **Judge the load.** When a client in `day.json` has `weeklyHours`, the
   load is judged in hours, as [Weekly Hours](SKILL.md#weekly-hours) describes.
   Otherwise it is planned effort against the median effort closed on past
   days of the same weekday, scaled by today's meeting hours. With fewer
   than three past days of that weekday it uses all days, and with fewer
   than five days it says the load is unknown. Either way, above 120% is
   overloaded and below 80% leaves room, and only meetings between 08:00
   and 17:00 take time from the day.
5. **Propose moves.** It keeps the order until the effort reaches capacity,
   or each client's hours for the day are used, and proposes the rest for the lightest of the next three working days.
   An item due within two working days always stays, and so does a
   research item, because only the owner gives research a day. Research
   effort is reserved first, and counts only on the day the owner gave it.
6. **Draft the stand-up** and store it with `confirmed: false`.
7. **Render and archive** the page. A day has one brief page, kept as
   `<YYYY-MM-DD>-brief` in the archive folder with the day's JSON beside
   it. A second run or a refresh replaces that page, under the same
   address. The archive's index page lists only the newest brief and the
   newest wrap. A small site serves the folder on 127.0.0.1 and
   `share.ts expose` puts it on the tailnet, so no page expires. With
   `--open` the page opens on the machine named in `openOn`.

It prints one JSON object with the verdict, the order, the warnings and the
page's link and the index's link. Exit code 1 means the task database could not be read.

`latestUrl` in the output is a fixed link, `<archive site>/brief/`, that
always leads to the newest brief, so a bookmark stays current after each
refresh. The wrap has the same at `<archive site>/wrap/`.

The Decide tab opens with **Waiting on you**: every open entry of the
commander's question list (`/commander:questions`), and every to-do task
that an earlier version saved and that still waits on the `operator` named
in `day.json`, over all clients, one row per ask. A row from the list shows
as done once its entry is answered. Answer a list row (an id such as `Q3`)
with `/commander:questions`, not with `respond.ts close`, so the answer
reaches every session that asked.
What blocks a worker comes first, then the oldest. Read it out before the
order, because an answer there frees a worker.

The list leaves out an ask whose client is off that day (its `daysOff` in
`day.json` cover the day), and an ask planned for a later day. Under the
table, one line per client says how many are held and until when, such as
"Acme: 3 asks held until 4 Jan".

The page can be filtered. "Waiting on you", "Today's work" and "Proposed for
later" each have a client menu and a "Hide done" box, and all three always
show the same choice. The address keeps it, as `?client=<client id>&hide=done`, also on the
fixed link, and the browser remembers it for the next brief. A choice in the
address wins over the remembered one. The other sections are not filtered.

During the day the table also shows what has been decided. Write each
decision with `bun "$DAY/respond.ts" close --id <id> --decision "<text>"`.
It changes the task, because an ask stays open while its task still waits on
the operator today, and logs the decision as a note that starts with
`Decision:`. Then run `bun "$DAY/brief.ts" refresh --date <date>`.
It reads the asks again, keeps the rest of the day's file, replaces the
day's page in the archive and prints its link, which does not change. Open asks stay on top. A decided ask
moves below them with its words struck through, a status (done, dropped,
moved to a day, or unblocked) and the decision as its comment. An ask added
after the brief ran is marked new, also when it was decided before any
refresh saw it.

The refresh also reads each task of the order again. A task that is done,
dropped or moved to a later day is struck through there, with its status
and its decision note, so an agreed move no longer shows as a proposal.

## Step 3: Add What the Numbers Do Not Show

Skip this step in an unattended run. Otherwise read the printed JSON and
the day's file, `~/.claude/commander/days/<date>.json`. Write `brief.summary`,
one paragraph for the top of the page that sums up the day: the workload
against the usual capacity for this weekday and the value on the list. The
brief shows no financial figure: no forecast, balance or chart. Without it the page shows the script's
one-line load. Then add at most five one-sentence notes to `brief.notes`.
Never describe where the data came from, and never restate what a section
plainly holds. Good notes are a
meeting that needs preparation, a deadline within two working days that no
task carries, a client over its contracted hours this week, or a warning
the script printed that needs a decision.

Keep the trips current while here. Search the calendars and the flight
emails for travel in the next four weeks, and write each trip into
`trips` in `~/.claude/commander/day.json` with its dates, coordinates and
rows for the outbound and return legs. The script adds the weather.

Then render again:

```bash
bun "$DAY/brief.ts" render --date <date> --open
```

The page has five tabs. **Decide** comes first and holds the verdict, the
order and the proposed moves, with one line that points to the pull
requests. **Today** holds the day's agenda as a calendar column, with free
blocks of an hour or more between 08:00 and 17:00, and trips. A clash
between two meetings shows above the day and as a note on Decide.
**Pull requests** holds only what needs an act from the operator: the
bottom of each stack that holds up approved pull requests, what can merge
now, what fails or conflicts, and the reviews others ask for.
**Stand-up** holds the draft. **Admin actions** lists only what the
operator must act on in the accounts, one line each: expenses to pay back,
overdue invoices to chase, bills due, bank transactions not yet explained
and missing timesheets. The script reads them from `expensesOwed` and
`actions` (`[{ "kind": …, "text": … }]`) in Admin's JSON.

## Step 4: The Stand-up

The Stand-up tab shows it in five sections: yesterday's
good, today's intention with its virtue, whether yesterday's promise was
kept, impediments, and the coordination cue, followed by today's promise.

The draft comes from the plan. The intention names the first item, and the
promise is the first two items the plan keeps. Yesterday's promise is judged
by rule when it names tasks: Yes, Partial or No from the tasks done since.
A promise in free text gets `Unclear`. Read the evidence for it (tasks
done, pull requests merged, the ledger), then set `standup.promiseKept` in
the day's file to Yes, No or Partial with one line of evidence.

A draft is not an agreement. Show the intention and the promise to the
operator and ask once, with `AskUserQuestion`, whether they stand. When the
operator confirms or changes them:

```bash
bun "$DAY/brief.ts" confirm --date <date> \
  [--intention "<text>"] [--virtue wisdom|justice|courage|temperance] \
  [--promise "<text>"] [--promise "<text>"]
```

With no options it confirms the draft as written. Until then the page and
tonight's wrap show the stand-up as a draft that was not confirmed.

## Step 5: Report

Reply with the verdict in one sentence, the first three items of the order,
the proposed moves as a count, and the page's link and the index's link
exactly as the script printed them. End with a **To do** list only when something waits on the
operator, such as the stand-up to confirm or a pay-back of expenses.

## Respond

`/commander:brief respond` runs after the operator has read the page. It
clears the asks, answers the waiting agents and plans the day in one pass.

```bash
bun "$DAY/respond.ts" [--date <date>]
```

With `dry`, add `--dry-run`: it changes no task, sends no message and writes
no file. Exit code 2 means the day has no brief, so run the brief first.

The script does this, in order:

1. **Check for an earlier run.** It stores `respond.lastRun` in the day's
   file. When that is later than `brief.generatedAt`, it skips to the last
   part and `ranBefore` holds the time. It only tries again what it could
   not close. A new brief starts over.
2. **Close what the evidence answers**, each with a `Decision:` note on the
   task. There are three cases. A `Decision:` note was logged since the ask
   began and does not put it off. Every pull request the ask links or names
   has merged, or every issue has closed, since the ask began. An older ask
   has the same text, so the newer one is dropped. A to-do is marked done.
   Work that waited only loses its block and stays open.
3. **Call the roll.** Each agent that raised an open ask gets one message
   with its asks, and the script does not wait. It sends through Herdr, or
   through the tasks server when the terminal has a question open.
4. **Read the asks again and render the page.** `latestUrl` is the same link
   as before, so the operator only reloads it.

Then work from the JSON it prints:

1. **Say the summary** in a few lines: open asks and how many were closed,
   each client's `left` of its `weekly` hours, and `proposedMoves`. Name
   each closed ask, so a wrong close is seen. `tasks state <id> todo` opens
   one again. Name the agents whose `sent` is `not running` or `failed`.
2. **Print `toDo` as a To do list.** Those asks say they need the operator's
   own account or signature. Move any question that is an act and not a
   choice there too.
3. **Ask `questions`** with `AskUserQuestion`, one call for each group of
   four, in the order given: what blocks a worker, then money and deadlines,
   then the oldest. Read the task first when the title does not give the
   options. Put the one you recommend first.
4. **Write each answer as it comes**, on every id of the ask:

   ```bash
   bun "$DAY/respond.ts" close --id <id>[,<id>] --decision "<what was decided>"
   ```

   `--as dropped` drops it, and `--to <date>` puts it off. When the answer
   frees a worker, tell that worker with `/commander:ask`, or with
   `hc send` when it has a terminal.

5. **Close from the replies too.** A reply starts with `RESPOND-<MMDD>`.
   For each task it names, run the same command with `--from "<agent>"`. The
   script refuses an ask that agent did not raise. Check this before each
   group of questions, so the operator is not asked what is answered.
6. **Ask about the moves last**, as one question: apply all, keep some, or
   leave them. On a yes:

   ```bash
   bun "$DAY/respond.ts" move --date <date> [--keep <id>[,<id>]]
   ```

7. **Render** with `bun "$DAY/brief.ts" refresh --date <date>` and end with
   its link and the To do list.

An entry in `cardOnly` belongs to a client whose question text stays in its
own tools. It carries only its ids. Ask it with `/commander:ask` and
`--client`, never with `AskUserQuestion`. The list comes from `cardOnly` in
`ask.json` on the machine the commander runs on, so a machine without that
file treats no client as card-only.

## Weekly Hours

Past effort says little about today when agents close a varying number of
tasks, so the load can be judged on agreed hours. Set these in `day.json`:

- `weeklyHours` on a client: the hours agreed for a full week. The first
  client that has it turns this on. Another client with only `hoursPerDay`
  counts five of them.
- `standingMeetings` on a client: `[{ "name", "weekdays", "hours" }]`, where
  1 is Monday and 7 is Sunday.
- `effortHours`: the hours one task of each effort takes, and `unsized` for
  a task with none. The defaults are planner's: XS 0.5, S 1, M 3, L 6, XL
  12, unsized 3. Lower them when agents do most of the work.

What a client has left is its weekly hours, less the hours logged this week,
less its standing meetings from today on. Today gets an equal share for each
working day left. Days off and the days after `until` take their part of the
week away. The shares together never exceed `workdayHours` less today's
meetings, and what they leave is for clients with no hours set.
A client with hours left keeps one task today even when it is larger than the
share, so large work still starts. A client with none keeps only what is due
or research.

The logged hours come from Admin's JSON, as `hoursByClientWeek`:
`[{ "weekStart": "<Monday>", "client": "<id or name>", "hours": 12 }]`.
Without that list the brief counts none as logged and prints a warning.

## Setup

Copy `day.example.json` from this plugin to `~/.claude/commander/day.json`
and set each client's contracted hours, weekly hours, standing meetings, end
date and rank. Client rules are
read from this file and never from code. Fill the capacity log once from the
task database's history:

```bash
bun "$DAY/wrap.ts" --backfill-from <YYYY-MM-DD>
```

## Run It Every Morning

The script needs no model, so launchd can run it directly. This job runs
at 07:15 on working days and opens the page on the machine in `openOn`.
Save it as `~/Library/LaunchAgents/com.lekman.commander-brief.plist`,
replace `<home>` with the home folder, and load it with
`launchctl bootstrap gui/$(id -u) <file>`.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lekman.commander-brief</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string><string>-lc</string>
    <string>export PATH="$HOME/.bun/bin:$HOME/.local/bin:/opt/homebrew/bin:$PATH"; bun "$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts/day | sort -V | tail -1)/brief.ts" --open</string>
  </array>
  <key>StartCalendarInterval</key>
  <array>
    <dict><key>Weekday</key><integer>1</integer><key>Hour</key><integer>7</integer><key>Minute</key><integer>15</integer></dict>
    <dict><key>Weekday</key><integer>2</integer><key>Hour</key><integer>7</integer><key>Minute</key><integer>15</integer></dict>
    <dict><key>Weekday</key><integer>3</integer><key>Hour</key><integer>7</integer><key>Minute</key><integer>15</integer></dict>
    <dict><key>Weekday</key><integer>4</integer><key>Hour</key><integer>7</integer><key>Minute</key><integer>15</integer></dict>
    <dict><key>Weekday</key><integer>5</integer><key>Hour</key><integer>7</integer><key>Minute</key><integer>15</integer></dict>
  </array>
  <key>StandardOutPath</key><string><home>/.claude/commander/brief.log</string>
  <key>StandardErrorPath</key><string><home>/.claude/commander/brief.log</string>
</dict>
</plist>
```

## Constraints

- Never move, complete or edit a task from the brief. Only Respond does, and
  it moves a task only when the operator has agreed the moves.
- Never close an ask on a guess. What the script did not close needs the
  operator's answer or the reply of the agent that raised it.
- Never treat an unconfirmed stand-up as agreed.
- Never put a secret, a token, an account number or patient data on the
  page. Money figures may show, because the page is on the tailnet only.
- Never rewrite the link the script prints.
