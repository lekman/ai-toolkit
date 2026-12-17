# Software Factory

[ai-toolkit](../../README.md) / [Practices](../README.md)

One pipeline that takes a requirement from exploration to measured value.
Agents do the code work. People set the architecture, approve risk and sign
releases. The aim is more validated work from the same number of people.

This section is for an engineering lead or an architect who wants agents to
deliver software from start to finish, under controls that a release can be
signed on. It assumes the method in
[Engineering with Agents](../engineering/README.md) and assembles those pages
into one pipeline. Where both say the same thing, the engineering page is the
authority, and these pages link to it.

The factory adds the parts the engineering pages do not cover. These are an
intake register, risk classes, a split into task cards, assembly and
verification of an increment, an evidence card, and an inventory of the
automation behind each stage.

## Pipeline

![Pipeline](pipeline.svg)

<details>
<summary>The stages in detail</summary>

The colour of each stage shows who runs it. Blue is a person, yellow is an
agent and green is a check or a script. The same is written in each box.
Exploration, marked E, comes before stage 1. It is unregulated and nothing in
it is released. Control starts at Intake.

1. **Intake.** A script and an agent collect every requirement into one
   register, and send back any ticket that states no need.
2. **Make it measurable.** An agent writes acceptance criteria, a performance
   limit, a value measure and a risk class. A person approves high risk rows
   and any row where two agents disagree.
3. **Split into tasks.** An orchestrator cuts the requirement into task
   cards that one agent can finish in one pass.
4. **Build the task.** One task agent takes one card and opens one pull
   request. Stages 4 and 5 run in parallel, one lane per task.
5. **Verify the task.** A quorum of checks proves the pull request does what
   its card says.
6. **Assemble the increment.** The orchestrator puts the verified tasks
   together and deploys them to a sandbox.
7. **Verify the increment.** Checks walk each user journey, measure
   performance and confirm every requirement has passing evidence. The result
   is an evidence card.
8. **Approve and release.** A named person approves on the evidence card,
   and the release ships.
9. **Measure value.** A script reads the value measure after its time window,
   and sends findings back to Intake as new requirements.

</details>

## Stages

| Stage                     | Who                                | What it is for                                                   | Hands on      |
| ------------------------- | ---------------------------------- | ---------------------------------------------------------------- | ------------- |
| E. Exploration            | People, with throw-away prototypes | Agree what to build before anyone builds it                      | Agreed goal   |
| 1. Intake                 | Script and agent                   | Collect every requirement in one place                           | Requirement   |
| 2. Make it measurable     | Agent proposes, person approves    | Turn each requirement into something a test can decide           | Measurable    |
| 3. Split into tasks       | Workstream orchestrator            | Cut the requirement into chunks one agent can finish in one pass | Task cards    |
| 4. Build the task         | Task agent                         | One agent, one task, one pull request                            | Pull request  |
| 5. Verify the task        | Quorum of checks                   | Prove the chunk does what its card says                          | Verified      |
| 6. Assemble the increment | Orchestrator                       | Put the pieces together and deploy them                          | Increment     |
| 7. Verify the increment   | Orchestrator runs, checks decide   | Check the whole thing does the job it is for                     | Evidence card |
| 8. Approve and release    | Person                             | A named person approves on the evidence                          | Release       |
| 9. Measure value          | Script                             | Check the work was worth doing                                   | Findings to 1 |

## The Pages

- [Stages](stages.md) gives each of the ten stages on one template: what
  comes in, what it does, what goes out, how it is measured and the
  automation behind it.
- [Automation](automation.md) lists every rule, script, job, skill,
  connector, retrieval source, agent role and human gate, and says which of
  them exist in this repository today.
- [Verification and Risk](verification-and-risk.md) defines when work is
  complete, where each check sits, and how the risk class sets the amount of
  verification.
- [Governance and Measurement](governance-and-measurement.md) sets what
  agents may do alone, who signs, and the measures that show whether the
  factory works.
