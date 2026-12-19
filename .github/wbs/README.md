# ai-toolkit Work Breakdown

This folder holds the work breakdown of this repository's open work, as the
[Work Breakdown Shape Gate](../../practices/factory/wbs/README.md) describes.
It was written on 19 December 2026 from the open issues and the open tasks.

The shape is **not approved**. `tree.yaml` holds titles and one-sentence
outcomes only: 5 epics, 14 features, 33 stories and 4 tasks. It passes the
scripted checks (Part A). No grader has scored it, and no issue has been
created from it.

| File           | Holds                                       |
| -------------- | ------------------------------------------- |
| `sources.yaml` | The 20 source items the tree must satisfy.  |
| `tree.yaml`    | The tree.                                   |
| `shape.md`     | The shape view, written by `wbs-gate view`. |

## What the Operator Decides

1. Whether the 20 source items are the right list. Work that sits in other
   repositories was left out, and so was the parked video work in issue 100.
2. Whether the five epics are the right cut. Epic 5 groups fixes to guards
   and reports, which is weaker than a result for a user.
3. The measures on each epic. Each one is a first guess, and two have no
   reading for today.
4. Three features rest on one sentence of source each and were split by
   judgement: the detail gate (F-3), the learning loop (F-8) and running the
   installed plugin version (F-11).

## After Approval

Grade the tree (stages 4 and 5), record the approval as `baseline`, create
the issues (stage 7), and change `mode` to `block` in
`.github/workflows/wbs.yml`. [wbs-gate](../../packages/wbs-gate/README.md)
lists the steps under The Gate in CI.
