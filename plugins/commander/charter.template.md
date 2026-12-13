# Commander Charter

The roster key `charter` in `~/.claude/commander.json` points at this note.
A Commander reads it first at every start, before the handover and the
ledger. Keep it short. It holds what stays true from day to day, and the
handover holds what is open today.

No secrets and no tokens in this note.

## Purpose

<Two or three sentences. What this Commander is for, and what a good day
looks like when it has done its job.>

## Operator Rules

<The operator's own words, one rule per line, quoted as they were said. Add
the date. Do not rewrite them, because a rule that is reworded drifts.>

- "<rule>" (<date>)
- "<rule>" (<date>)

## How Commander Works

<What this Commander does itself and what it hands to workers. How it
reaches the operator, and when it may decide alone.>

- <One line per working rule.>

## Where Things Live

| Thing             | Where                                     |
| ----------------- | ----------------------------------------- |
| Roster            | `~/.claude/commander.json`                |
| Ledger            | `~/.claude/commander/ledger.md`           |
| Handover          | `~/.claude/commander/handovers/<name>.md` |
| Queued briefs     | `~/.claude/commander/briefs/`             |
| <Plans, notes, …> | <path>                                    |

## Start-Up Steps

A fresh Commander runs these after it has read this note, the handover and
the ledger.

1. Start the waiter: <the exact command or background loop that wakes this
   Commander on an event, and the file it follows>.
2. Schedule the check-in: `/loop 10m /commander:nudge`.
3. Run `/commander:roll-call`.
4. Report to the operator in one line what is open.
