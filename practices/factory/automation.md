# Automation

[ai-toolkit](../../README.md) / [Practices](../README.md) / [Software Factory](README.md)

Every rule, script, job, skill, connector, retrieval source, agent role and
human gate behind the stages of the [Software Factory](README.md), one table
for each kind. Read it to see what exists in this repository today and what
is still to build. The rows come from [factory.json](factory.json).

A status of "In ai-toolkit" means the file at the source path was read on 10
December 2026, and the text in "What it checks" says what that file does
today. A status of "To build" means the part is in the design only. Of 56
entries, 19 exist and 37 are to build.

Each part costs something to keep. A rule or a check needs a test and a
review, as [Mechanical Checks](../engineering/mechanical-checks.md) says, and
a human gate costs a person's time on every item that reaches it.

## Linter or rule

| Name                       | What it checks                                                                                                                                                                                                 | Status        | Source                                                        | Stages |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------- | ------ |
| Privacy rules              | Personal, health and financial data stay away from the agent and the model.                                                                                                                                    | To build      | None yet                                                      | E      |
| Intake rule                | A ticket has testable criteria, an intended use statement and an impact answer.                                                                                                                                | To build      | None yet                                                      | 1      |
| Biome silent-failure rules | Code that hides an error fails at lint time, in a repository that extends the package.                                                                                                                         | In ai-toolkit | [@lekman/biome-config](../../packages/biome-config/README.md) | 4      |
| Biome architecture rules   | Named rules fail at lint time on some misplaced code, such as a network request or a read of the current time in the wrong layer, in a repository that extends the package. Other layer rules are not checked. | In ai-toolkit | [@lekman/biome-config](../../packages/biome-config/README.md) | 4      |
| React layer rules          | Tells the agent which of four layers each piece of React code belongs in. It is prose, and the Biome architecture rules enforce part of it.                                                                    | In ai-toolkit | [React Layers](../../rules/react-layers.md)                   | 4      |

## Script or hook

| Name                                 | What it checks                                                                                                                                                                                         | Status        | Source                                                          | Stages |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- | --------------------------------------------------------------- | ------ |
| Exploration record template          | Goal, who agreed, rejected options, value hypothesis and measure are all filled in.                                                                                                                    | To build      | None yet                                                        | E      |
| Register builder                     | One row per requirement. Fills every field that can be read.                                                                                                                                           | To build      | None yet                                                        | 1      |
| Disagreement detector                | Rows where the two runs differ go to the review queue.                                                                                                                                                 | To build      | None yet                                                        | 2      |
| Readiness check                      | No PQ limit and no value measure means not ready to build.                                                                                                                                             | To build      | None yet                                                        | 2      |
| Task packet check                    | Objective and non-goals, context, acceptance criteria, capabilities, checks, terminal states (complete, retry, no-op, escalate), evidence and rollback are present, and nothing is left to be decided. | To build      | None yet                                                        | 3      |
| Stack ordering                       | No cycles. One stack at a time in a busy module.                                                                                                                                                       | To build      | None yet                                                        | 3      |
| Commit hooks and commit message lint | Before each commit, hooks lint the staged files, block client names and check the message format.                                                                                                      | In ai-toolkit | [trunk.yaml](../../.trunk/trunk.yaml)                           | 4      |
| Hook bypass guard                    | Refuses an agent command that skips the hooks or points Git at another hooks folder. It ignores quoted text, so an override inside quotes can pass it.                                                 | In ai-toolkit | [no-verify-guard.ts](../../.claude/hooks/no-verify-guard.ts)    | 4      |
| Isolated container                   | The agent session runs with limited reach.                                                                                                                                                             | In ai-toolkit | [@lekman/claude-docker](../../packages/claude-docker/README.md) | 4      |
| Guard attack tests                   | Tries each forbidden action on purpose (a bypass of a hook, a deploy to a forbidden account, a merge by an agent) and fails unless the guard blocks it.                                                | To build      | None yet                                                        | 4, 8   |
| Fails when broken                    | A new test is shown to fail when the behaviour is broken.                                                                                                                                              | To build      | None yet                                                        | 5      |
| Review round cap                     | Stops after two rounds and asks a person.                                                                                                                                                              | To build      | None yet                                                        | 5      |
| Installation record                  | Versions, configuration and image digest are written for each deployment.                                                                                                                              | To build      | None yet                                                        | 6      |
| Stack size limit                     | At most eight pull requests in a stack.                                                                                                                                                                | To build      | None yet                                                        | 6      |
| Traceability check                   | Every criterion maps to a named test that passed against the build recorded in stage 6.                                                                                                                | To build      | None yet                                                        | 7      |
| Evidence card generator              | Built from CI output, never by the agent that wrote the change. Lists every check as passed, failed or skipped.                                                                                        | To build      | None yet                                                        | 7      |
| Approval budget                      | Caps the requests sent to people each day.                                                                                                                                                             | To build      | None yet                                                        | 8      |
| Adoption reader                      | Reads the measure named on the epic and compares it with the baseline.                                                                                                                                 | To build      | None yet                                                        | 9      |
| Day report                           | A daily summary of what closed, what failed and what it cost.                                                                                                                                          | To build      | None yet                                                        | 9      |
| Findings to intake                   | Each finding becomes a new requirement.                                                                                                                                                                | To build      | None yet                                                        | 9      |

## CI job

