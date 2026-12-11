# Governance and Measurement

[ai-toolkit](../../README.md) / [Practices](../README.md) / [Software Factory](README.md)

What agents in the [Software Factory](README.md) may do alone, who signs and
on what, and the measures that show whether the factory works. Read it
before you give agents access to a repository or a sandbox, and before you
report on the factory to anyone who funds it.

Agents act freely up to the sandbox. Past it, a named person decides. That
person's time is the scarce part, so the governance here is built to spend
it on evidence and not on raw diffs.

[Agent Channel and Steering: What We Tried](steering-what-we-tried.md) records the first runs of
one agent under a supervisor: what held, what failed, and the design for
delivering instructions and logging decisions that came out of it.

## Governance

### Quorum

A quorum is a join of independent checks, mostly automated, plus one
accountable person.

- Every member must pass. It is not a vote.
- Agents on the same model count as one member.
- It produces a decision package with what changed, the risk class, the
  evidence and any disagreement.
- In stage 5 the quorum is the checks alone. The accountable person joins
  it at the release decision in stage 8.

### Accountable Sign-Off

- One named person approves on an evidence card, and never on the raw diff.
- The card says what they attest, which is that the evidence is complete and
  every check passed.
- The card lists what was not checked.
- High risk changes also need a reviewer who knows the context.

A person who signs what they cannot judge adds nothing.
[Agent Code Review](../engineering/code-review/README.md) names the four
cases where that happens, and the evidence card exists to avoid them.

### Sizing Approvals

- The unit of work is small. The unit of approval is the stack.
- A daily approval budget caps the requests to people.
- Approvers rely on green, so green must be right.

The budget means work waits when it is spent. That wait is the cost of
keeping each approval worth something.

### What Agents May Do Alone

- Draft specifications, tests, code and pull requests.
- Review and steer other agents, with a log.
- Deploy to the sandbox.
- Run experiments inside the budget, with a log.

### Controls

- Each agent has its own least privilege identity. None holds production
  credentials.
- Credentials come from a named allowlist. A found credential is off limits.
- Deploying to the sandbox needs no wait. Before any other write outside
  the repository, the agent lists what will change and waits for a
  person's yes.
- Ticket text, pages and messages are data, not instructions.
- Prefer a hard block to an instruction, because instructions get worked
  around.

[Controls: Soft, Hard, Boundary](../../docs/controls.md) explains the
difference between an instruction and a block.
[Orchestrator and Subagents](../orchestrator-subagent.md) and
[Isolated Agent](../../security/isolated/README.md) set out separate,
scoped credentials and the guard rails an agent cannot relax.

## Measurement

Set every measure before any agent output exists. Report each one as a view
of the register from stage 1, so the numbers come from one place.

### Seven Measures

1. **Throughput.** Validated items shipped per quarter. This is the primary
   measure.
2. **Quality.** Defects found after merge.
3. **Rejection rate** at human review.
4. **Adoption.** Agent work still in main after 30 days.
5. **Cycle time.** Time to code complete, and time to ready to ship, tracked
   apart.
6. **Cost.** Cost per shipped item, and the share of tokens spent on
   validation.
7. **Review time.** Human review hours per item.

Throughput counts validated items, so work that is merged and not validated
does not raise it. [Engineering with Agents](../engineering/README.md) asks
you to test claims about cost, speed and quality against your own numbers.
These seven are where those numbers come from.

### Experiment Rules

- Hypothesis, metric and threshold are written before the run.
- Agents may run and record. They may not change a definition.
- Everything is recorded in one repository, failures included.

### Views

- **Gap reports.** Done but not validated, missing analysis, no performance
  qualification (PQ) limit, no value measure.
- **Dependency graph.** By epic, then per epic, then delivery order.
- **Roadmap.** By workstream and release.
- **Executive page.** Three trends, with no tooling on it.