- [Calibration for Agent Grading](calibration.md) says how to find out
  whether agent graders can be trusted on a rubric. Agents on other models
  score a blind sample, and the operator decides only the real differences.
- [Agent Channel and Steering: What We Tried](steering-what-we-tried.md)
  records the first runs of one agent under a supervisor, what held and what
  failed, and the design for delivering instructions and logging decisions.

## How It Maps to Engineering with Agents

| Step in [Engineering with Agents](../engineering/README.md)                          | Factory stage                                         |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| 1. Business goal                                                                     | E, and the value measure in 2                         |
| 2. Specification, with an optional prototype                                         | E, 1 and 2                                            |
| 3. Short sessions                                                                    | 3 and 4                                               |
| 4. Mechanical checks                                                                 | 4, where hooks run while writing and at commit, and 5 |
| 5. Review in pieces                                                                  | 3, which orders the stack, then 5, 6 and 8            |
| 6. Measured impact                                                                   | 9                                                     |
| Qualify and ship, in [Merge, Release and Ship](../engineering/merge-release-ship.md) | 6, 7 and 8                                            |

Four parts are new. These are the intake register in 1, the risk classes in
2, the evidence card in 7, and the automation inventory. Stage 7 also moves
the qualification of a deployed system ahead of the merge, so a person
approves on evidence from a running sandbox.
[Verification and Risk](verification-and-risk.md) explains how that keeps
the rule that nothing is rebuilt between test and production.

## Where the Rules Come From

The checks in stages 4, 5 and 7 enforce engineering rules. Those rules are
written once, in [lekman/engineering](https://github.com/lekman/engineering),
as one record for each rule. A record holds a plain sentence, the reason, any
exception, and the check that enforces the rule in each language. The guides
for each language are generated from the records, so a rule either fails the
build or says openly that it relies on review. The first records are still in
review there.

This is the intended design, and it is not in place yet. Today the stage 4
checks are the Biome rules in
[@lekman/biome-config](../../packages/biome-config/README.md), which live in
this repository, and the stage 7 checks are still to build, as
[Automation](automation.md) shows. Once the records are in place, a stage that
runs a check takes it from them and keeps no copy of the rule.

## What It Costs

- **Most of it is not built.** Of the 57 automations in the inventory, 20
  exist in this repository and 37 are still to build. Every stage from 6 on
  depends on parts that do not exist yet.
- **People's time moves, and does not disappear.** A person approves risk in
  stage 2 and signs in stage 8. A daily approval budget caps those requests,
  so work waits when the budget is spent.
- **Validation costs tokens.** Risk is classified twice, every task is
  reviewed by a second agent, and the increment is tested again as a whole.
  Track the share of tokens spent on validation, as
  [Governance and Measurement](governance-and-measurement.md) says.
- **A sandbox has to exist.** Stages 6 and 7 need an environment that
  matches production, which the author of a change cannot edit.
- **The register needs an owner.** Every measure is a view of the register,
  so a register nobody keeps up to date makes every report wrong.

## The Source File

[factory.json](factory.json) holds the stages, the automation inventory and
the reference material. The pages here are written from it. Change the file
first and the pages after, because no check compares the two yet.

[index.html](index.html) shows the same file as screens: the pipeline, one
screen for each stage, the full inventory with filters, and the reference
pages. It reads the file with `fetch`, so open it through a web server, such
as `python3 -m http.server` in this folder, and not straight from disk.
The published copy is at
[lekman.github.io/ai-toolkit/factory](https://lekman.github.io/ai-toolkit/factory/),
beside the day report Storybook.

Each automation has a kind and a status. A status of `exists` means the file
at its `source` path was read on 10 December 2026, and its `checks` text says
what that file does. A status of `build` means it is part of the design only.

This folder holds the description. Runnable parts of the factory, such as the
register builder or the evidence card generator, belong under
[packages](../../packages/README.md) when they are built.
