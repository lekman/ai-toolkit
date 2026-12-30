# ai-toolkit Work Breakdown

This folder holds the work breakdown of this repository's open work, as the
[Work Breakdown Shape Gate](../../practices/factory/wbs/README.md) describes.
It was written on 19 December 2026 from the open issues and the open tasks.

The operator approved the shape on 19 December 2026, and `tree.yaml` is the
baseline: 5 epics, 14 features, 33 stories and 4 tasks, each with its issue
number. The approval came before any grader scored the tree. The issues,
from 312 to 367, hold titles and one-sentence outcomes only. Their details
are not written, so each carries the `needs-ready-check` label.

One feature and its three leaves were added later the same day, for work the
operator's coordinating session handed over: issues 369 to 372, a session
stopped at a dialog reaches the operator. The operator had not seen these
shapes when they were added. The pull request that added them lists them.

A second feature and its three leaves were added the same way on the same
day: issues 374 to 377, a worker's ask reaches the commander.

A feature and seven leaves were added on 29 December 2026 for repairs that
an outside review found: issues 461 to 468. The operator had not seen
these shapes when they were added.

One story was added under Upkeep on 30 December 2026 for a plugin report
that the day plan named as wrong: issue 481. The operator had not seen this
shape when it was added.

| File           | Holds                                       |
| -------------- | ------------------------------------------- |
| `sources.yaml` | The 20 source items the tree must satisfy.  |
| `tree.yaml`    | The tree.                                   |
| `shape.md`     | The shape view, written by `wbs-gate view`. |

## Working With the Gate

A pull request to this repository must close the issue of a story or task in
the tree, with a line such as `Closes #334` in its description. Work that is
not in the tree goes into the tree first: add the node here, create its
issue, and record the number. A change to a node's title or parent is made
here and on the issue together, because the gate fails when they differ.

The repository has the issue types Task, Bug and Feature only, so epics and
stories have a label and no type.

## Still Open

1. The measures on each epic are first guesses, and two have no reading for
   today.
2. Epic 5 groups fixes to guards and reports, which is weaker than a result
   for a user.
3. The detail gate has not run. No issue has acceptance criteria yet.
