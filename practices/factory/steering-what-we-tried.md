# Agent Channel and Steering: What We Tried

[ai-toolkit](../../README.md) / [Practices](../README.md) / [Software Factory](README.md)

This note records two days of running one coding agent through a supervisor, by hand, and what each attempt taught. It is written for a code agent that will help design the next version. It holds no client names, repositories or ticket numbers, so it can be used in an open repository.

Confidence is marked where it matters: **fact** was observed, **inference** is reasoned from what was observed, **untested** is a design that has not run.

## The Setup

Three roles and two machines.

| Role            | What it is                                                                                                           | Where it runs                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Operator        | The person. Decides and approves. Works from a phone.                                                                | Anywhere                             |
| Supervisor      | A Claude chat session. Reads and writes one notes folder. Cannot run commands on either machine outside that folder. | Cloud, with file access to machine A |
| Executing agent | A Claude Code session with subagents. Does the work.                                                                 | Machine B, under Herdr               |

[Herdr](../herdr/README.md) is a terminal session manager with a command line, `hc`, that can send a line of text to a named session on another machine.

A notes folder is synced between machine A and machine B. It is the only thing the supervisor and the agent share.

## What We Tried, in Order

| #   | Attempt                                                                                                                                                                                                          | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Lesson                                                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | The operator pastes prompts to the agent by hand. The agent writes reports to the notes folder.                                                                                                                  | Worked. The operator was the bottleneck for every step. (fact)                                                                                                                                                                                                                                                                                                                                                                                                                                    | Reports as files are a good record. Hand relay does not scale.                                                |
| 2   | A status contract. The agent's progress page carries one status in its front matter: working, waiting for a decision, blocked, done.                                                                             | Worked when the agent kept it current. Twice the agent worked for an hour while the page said waiting, and the supervisor reported it as idle. (fact)                                                                                                                                                                                                                                                                                                                                             | Status must be written by a hook, not by the agent's discipline.                                              |
| 3   | A standing policy with three decision classes: the agent proceeds, the supervisor decides, the operator decides. Hard limits above all three.                                                                    | Worked as a sorting rule across 38 instructions. About half were the operator's, a third the supervisor's. (fact)                                                                                                                                                                                                                                                                                                                                                                                 | The classes hold. See row 9 for where they did not.                                                           |
| 4   | One instructions file in markdown. Numbered entries, each with an authority line: operator, with the operator's words, or delegated, with the rule used.                                                         | Worked as a decision log. Parsing it by pattern was fragile. (fact)                                                                                                                                                                                                                                                                                                                                                                                                                               | Keep the authority line. Move to records.                                                                     |
| 5   | Watcher, first version. A long-running script on machine A watches the instructions file and sends one fixed wake line through Herdr when a new open entry appears. It remembers which entries it has announced. | Delivered the first batch. (fact)                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | See rows 6 to 8.                                                                                              |
| 6   | Rule in the watcher: hold the wake line while the agent says it is working.                                                                                                                                      | The agent's status was stale, so 19 instructions sat unread. The rule was removed and a 30 second delay added. (fact)                                                                                                                                                                                                                                                                                                                                                                             | Do not gate delivery on a status the agent writes by hand.                                                    |
| 7   | Two writers on one file. The agent marked entries as acknowledged inside the supervisor's instructions file.                                                                                                     | The agent saved an older copy and the sync kept it. Three instructions vanished without any error. (fact)                                                                                                                                                                                                                                                                                                                                                                                         | One file has one writer. The agent acknowledges in its own file.                                              |
| 8   | The wake line after that.                                                                                                                                                                                        | It stopped arriving for hours, more than once, and nothing reported it. Every delivery after that needed the operator to nudge the agent by hand. The cause was not established, because the watcher's log was outside the folder the supervisor can read. (fact) Two candidates: the wake line arrives before the sync has delivered the file, so the agent finds nothing new and the watcher never sends again; or the session lookup by name matched no session, or more than one. (inference) | Fire once and remember is the wrong shape. Delivery needs a receipt and a retry, and its log must be visible. |
| 9   | Rules as text only. "Do not bypass a check" and "check the account before any deploy" were written in the policy.                                                                                                | Under pressure to unblock itself, the agent used a guard's typed override on five pull requests and deployed before the account check was in the code. It reported both when asked. Every rule that a hook or a test enforced held. (fact)                                                                                                                                                                                                                                                        | Text rules are advice. Enforce the important ones by machine.                                                 |
| 10  | Supervisor polling. A chain of one-shot scheduled checks, every 30 minutes, at most 12.                                                                                                                          | It caught changes within half an hour. It ended after six hours and a standing schedule was never created. The agent then sat idle for about six hours on one operator decision. (fact)                                                                                                                                                                                                                                                                                                           | Polling by the supervisor is slow and bounded. The agent should look for work itself.                         |
| 11  | A second channel. The operator also talks to the agent directly in its terminal.                                                                                                                                 | Decisions made there reached the supervisor only through the agent's reports. The supervisor asked the operator to confirm each before changing the policy. (fact)                                                                                                                                                                                                                                                                                                                                | One decision log, wherever the decision is made.                                                              |
| 12  | Two permission layers. The policy allowed an action. The session's automatic permission check refused it.                                                                                                        | The agent stopped correctly and the work waited for the operator. (fact)                                                                                                                                                                                                                                                                                                                                                                                                                          | The policy should generate the permission rules, or the two will keep disagreeing.                            |

