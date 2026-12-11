# Stages

[ai-toolkit](../../README.md) / [Practices](../README.md) / [Software Factory](README.md)

Each of the ten stages of the [Software Factory](README.md) on one template.
Read it when you set up a stage, or when you need to know what a stage takes
in and what it must hand on. The text comes from [factory.json](factory.json).

Every stage has the same headings in the same order. These are In, Does,
Out, Measured By and Automation. Exploration adds Rules, and stage 2 adds a
Gate where a person decides.

A stage costs what its automation costs to build and run, plus the time of
any person it names. [Automation](automation.md) says which parts exist today.

Four terms from qualification appear below.
[Merge, Release and Ship](../engineering/merge-release-ship.md) explains them.

- **IQ**, installation qualification, shows the right versions are deployed
  and configured.
- **OQ**, operational qualification, shows each function works as its
  specification says.
- **PQ**, performance qualification, shows the system does its job under real
  conditions, against a numeric limit set before the build.
- **IU**, intended use, shows a user can reach the outcome the system exists
  for. This short form is the factory's own.

## E. Exploration

Agree what we are building before anyone builds it. This stage is unregulated, and nothing in it is released.

**Who.** People, with throw-away prototypes.

Where this stage overlaps [Prototypes](../engineering/prototypes.md) and [Goals and Specifications](../engineering/goals-and-specs.md), those pages are the authority.

### In

A question, an idea or a problem with no agreed shape.

### Does

- The team iterates together on throw-away prototypes, such as Claude artifacts and simple HTML pages.
- It aligns on the end goal first, then agrees requirements at business level.
- A technical spike answers a feasibility question. Its code is thrown away too.

### Rules

- No real data, no production credentials, no live connections.
- Nothing is released to a controlled environment.
- Nothing is copied into a product repository. The factory rebuilds from the requirement.

### Out

An exploration record: the agreed goal, who agreed, the prototype, what was rejected and why, and the value hypothesis with its measure. It ends in one decision: proceed, change direction or stop.

### Measured By

Whether the question was answered inside its time box. There are no test cases here.

### Automation

