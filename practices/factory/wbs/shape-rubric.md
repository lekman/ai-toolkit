# Shape Rubric, Version 0.2

[ai-toolkit](../../../README.md) / [Practices](../../README.md) / [Software Factory](../README.md) / [Work Breakdown Shape Gate](README.md)

## Part A: Scripted Checks

Each check passes or fails. A tree with any failure does not go to the
graders. `wbs-gate check` runs them and prints one line per failure, with the
check id and the node id.

| Id  | Check                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Both files parse and match the schema.                                                                                                                        |
| A2  | Every node id is unique and matches its type prefix.                                                                                                          |
| A3  | Every parent exists. Epics have no parent. A feature's parent is an epic. A story's parent is a feature. A task's parent is a feature or a story.             |
| A4  | Every `depends_on` id exists. Dependencies contain no cycle, also between features through their children. No node depends on its own ancestor or descendant. |
| A5  | Every epic and feature has between 2 and 9 children.                                                                                                          |
| A6  | Every epic has a complete value measure and a complete adoption measure.                                                                                      |
| A7  | Every epic and feature has at least one non-goal.                                                                                                             |
| A8  | Every leaf is a story or a task and has a size.                                                                                                               |
| A9  | No leaf has size `L`.                                                                                                                                         |
| A10 | Every source item is covered by at least one epic and at least one feature.                                                                                   |
| A11 | No node covers a source item that its parent does not cover.                                                                                                  |
| A12 | No two siblings have the same title. Every title is at most 80 characters. Every outcome is one sentence.                                                     |

When A1 fails, the other checks do not run. A10 also reports a `covers` entry
that names no source item.

## Part B: Judged Criteria

Graders score each parent group on B1 to B8 and the whole tree on B9 and B10.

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

The same for every criterion:

| Score | Meaning                                                         |
| ----- | --------------------------------------------------------------- |
| 0     | Fails. The problem would cause wrong or wasted work.            |
| 1     | Weak. A builder would have to ask a question or guess.          |
| 2     | Acceptable. A builder could proceed. Minor wording issues only. |
| 3     | Strong. Nothing to change.                                      |

### How to Choose the Score

Graders and scorers use the same rules:

1. Score 2 only when the fix changes wording alone. When the fix adds, moves
   or removes a child, a dependency or a covered source, the score is 1 at
   most.
2. Score the finding, not your hope that a builder notices it. Two scorers
   who write the same finding must reach the same score.
3. Count a dependency as stated when the node has it, when its parent has it,
   or when another stated dependency leads to it.
4. Judge a node's own dependencies in the group where that node is a child.
   In the group where it is the parent, use them only to judge its children.
5. Judge B5 on the features in an epic's group and on the stories in a
   feature's group. Score a fault one level down in the group it belongs to.

Every score must come with:

- a quotation of the node text that the score rests on, with the node id
- one sentence of reason
- for a score of 0 or 1, a proposed fix in one sentence

## Pass Rule

A parent group passes when all of these hold:

1. No grader gave a 0 on any criterion.
2. The median score on every criterion is 2 or higher.
3. No criterion has a gap of 2 or more between the highest and lowest grader.

The tree passes when every parent group passes and B9 and B10 pass by the
same rule.

A group that fails rule 1 or 2 goes back to the writer. A group that fails
only rule 3 goes to the operator, with the graders' quotations side by side.

For each group, each grader's latest round counts, so a regrade by some
graders keeps the other graders' latest scores. When a grader scores one
criterion more than once in a round, once per node, its lowest score counts.