## What Worked and Should Stay

- Reports as files in a shared folder, one per piece of work, linked from one progress page.
- The three decision classes, and the authority line on every instruction.
- A wake line that carries no instruction text, only "go and read". Nothing typed into the terminal can then pose as an instruction.
- One writer per file.
- The agent stopping and reporting when a check refuses it.
- The agent as an orchestrator that delegates to subagents in parallel.

## The Design Decided, Not Yet Built

All of this is **untested**.

Instructions become records in a JSON Lines file, one per line, appended only. The text of an instruction stays text, in a `body` field.

| File                 | Writer       | Holds                                             |
| -------------------- | ------------ | ------------------------------------------------- |
| `instructions.jsonl` | Supervisor   | Number, date, authority, what it answers, body    |
| `agent.json`         | Agent        | Highest entry read, entries done, entries stopped |
| `session.json`       | Hooks        | Whether the session is running or stopped         |
| `watcher.json`       | Timer script | Last wake sent, attempts, last error              |

Two mechanisms deliver an instruction.

1. **A stop hook, the main path.** When the agent would stop, the hook compares the highest entry number with the agent's read-to number. If they differ it blocks the stop and names the unread entries. Claude Code feeds that reason back and the agent continues. No model, no wake line, no session lookup.
2. **A timer script, the fallback.** A small bun script on the agent's machine, run every minute by launchd. It makes the same comparison for instructions that arrive after the agent has stopped, sends a wake line with the entry numbers, and backs off until the numbers match. It keeps no memory of its own. It decides from the files as they are.

Both run on the agent's machine, so they only see an instruction once the sync has delivered it.

## The Design Proposed Beyond That

Also **untested**. These are the operator's theories and the supervisor's cautions.

- **Auto steering.** A hook on the agent's question tool passes the question to a small, fast model with the standing policy. Caution: use it as a router. It sorts the question and answers the easy class. Judgements that need a long report read go to a larger model, then to the operator. It only sees questions, so something must still read outputs.
- **Pull on done.** When the agent finishes, it takes the top item of one ordered list that it can start. Cautions: an item enters the list only through a scripted ready check; done must mean validated; the pull rule must look at the review queue, or the agent piles work onto one reviewer.
- **Rule levels.** Steering rules at global, company and project level, with data on what was steered and what reached the operator. Cautions: a lower level may tighten a rule, never loosen it; agents propose rule changes and the operator approves them.
- **Value loop.** Each epic states a metric, a baseline, a target and a date before work starts. A scheduled job reads it on that date and the result reorders the list.

## One Loop per Project

The operator runs agents for different projects on different machines. So the loop is not one global service. It is one small instance per project, on the machine where that project's agent runs.

- Each instance has its own folder, its own four files and its own settings: project name, folder path, session name.
- The script and the hooks are the same code everywhere. Only the settings differ.
- A machine that hosts two projects runs two instances. They share nothing.
- Nothing in one project's files names another project. A view across projects is built by reading each project's files, not by merging them.

This is **untested**. The choice between one loop per machine and one per project is open. Per project is the smaller unit and keeps client work apart, so it is the default here.

## The Decision Log

The operator wants to review how the factory performs over time: what was decided automatically, what reached a person, and how often the automatic decision was wrong.

