---
name: questions
description: Keep the commander's question list - one entry for each open question or confirmation for the operator, however many sessions ask it - and print it. Questions are not tasks; the task database holds work only. The commander adds a worker's To do list and every /commander:ask question to the list, answers what is easy to undo or covered by a standing rule, asks the operator the rest with AskUserQuestion, and closes each entry with its answer, which goes back to every session that asked. Use when the user says "/commander:questions", "show me the questions", "what is waiting on me" or "what have you answered for me".
user-invocable: true
---

# Questions

Only the commander writes the list. Every other session sends its question
to the commander with `/commander:ask`, or ends its reply with a To do list,
and gets the answer back as a message.

```bash
Q="bun <skill-base-dir>/../../scripts/questions.ts"
```

## Show the List

`$Q show` prints the open entries and the last ones answered. Print it as it
comes when the operator asks to see the questions.

## Add a Question

When a worker's message ends with a To do list, add the list in the same
turn:

```bash
$Q add-list --client <client> --by <worker session> [--handoff <id>] < reply.txt
```

For one question, such as one that arrived from `/commander:ask`:

```bash
$Q add --client <client> --text "<question>" --by <session> \
  [--recommended "<option>"] [--holds-up "<work>"] [--task <task id>] \
  [--pr <owner/repo#n>] [--ask-again <YYYY-MM-DD>]
```

A question that matches an open entry of the same client joins it, with its
session as one more asker, so the operator sees it once. `--task` marks
that task as waiting on the commander until the entry closes, and `--pr`
lets `check` close the entry when the pull request merges. A card-only
client's question text stays in its own tools: add only the task id and a
short title with no client content.

When an entry turns out to ask the same as an older one in other words,
fold it in, so the answer reaches every asker:
`$Q merge <newer id> --into <older id>`.

## Answer It

Decide each new entry in the same turn:

- **Answer it yourself** when the choice is easy to undo or a standing rule
  covers it, and name the rule:
  `$Q answer <id> --by commander --answer "<answer>" --rule "<rule or reason>"`.
- **Ask the operator** otherwise, with `AskUserQuestion`, the recommended
  option first. Record the answer in the operator's own words:
  `$Q answer <id> --by operator --answer "<their words>"`.

An entry about money, credentials, customers, production or a permanent
change is the operator's alone. The list marks it `(operator)`, and
`--by commander` refuses it. A worker's item marked `(identity)` or
`(money)` is the operator's too. `answer` closes the entry and sends the
answer to every session that asked; the output lists any session it could not
reach, so tell that one through Herdr.

## Keep It Current

`/commander:nudge` runs `$Q check` on each tick. It closes an entry whose
task is done or dropped, or whose pull request merged, and lists in `due`
the entries open for a day or more. Check each one against its work: close
it with `$Q close <id> --evidence "<what settled it>"`, or ask again, or
mark it with `$Q checked <id> [--ask-again <date>]`.

## Files

`~/.claude/commander/questions.json` is the list; `questions.md` beside it
is the same list as a page, rewritten on every change. Edit neither by hand.
