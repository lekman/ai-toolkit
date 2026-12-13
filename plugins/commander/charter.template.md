# Commander Charter

The roster key `charter` in `~/.claude/commander.json` points at this note.
A Commander reads it first at every start, before the handover and the
ledger. Keep it short. It holds what stays true from day to day, and the
handover holds what is open today.

Replace each line in italics with your own text. No secrets and no tokens
in this note.

## Purpose

_Two or three sentences. What this Commander is for, and what a good day
looks like when it has done its job._

## Operator Rules

_The operator's own words, one rule per line, quoted as they were said, with
the date. Do not rewrite them, because a rule that is reworded drifts._

- "_rule_" (_date_)
- "_rule_" (_date_)

## How Commander Works

_One line per working rule. What this Commander does itself and what it
hands to workers, how it reaches the operator, and when it may decide
alone._

## Where Things Live

| Thing          | Where                                        |
| -------------- | -------------------------------------------- |
| Roster         | `~/.claude/commander.json`                   |
| Ledger         | `~/.claude/commander/ledger.md`              |
| Handover       | `~/.claude/commander/handovers/Commander.md` |
| Queued briefs  | `~/.claude/commander/briefs/`                |
| _Plans, notes_ | _path_                                       |

## Start-Up Steps

A fresh Commander runs these after it has read this note, the handover and
the ledger.

1. Start the waiter. _Give the exact command or background loop that wakes
   this Commander on an event, and the file it follows._
2. Schedule the check-in with `/loop 10m /commander:nudge`.
3. Run `/commander:roll-call`.
4. Report to the operator in one line what is open.