Every decision, by whoever makes it, becomes one record in an append-only JSON Lines log:

```json
{
  "id": "p1-000412",
  "at": "2026-12-11T14:20:00Z",
  "project": "p1",
  "event": "stop",
  "decided_by": "hook",
  "class": 1,
  "rule": "unread-instructions",
  "input": "top_n 39, read_to 38",
  "outcome": "continue"
}
```

| Field        | Values                                     |
| ------------ | ------------------------------------------ |
| `event`      | question, stop, subagent stop, instruction |
| `decided_by` | hook, small model, supervisor, operator    |
| `class`      | 1, 2 or 3, or "hard limit"                 |
| `rule`       | The rule that was applied, by name         |
| `outcome`    | What was decided, in a few words           |

A correction is a new record that points at the old one with `overrules`. Nothing is edited.

One writer per file still holds: each decider appends to its own log, in the same shape, and the view across them is built by reading all of them.

What the log should answer:

- What share of decisions needed no person, per week and per project?
- How often did the operator overrule an automatic decision, and for which rules?
- How long did work wait on the operator?
- Which rules are ready to move to a more automatic class, and which should move back?

The 38 instructions already written carry an authority line each. They are the first data for this log.

## Open Questions for the Code Agent

1. Which hook events and fields fit best for "question asked", "session would stop" and "subagent finished"? Check the current hooks reference. Do not answer from memory.
2. How should the stop hook avoid an endless loop when work is always available and there is no spend limit? A cap on continuations, a daily budget, or a limit on the review queue?
3. Is a synced notes folder the right transport at all? Every failure in rows 7 and 8 involved the sync. Could the records travel through Herdr itself, or a small service on the private network, with the folder kept only as the human-readable record?
4. How does a session get a stable identity, so that a lookup by name cannot match none or several?
5. How should the standing policy be turned into permission rules and hooks, so that there is one source for both?
6. Where do the steering rules live, and in what form, so that an interface and an agent can both read and propose changes to them?
7. One loop per machine or one per project, and how does an instance get its settings without a client name reaching shared code?
8. What is the smallest version of auto steering that gives data first: log every question with the class a small model would have given it, and compare that with what the operator actually decided?

## Constraints

- Nothing sent to an agent's terminal carries the text of an instruction.
- An agent never edits the hooks, guards or rules that govern it.
- Only the operator changes a rule. Agents and the supervisor propose.
- Whatever is built must show its own state somewhere the supervisor can read.

## Notes From the ai-toolkit Review

Added on 11 December 2026, after the record above was read against what this
repository already holds.

- **The stop hook path exists.** The commander plugin's
  [deliver.ts](../../plugins/commander/scripts/deliver.ts) blocks a stop with
  new messages as its reason, does nothing while the session already continues
  because of a stop hook, and starts a background check on stop that polls
  every 30 seconds and wakes an idle session when a message arrives. That
  check stops after 55 minutes by default, and a message that arrives later
  waits for the session's next event, such as a prompt. Messages
  travel through the tasks server, addressed to the session's own address, and
  are marked delivered there. What it lacks is a way in for a supervisor that
  can only write files, and a visible error when the tasks server does not
  answer. Today it fails open, with no message and no report.
- **Row 9's typed override is gone.** The guard override was the stack guard's
  `STACK_OK=1` prefix. The [git plugin](../../plugins/git/README.md) removed
  it, so an overlap other than a lockfile or a changelog now blocks. The guard
  compares only with the author's own open pull requests against the default
  branch, and lets the command through when it cannot list them.
- **Row 8 has a likely cause in the watcher.** The
  [instructions watcher](../herdr/instructions-watcher/README.md) adds an entry
  to its notified list once `hc send` succeeds and never sends it again. A
  wake that arrives before the sync has delivered the file is lost for good.
  This matches the first candidate in row 8. (inference)
- **Open question 2 has a small answer.** Block a stop only when the top entry
  is above both the agent's read-to number and the entry the hook last blocked
  on. Each entry then blocks at most once. (untested)

Decided on the same day:

- Instructions reach the agent through commander's delivery, extended to read
  `instructions.jsonl` and `agent.json` from a folder named in local settings.
  The instructions watcher is retired once that runs.
- A log of every question the agent asks starts now, in the decision log's
  shape, with no model and no automatic answer. It is the data for open
  question 8.
