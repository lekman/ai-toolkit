# Shape: ai-toolkit open work, December 2026

Tree version 1. Generated from `tree.yaml`; do not edit by hand.

| Epic | Title                                                          | Features | Leaves | Sizes     | Passed     |
| ---- | -------------------------------------------------------------- | -------- | ------ | --------- | ---------- |
| E-1  | Only planned work merges in a repository that follows the gate | 3        | 8      | 2S 6M 0L  | not graded |
| E-2  | Sessions and the operator exchange messages with none lost     | 6        | 19     | 14S 5M 0L | not graded |
| E-3  | The operator decides a thing once                              | 2        | 5      | 1S 4M 0L  | not graded |
| E-4  | The day's plan lives in the task database only                 | 3        | 8      | 5S 3M 0L  | not graded |
| E-5  | The repository's guards report what is true                    | 3        | 7      | 7S 0M 0L  | not graded |

## E-1 Only planned work merges in a repository that follows the gate

A repository's merged pull requests each deliver a story or task of a tree its operator approved.

- **F-1** The gate's CI check (feature)
  - **S-1** One reusable workflow runs check, drift and the closing rule (story, pull-request, M)
  - **S-2** ai-toolkit's own check blocks (story, pull-request, S)
  - **S-3** Drift reads a large tree in a few calls (story, pull-request, M)
- **F-2** Issues from an approved tree (feature)
  - **S-4** The command prints the issues it would create (story, pull-request, M)
  - **S-5** The command creates the issues and records the baseline (story, pull-request, M)
- **F-3** The detail gate (feature)
  - **S-6** A detail rubric says what a ready story holds (story, pull-request, S)
  - **S-7** A script checks the detail file by rule (story, pull-request, M)
  - **S-8** Graders score the details that need judgement (story, pull-request, M)

## E-2 Sessions and the operator exchange messages with none lost

A message, a timer or an ask that one session sends reaches its receiver once and is closed when it is answered.

- **F-4** Reliable inbox delivery (feature)
  - **S-9** A message is marked done apart from shown (story, pull-request, M)
  - **S-10** A repeated send with the same source key stores nothing (story, pull-request, S)
  - **S-11** Only the first of two sessions with one name takes a message (story, pull-request, S)
  - **S-12** The watcher has no time limit and stays out of headless runs (story, pull-request, M)
- **F-5** Durable timers (feature)
  - **S-13** A session sets, lists and cancels a timer (story, pull-request, M)
  - **S-14** A due timer becomes one inbox message (story, pull-request, M)
  - **T-1** The sessions standard and notify ask use timers (task, pull-request, S)
- **F-6** Asks that close when they are answered (feature)
  - **S-15** An answer given in the asking session closes the ask (story, pull-request, M)
  - **S-16** A late ask cannot end a turn without its To do list (story, pull-request, S)
  - **S-38** A to-do task closes when it is answered or leaves its worker's list (story, pull-request, S)
- **F-15** A session stopped at a dialog reaches the operator (feature)
  - **S-34** The nudge loop reports a session stopped at a dialog at once (story, pull-request, S)
  - **S-35** The commander session is reminded to keep its nudge loop (story, pull-request, S)
  - **T-5** The setup steps name the permission rule for a worker's memory folder (task, pull-request, S)
- **F-16** A worker's ask reaches the commander, not only the worker's screen (feature)
  - **S-36** The event hook hands its input to its child whole (story, pull-request, S)
  - **S-37** The nudge loop reports text typed into a worker and not sent (story, pull-request, S)
  - **T-6** The setup steps start the hub's event listener (task, pull-request, S)
  - **S-39** The commander gets no event for its own turns (story, pull-request, S)
- **F-17** A restart loses no session (feature)
  - **S-40** A restart starts a session again when its terminal ended with it (story, pull-request, S)
  - **S-41** A restart leaves no dialog open (story, pull-request, S)

## E-3 The operator decides a thing once

A decision or a correction the operator gave is applied the next time the same question comes up.

- **F-7** Commander answers from recorded decisions (feature)
  - **S-17** A decision register the operator approves (story, pull-request, M)
  - **S-18** Agents ask Commander first (story, pull-request, M)
  - **S-19** Reserved questions always reach the operator (story, pull-request, S)
- **F-8** The learning loop, first version (feature)
  - **S-20** Corrections are captured in one list (story, exploration, M)
  - **S-21** A repeated correction becomes a proposed rule (story, pull-request, M)

## E-4 The day's plan lives in the task database only

Every planning skill reads and writes the task database, and an item's state follows its pull request.

- **F-9** Planning skills on the task database (feature)
  - **S-22** /planner:next picks from the task database (story, pull-request, M)
  - **S-23** /planner:triage reorders in the task database (story, pull-request, M)
  - **S-24** /commander:plan-check reads today's clients from the task database (story, pull-request, S)
  - **S-25** /obsidian:add adds an item to the task database (story, pull-request, S)
- **F-10** Item state follows the pull request (feature)
  - **S-26** A repository or path is marked as having no release (story, pull-request, S)
  - **S-27** A merge there completes the item (story, pull-request, S)
- **F-11** Skills run the installed plugin version (feature)
  - **S-28** A skill's script refuses to run from an old version (story, pull-request, M)
  - **T-2** A check lists plugins with old versions in the cache (task, pull-request, S)

## E-5 The repository's guards report what is true

A guard or a report in this repository says a change is safe only when it is.

- **F-12** The stack guard judges the right repository (feature)
  - **S-29** The guard reads gh --repo (story, pull-request, S)
  - **S-30** The guard reads a command with text outside ASCII (story, pull-request, S)
- **F-13** Merge readiness that counts what has not run (feature)
  - **S-31** A pending run with no jobs counts as pending (story, pull-request, S)
  - **S-32** A rate limited review does not count as a review (story, pull-request, S)
- **F-14** Upkeep (feature)
  - **S-33** The unused report leaves out new and unlisted plugins (story, pull-request, S)
  - **T-3** The zod alert in packages/rag/core is closed (task, pull-request, S)
  - **T-4** The graphs practice names the plugin's current owner (task, pull-request, S)

## Open Disagreements

None.

## Failed Groups

None.