| Name                              | Kind                                                 | Status        | What it checks                                                                      |
| --------------------------------- | ---------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------- |
| Prototypes practice               | [Skill or practice](automation.md#skill-or-practice) | In ai-toolkit | Prototypes are throw-away and answer one question.                                  |
| Goals and specifications practice | [Skill or practice](automation.md#skill-or-practice) | In ai-toolkit | The goal is written before the work starts.                                         |
| Privacy rules                     | [Linter or rule](automation.md#linter-or-rule)       | To build      | Personal, health and financial data stay away from the agent and the model.         |
| Exploration record template       | [Script or hook](automation.md#script-or-hook)       | To build      | Goal, who agreed, rejected options, value hypothesis and measure are all filled in. |
| Alignment group                   | [Human gate](automation.md#human-gate)               | To build      | Named people agree the goal. Dissent is recorded.                                   |

## 1. Intake

Collect every requirement in one place.

**Who.** Script and agent.

### In

Tickets, documentation, procedures, existing tests and evidence.

### Does

- Reads everything, read only.
- Writes one register row per requirement.
- Sends back any ticket that states no need.

### Out

A requirement in the register.

### Measured By

Share of tickets that pass the intake rule.

### Automation

| Name                    | Kind                                               | Status        | What it checks                                                                                                             |
| ----------------------- | -------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Issue tracker connector | [MCP or connector](automation.md#mcp-or-connector) | To build      | Reads tickets and their links. Read only.                                                                                  |
| Repository events       | [MCP or connector](automation.md#mcp-or-connector) | In ai-toolkit | Polls GitHub for pull request, issue and alert changes and writes them to a local event log. It does not read deployments. |
| Documentation retrieval | [RAG or knowledge](automation.md#rag-or-knowledge) | In ai-toolkit | Searches an indexed notes vault and returns the matching notes. It does not follow a ticket's links.                       |
| Register builder        | [Script or hook](automation.md#script-or-hook)     | To build      | One row per requirement. Fills every field that can be read.                                                               |
| Intake rule             | [Linter or rule](automation.md#linter-or-rule)     | To build      | A ticket has testable criteria, an intended use statement and an impact answer.                                            |
| Intake agent            | [Agent role](automation.md#agent-role)             | To build      | Classifies work type. Quotes the text behind each value.                                                                   |

## 2. Make it measurable

Turn each requirement into something a test can decide.

**Who.** Agent proposes, person approves.

Where this stage overlaps [Goals and Specifications](../engineering/goals-and-specs.md), that page is the authority.

### In

A requirement in plain words.

### Does

- Writes acceptance criteria as given, when, then.
- Sets the PQ limit: a number, a unit and how it is measured.
- Sets the value measure on the epic: measure, baseline, time window.
- Classifies risk on two axes, regulatory and security.

### Gate

A person approves high risk rows and any row where two agents disagree.

### Out

A measurable requirement with a risk class.

### Measured By

Share of requirements with testable criteria, a PQ limit where one is needed, and a value measure.

### Automation

| Name                           | Kind                                                 | Status   | What it checks                                             |
| ------------------------------ | ---------------------------------------------------- | -------- | ---------------------------------------------------------- |
| Criteria writer                | [Skill or practice](automation.md#skill-or-practice) | To build | Each criterion can be marked pass or fail.                 |
| Risk classifier, run twice     | [Agent role](automation.md#agent-role)               | To build | Two independent runs score regulatory and security risk.   |
| Disagreement detector          | [Script or hook](automation.md#script-or-hook)       | To build | Rows where the two runs differ go to the review queue.     |
| Policy and procedure retrieval | [RAG or knowledge](automation.md#rag-or-knowledge)   | To build | Risk is scored against the organisation's own risk table.  |
| Readiness check                | [Script or hook](automation.md#script-or-hook)       | To build | No PQ limit and no value measure means not ready to build. |
| Risk approval                  | [Human gate](automation.md#human-gate)               | To build | High risk rows, disagreements and drafted criteria.        |

## 3. Split into tasks

Cut the requirement into chunks one agent can finish in one pass.

**Who.** Workstream orchestrator.

Where this stage overlaps [Sessions and Subagents](../engineering/sessions-and-subagents.md) and [Orchestrator and Subagents](../orchestrator-subagent.md), those pages are the authority.

### In

A measurable requirement.

### Does

- One task, one pull request.
- The task fits in one agent context: one module, few files.
- The task has its own test cases, which fail before the change and pass after.
- The task states its inputs and what it depends on.
- The task can be verified and reverted on its own.
- Tasks are ordered by dependency into a stack.

### Out

Task cards. Each holds scope, test cases, dependencies and its measure.

### Measured By

Share of tasks finished without being split again. Tasks per requirement.

### Automation

| Name                               | Kind                                                 | Status        | What it checks                                                                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Orchestrator and subagent practice | [Skill or practice](automation.md#skill-or-practice) | In ai-toolkit | One orchestrator, one job per subagent.                                                                                                                                                                |
| Planner plugin                     | [Skill or practice](automation.md#skill-or-practice) | In ai-toolkit | Writes the acceptance criteria and a test plan before execution, and refuses to execute without them.                                                                                                  |
| Splitter                           | [Agent role](automation.md#agent-role)               | To build      | Produces task cards that meet the five rules.                                                                                                                                                          |
| Task packet check                  | [Script or hook](automation.md#script-or-hook)       | To build      | Objective and non-goals, context, acceptance criteria, capabilities, checks, terminal states (complete, retry, no-op, escalate), evidence and rollback are present, and nothing is left to be decided. |
| Stack ordering                     | [Script or hook](automation.md#script-or-hook)       | To build      | No cycles. One stack at a time in a busy module.                                                                                                                                                       |

## 4. Build the task

One agent, one task, one pull request.

**Who.** Task agent.

Where this stage overlaps [Sessions and Subagents](../engineering/sessions-and-subagents.md) and [Mechanical Checks](../engineering/mechanical-checks.md), those pages are the authority.

### In

One task card.

### Does

- Writes the tests from the card first.
- Writes code until they pass.
- Opens a pull request in the stack.

### Out

A pull request with its tests.

### Measured By

Tokens and cost per task. Time to code complete.

### Automation

| Name                                 | Kind                                               | Status        | What it checks                                                                                                                                                                                                 |
| ------------------------------------ | -------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Builder                              | [Agent role](automation.md#agent-role)             | In ai-toolkit | Short sessions, one task each.                                                                                                                                                                                 |
| Biome silent-failure rules           | [Linter or rule](automation.md#linter-or-rule)     | In ai-toolkit | Code that hides an error fails at lint time, in a repository that extends the package.                                                                                                                         |
| Biome architecture rules             | [Linter or rule](automation.md#linter-or-rule)     | In ai-toolkit | Named rules fail at lint time on some misplaced code, such as a network request or a read of the current time in the wrong layer, in a repository that extends the package. Other layer rules are not checked. |
| React layer rules                    | [Linter or rule](automation.md#linter-or-rule)     | In ai-toolkit | Tells the agent which of four layers each piece of React code belongs in. It is prose, and the Biome architecture rules enforce part of it.                                                                    |
| Commit hooks and commit message lint | [Script or hook](automation.md#script-or-hook)     | In ai-toolkit | Before each commit, hooks lint the staged files, block client names and check the message format.                                                                                                              |
| Hook bypass guard                    | [Script or hook](automation.md#script-or-hook)     | In ai-toolkit | Refuses an agent command that skips the hooks or points Git at another hooks folder. It ignores quoted text, so an override inside quotes can pass it.                                                         |
| Isolated container                   | [Script or hook](automation.md#script-or-hook)     | In ai-toolkit | The agent session runs with limited reach.                                                                                                                                                                     |
| Guard attack tests                   | [Script or hook](automation.md#script-or-hook)     | To build      | Tries each forbidden action on purpose (a bypass of a hook, a deploy to a forbidden account, a merge by an agent) and fails unless the guard blocks it.                                                        |
| Credential broker                    | [MCP or connector](automation.md#mcp-or-connector) | To build      | Holds each secret outside the agent's reach and uses it on the agent's behalf, scoped to the task. The agent never reads the value.                                                                            |

## 5. Verify the task

Prove the chunk does what its card says.

**Who.** Quorum of checks.

Where this stage overlaps [Mechanical Checks](../engineering/mechanical-checks.md) and [Agent Code Review](../engineering/code-review/README.md), those pages are the authority.

### In

The pull request.

### Does

- CI gates run: tests, lint, type checks, security scans.
- OQ: the tests are traced to the requirement.
- An AI reviewer from another model family reads the change.
- Two review rounds at most, then a person looks.

### Out

A verified task with its task evidence. Release evidence comes from stage 7.

### Measured By

First pass rate. Review rounds. Defects found later.

### Automation

| Name                       | Kind                                                 | Status        | What it checks                                                                                                                                                       |
| -------------------------- | ---------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI workflow                | [CI job](automation.md#ci-job)                       | In ai-toolkit | Lint, type check and tests on every pull request to main and every push to main. A pull request to another branch, such as one inside a stack, gets none.            |
| Security workflow          | [CI job](automation.md#ci-job)                       | In ai-toolkit | CodeQL scans the workflows and the TypeScript code on every pull request to main, every push to main and every night. A pull request to another branch gets no scan. |
| Agent code review practice | [Skill or practice](automation.md#skill-or-practice) | In ai-toolkit | A reviewer with a fresh context checks the change against the rules.                                                                                                 |
| Second reviewer            | [MCP or connector](automation.md#mcp-or-connector)   | In ai-toolkit | CodeRabbit reviews each pull request once, when it opens. Nothing in the repository sets or records which model family it uses.                                      |
| Keep test results          | [CI job](automation.md#ci-job)                       | To build      | Every run saves named test results that do not expire.                                                                                                               |
| Fails when broken          | [Script or hook](automation.md#script-or-hook)       | To build      | A new test is shown to fail when the behaviour is broken.                                                                                                            |
| Review round cap           | [Script or hook](automation.md#script-or-hook)       | To build      | Stops after two rounds and asks a person.                                                                                                                            |

## 6. Assemble the increment

Put the pieces together and deploy them.

**Who.** Orchestrator.

Where this stage overlaps [Sessions and Subagents](../engineering/sessions-and-subagents.md), that page is the authority.

### In

Verified tasks, in dependency order.

### Does

- Assembles the stack.
- Resolves conflicts between tasks.
- Deploys to the sandbox.
- Records the installation for IQ: versions, configuration, image digest.

### Out

A product increment running in the sandbox.

### Measured By

Integration failures per increment. Time from last task verified to deployed.

### Automation

| Name                | Kind                                               | Status   | What it checks                                                                                                                      |
| ------------------- | -------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Assembler           | [Agent role](automation.md#agent-role)             | To build | Combines verified tasks. Writes no feature code.                                                                                    |
| Delivery workflow   | [CI job](automation.md#ci-job)                     | To build | Builds and deploys the stack to the sandbox.                                                                                        |
| Installation record | [Script or hook](automation.md#script-or-hook)     | To build | Versions, configuration and image digest are written for each deployment.                                                           |
| Stack size limit    | [Script or hook](automation.md#script-or-hook)     | To build | At most eight pull requests in a stack.                                                                                             |
| Credential broker   | [MCP or connector](automation.md#mcp-or-connector) | To build | Holds each secret outside the agent's reach and uses it on the agent's behalf, scoped to the task. The agent never reads the value. |

## 7. Verify the increment

Check the whole thing does the job it is for.

**Who.** Orchestrator runs, checks decide.

Where this stage overlaps [Merge, Release and Ship](../engineering/merge-release-ship.md), that page is the authority.

### In

The increment in the sandbox.

### Does

- IU: browser automation walks each user journey end to end.
- PQ: measures performance against the limits set in stage 2.
- Traceability: confirms every requirement has passing evidence.

### Out

A validated increment and its evidence card.

### Measured By

IU journeys passed. PQ limits met. Requirements with evidence.

### Automation

| Name                      | Kind                                               | Status   | What it checks                                                                                                  |
| ------------------------- | -------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| Intended use journeys     | [CI job](automation.md#ci-job)                     | To build | One browser journey per user flow, run against the sandbox.                                                     |
| PQ run                    | [CI job](automation.md#ci-job)                     | To build | Measured performance against each numeric limit.                                                                |
| Traceability check        | [Script or hook](automation.md#script-or-hook)     | To build | Every criterion maps to a named test that passed against the build recorded in stage 6.                         |
| Test management connector | [MCP or connector](automation.md#mcp-or-connector) | To build | Each run is imported as its own execution.                                                                      |
| Evidence card generator   | [Script or hook](automation.md#script-or-hook)     | To build | Built from CI output, never by the agent that wrote the change. Lists every check as passed, failed or skipped. |

## 8. Approve and release

A named person approves on the evidence.

**Who.** Person.

Where this stage overlaps [Merge, Release and Ship](../engineering/merge-release-ship.md) and [Agent Code Review](../engineering/code-review/README.md), those pages are the authority.

### In

The evidence card: what changed, risk class, each check with its result, what was not checked.

### Does

- A named person approves on the card.
- The stack merges to main.
- The release ships the exact build recorded in stage 6. Nothing is rebuilt.
- Quality and release owners agree the release.
- Records are updated.

### Out

A release in production.

### Measured By

Approval requests per day. Time to approval. Validated items shipped.

### Automation

| Name                          | Kind                                                 | Status        | What it checks                                                                                                                                          |
| ----------------------------- | ---------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Approver                      | [Human gate](automation.md#human-gate)               | To build      | Attests that the evidence is complete and every check passed.                                                                                           |
| Approval workflow             | [CI job](automation.md#ci-job)                       | In ai-toolkit | A second GitHub App approves release pull requests after checking it is not the author, then turns on auto-merge.                                       |
| Merge, release, ship practice | [Skill or practice](automation.md#skill-or-practice) | In ai-toolkit | Merging, releasing and shipping are separate decisions.                                                                                                 |
| Approval budget               | [Script or hook](automation.md#script-or-hook)       | To build      | Caps the requests sent to people each day.                                                                                                              |
| Release sign-off              | [Human gate](automation.md#human-gate)               | To build      | Quality and release owners agree the release.                                                                                                           |
| Guard attack tests            | [Script or hook](automation.md#script-or-hook)       | To build      | Tries each forbidden action on purpose (a bypass of a hook, a deploy to a forbidden account, a merge by an agent) and fails unless the guard blocks it. |

## 9. Measure value

Check the work was worth doing.

**Who.** Script.

Where this stage overlaps [Goals and Specifications](../engineering/goals-and-specs.md), that page is the authority.

### In

The release, after the time window set in stage 2.

### Does

- Reads the epic's adoption measure.
- Compares it with the baseline.
- Sends findings back to intake as new requirements.

### Out

Value proven, or a finding.

### Measured By

Epics that met their value measure.

### Automation

| Name                    | Kind                                                 | Status   | What it checks                                                         |
| ----------------------- | ---------------------------------------------------- | -------- | ---------------------------------------------------------------------- |
| Adoption reader         | [Script or hook](automation.md#script-or-hook)       | To build | Reads the measure named on the epic and compares it with the baseline. |
| Live dashboard practice | [Skill or practice](automation.md#skill-or-practice) | To build | Results are published where stakeholders can see them.                 |
| Day report              | [Script or hook](automation.md#script-or-hook)       | To build | A daily summary of what closed, what failed and what it cost.          |
| Findings to intake      | [Script or hook](automation.md#script-or-hook)       | To build | Each finding becomes a new requirement.                                |

<!-- Each stage repeats the same headings by design, so a heading only has to differ from its siblings. -->
<!-- markdownlint-configure-file { "MD024": { "siblings_only": true } } -->