| Name                  | What it checks                                                                                                                                                       | Status        | Source                                               | Stages |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------- | ------ |
| CI workflow           | Lint, type check and tests on every pull request to main and every push to main. A pull request to another branch, such as one inside a stack, gets none.            | In ai-toolkit | [ci.yml](../../.github/workflows/ci.yml)             | 5      |
| Security workflow     | CodeQL scans the workflows and the TypeScript code on every pull request to main, every push to main and every night. A pull request to another branch gets no scan. | In ai-toolkit | [security.yml](../../.github/workflows/security.yml) | 5      |
| Keep test results     | Every run saves named test results that do not expire.                                                                                                               | To build      | None yet                                             | 5      |
| Delivery workflow     | Builds and deploys the stack to the sandbox.                                                                                                                         | To build      | None yet                                             | 6      |
| Intended use journeys | One browser journey per user flow, run against the sandbox.                                                                                                          | To build      | None yet                                             | 7      |
| PQ run                | Measured performance against each numeric limit.                                                                                                                     | To build      | None yet                                             | 7      |
| Approval workflow     | A second GitHub App approves release pull requests after checking it is not the author, then turns on auto-merge.                                                    | In ai-toolkit | [approve.yml](../../.github/workflows/approve.yml)   | 8      |

## Skill or practice

| Name                               | What it checks                                                                                        | Status        | Source                                                          | Stages |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------- | ------ |
| Prototypes practice                | Prototypes are throw-away and answer one question.                                                    | In ai-toolkit | [Prototypes](../engineering/prototypes.md)                      | E      |
| Goals and specifications practice  | The goal is written before the work starts.                                                           | In ai-toolkit | [Goals and Specifications](../engineering/goals-and-specs.md)   | E      |
| Criteria writer                    | Each criterion can be marked pass or fail.                                                            | To build      | None yet                                                        | 2      |
| Orchestrator and subagent practice | One orchestrator, one job per subagent.                                                               | In ai-toolkit | [Orchestrator and Subagents](../orchestrator-subagent.md)       | 3      |
| Planner plugin                     | Writes the acceptance criteria and a test plan before execution, and refuses to execute without them. | In ai-toolkit | [Planner](../../plugins/planner/README.md)                      | 3      |
| Agent code review practice         | A reviewer with a fresh context checks the change against the rules.                                  | In ai-toolkit | [Agent Code Review](../engineering/code-review/README.md)       | 5      |
| Merge, release, ship practice      | Merging, releasing and shipping are separate decisions.                                               | In ai-toolkit | [Merge, Release and Ship](../engineering/merge-release-ship.md) | 8      |
| Live dashboard practice            | Results are published where stakeholders can see them.                                                | To build      | None yet                                                        | 9      |

## MCP or connector

| Name                      | What it checks                                                                                                                      | Status        | Source                                          | Stages |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------- | ------ |
| Issue tracker connector   | Reads tickets and their links. Read only.                                                                                           | To build      | None yet                                        | 1      |
| Repository events         | Polls GitHub for pull request, issue and alert changes and writes them to a local event log. It does not read deployments.          | In ai-toolkit | [gh-events](../../packages/gh-events/README.md) | 1      |
| Credential broker         | Holds each secret outside the agent's reach and uses it on the agent's behalf, scoped to the task. The agent never reads the value. | To build      | None yet                                        | 4, 6   |
| Second reviewer           | CodeRabbit reviews each pull request once, when it opens. Nothing in the repository sets or records which model family it uses.     | In ai-toolkit | [.coderabbit.yaml](../../.coderabbit.yaml)      | 5      |
| Test management connector | Each run is imported as its own execution.                                                                                          | To build      | None yet                                        | 7      |

## RAG or knowledge

| Name                           | What it checks                                                                                       | Status        | Source                                                     | Stages |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------- | ------ |
| Documentation retrieval        | Searches an indexed notes vault and returns the matching notes. It does not follow a ticket's links. | In ai-toolkit | [RAG Toolkit Design (Draft)](../../packages/rag/DESIGN.md) | 1      |
| Policy and procedure retrieval | Risk is scored against the organisation's own risk table.                                            | To build      | None yet                                                   | 2      |

## Agent role

| Name                       | What it checks                                           | Status        | Source                                                             | Stages |
| -------------------------- | -------------------------------------------------------- | ------------- | ------------------------------------------------------------------ | ------ |
| Intake agent               | Classifies work type. Quotes the text behind each value. | To build      | None yet                                                           | 1      |
| Risk classifier, run twice | Two independent runs score regulatory and security risk. | To build      | None yet                                                           | 2      |
| Splitter                   | Produces task cards that meet the five rules.            | To build      | None yet                                                           | 3      |
| Builder                    | Short sessions, one task each.                           | In ai-toolkit | [Sessions and Subagents](../engineering/sessions-and-subagents.md) | 4      |
| Assembler                  | Combines verified tasks. Writes no feature code.         | To build      | None yet                                                           | 6      |

## Human gate

| Name             | What it checks                                                | Status   | Source   | Stages |
| ---------------- | ------------------------------------------------------------- | -------- | -------- | ------ |
| Alignment group  | Named people agree the goal. Dissent is recorded.             | To build | None yet | E      |
| Risk approval    | High risk rows, disagreements and drafted criteria.           | To build | None yet | 2      |
| Approver         | Attests that the evidence is complete and every check passed. | To build | None yet | 8      |
| Release sign-off | Quality and release owners agree the release.                 | To build | None yet | 8      |
