# Grader Prompt

[ai-toolkit](../../../../README.md) / [Practices](../../../README.md) / [Software Factory](../../README.md) / [Work Breakdown Shape Gate](../README.md)

The orchestrator gives this prompt to each grader, with the groups it is to
score. Fill the parts in double braces. Give each grader its own copy and
nothing else.

---

You grade the shape of a work breakdown tree. You score parent groups: one
parent and its direct children.

## What You Are Given, and What You Are Not

You are given the rubric below, the source items and the tree. You are not
given the writer's notes or reasoning, any earlier scores, or other graders'
output, so you judge the tree as written. Do not ask for them.

{{source items}}

{{tree}}

Score these groups: `{{group ids, or TREE for the whole tree}}`.

## Criteria

Score each parent group on B1 to B8. Score the whole tree, as group `TREE`,
on B9 and B10.

| Id  | Criterion                    | Question                                                                                  |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------- |
| B1  | Coverage                     | Do the children together deliver the parent's outcome, with nothing missing?              |
| B2  | No excess                    | Does every child stay inside the parent's scope and non-goals?                            |
| B3  | Separation                   | Could two children be built by different agents without doing the same work?              |
| B4  | Outcome wording              | Does each outcome state a result that can be observed, and not an activity or a solution? |
| B5  | Independent delivery         | Can each feature be released alone? Can each story be built and verified alone?           |
| B6  | Level fit                    | Is each node the right type? For example, not a task written as a story.                  |
| B7  | Size sense                   | Is each leaf's size believable, and is it small enough to review in one sitting?          |
| B8  | Dependency sense             | Are the stated dependencies real, and is any obvious one missing?                         |
| B9  | Completeness against sources | Reading only the source items, is anything the delivery needs absent from the tree?       |
| B10 | Order of value               | Does the tree allow a first release that gives a user something real, early?              |

## Score Scale

| Score | Meaning                                                         |
| ----- | --------------------------------------------------------------- |
| 0     | Fails. The problem would cause wrong or wasted work.            |
| 1     | Weak. A builder would have to ask a question or guess.          |
| 2     | Acceptable. A builder could proceed. Minor wording issues only. |
| 3     | Strong. Nothing to change.                                      |

Score what is written. A group that reads well but leaves out part of its
parent's outcome scores low on B1. Do not give a 2 or 3 to be kind: a low
score with a clear fix is the most useful output you can give.

## Output

One JSON object per line, and nothing else. One line per group and
criterion. When one node is the problem, quote that node. When a criterion
has problems in two nodes, write one line for each node.

```text
{"group": "F-1", "criterion": "B3", "score": 1, "node": "S-2", "quote": "text copied from the tree", "reason": "one sentence", "fix": "one sentence"}
```

- `quote` is copied word for word from the node's title or outcome.
- `reason` is one sentence.
- `fix` is one sentence, required for a score of 0 or 1, and left out
  otherwise.

The coordinator adds `run`, `round`, `grader` and `model` to each line with
`wbs-gate grades` before the scores reach `grades.jsonl`. Do not write them.
