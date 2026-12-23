---
name: ask
description: Ask the owner a question through Atlas without stopping the session (the commander asks the owner with AskUserQuestion instead), send a message to another agent session on any machine or Claude account, read this session's messages now, or print this session's address. Returns at once; the answer arrives later as a message that a hook shows in this session. Ask the owner with this skill by default, so the session keeps working; use AskUserQuestion only when the owner started the turn in this session and is answering there. A client that is card-only in ask.json (check with `whoami`) keeps its question text in its own tools: ask about that client's work only with this skill. Also use it when the user says "/commander:ask", "message the other session" or "tell the reviewer".
user-invocable: true
---

# Ask

In a session with a commander, every question for the owner goes to the
commander, and the answer comes back through the commander in the owner's
own words. Never ask the owner to open this window, answer a dialog here or
type a sentence here: the owner does not work in worker windows. Ask with
this skill, or end the reply with a To do list, which reaches the commander
too. The commander keeps one list of open questions and answers what it
can.

The commander asks the owner with `AskUserQuestion`, and every To do list
it ends with too. It uses this skill only to message another agent and for
a card-only client. Every other session asks the owner with this skill by
default. It returns at once, so the
session keeps working while the question waits. Use `AskUserQuestion` only
when the owner started the turn in this session and is answering there. Use
this skill also to message another agent.

Say a time limit in the question, 30 minutes unless the work sets another.
When it passes with no answer, take the option that is easiest to undo and
report it. A choice that stays the owner's (money, a new supplier, identity
or credentials, a breaking contract change, client-facing or production,
hard to reverse) is never taken by default. It waits, and the session goes
on with its other work.

A question about a card-only client's work never goes in
`AskUserQuestion`. Run `$ASK whoami` to see whether this session's client
is card-only. Ask with this skill, which sends Atlas a card with no text,
and write the question in the client's own tools. A session that works for
several clients, such as the commander, passes `--client <id>` with the
client the question is about, so the card-only rule follows that client.

Everything goes through one script:

```bash
ASK="bun <skill-base-dir>/../../scripts/ask.ts"
```

## Ask the Owner

```bash
$ASK ask --question "Which region should the cut-over use?" \
  --header "Region" --option "West=Faster, costs more" --option "North" \
  [--question "Which checks run first?" --option "Smoke" --option "Load" --multi] \
  [--task <task id>] [--client <client id>]
```

- Up to four `--question` groups. `--option`, `--header` and `--multi` belong
  to the `--question` before them. An option is `label` or
  `label=description`.
- It prints `{"questionId": "q-…", "cardOnly": false}` and returns at once.
  **Do not wait.** Keep working on what does not depend on the answer.
- The task defaults to the task this session claimed last. Pass `--task` to
  name another. The client defaults to this session's client. Pass
  `--client` when the question is about another client's work.
- The answer arrives as a message: at your next prompt, when your turn ends,
  or, when the session is idle, by waking it. It names the question id and
  the answer to each question.
- If nothing can go on without the answer, say so and end your turn. The
  answer wakes the session. Nothing wakes it when the time limit passes, so
  schedule a wake-up for that time. A session with no scheduling tool says,
  when it ends its turn, that the question is open and that the default
  will not be taken until it runs again.

### Client With a Strict Boundary

When the session's client is listed as card-only in `ask.json`, `ask`
sends Atlas a card with a fixed title, the task and a link, and **never the
question text**. Write the question where the script says (for example as
a comment on the task's ticket). A message tells you when the owner has
answered there; read the answer in the client's tools.

## Message Another Agent

```bash
$ASK message --to <session name> --text "…" [--client <client id>]
```

The message goes through the tasks server, so it reaches a session on any
machine and any Claude account. The client defaults to this session's
client. The receiving session's hooks show it, as they show answers.

## Read Messages Now, or Your Address

```bash
$ASK inbox     # new messages for this session, marked delivered
$ASK whoami    # this session's addresses, account, client and task
```

Other agents reach this session by the first address `whoami` prints. A
session with a name the owner gave goes by that name; any other goes by
`session-` and the start of its id.

## Exit Codes

0 done; 1 Atlas or the tasks server refused or did not answer (the reason is
on stderr); 2 usage. When Atlas cannot be reached, say so to the owner in
the session, and keep working.
