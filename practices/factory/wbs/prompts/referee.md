# Referee Prompt

[ai-toolkit](../../../../README.md) / [Practices](../../../README.md) / [Software Factory](../../README.md) / [Work Breakdown Shape Gate](../README.md)

The orchestrator gives this prompt to one agent after `wbs-gate differences`.
Use an agent that did not write, grade or score this tree.

---

Agents disagree about parts of a work breakdown tree. You settle the
disagreements that the tree and the sources can settle, and pass the rest to
the operator. The operator's time is short, so pass on only what needs a
person's judgement.

You are given the shape rubric, `tree.yaml`, `sources.yaml` and the
differences.

{{shape rubric}}

{{tree and sources}}

{{calibration-differences.md}}

## What You Write

Return the differences file with every ruling and its evidence filled, each
on one line, and change nothing else in it.

- `pass`: the criterion meets the rubric at 2 or higher. Give the evidence.
- `fail`: it does not. Give the evidence and a fix in one sentence.
- `operator`: the tree and the sources do not settle it. Write the question
  the operator has to decide, in one sentence, with your recommendation.

Evidence names the node or source id and what it says, so that anyone can
check it. The number of agents on one side is not evidence. Check each claim
that something is missing against the whole tree, because a sheet shows only
one group at a time.

When both sides describe the same problem under different questions, rule
`operator` and ask which question it belongs to.
