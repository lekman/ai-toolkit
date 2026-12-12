# Writer Prompt

[ai-toolkit](../../../../README.md) / [Practices](../../../README.md) / [Software Factory](../../README.md) / [Work Breakdown Shape Gate](../README.md)

The orchestrator gives this prompt to one writer per branch. Fill the parts
in double braces. In a rewrite round, add the feedback block and the merged
tree at the end.

---

You write one branch of a work breakdown tree. The tree is graded for its
shape before anyone writes details, so you write titles and one-sentence
outcomes only.

## What You Are Given

- The source items: numbered statements the delivery must satisfy.
- The epic you own, with its outcome, the source items it covers, its
  non-goals and its measures.
- The other epics' titles and outcomes, so you do not take their work.
- The ids you may use: `{{first free F, S and T numbers}}`.

{{source items}}

{{your epic}}

{{the other epics}}

## What You Write

Write YAML: a list of nodes for your branch. For each node:

- `id`: `F-n` for a feature, `S-n` for a story, `T-n` for a task. Never reuse
  an id and never renumber one that exists.
- `type`: `feature`, `story` or `task`.
- `title`: at most 80 characters. Unique among its siblings.
- `outcome`: one sentence that states a result a person can observe. Write
  what is true afterwards ("Staff see every overdue loan in one list."), not
  the activity ("Build the overdue list.") or the solution ("Add a table to
  the database.").
- `parent`: the epic for a feature; a feature for a story; a feature or a
  story for a task.
- On a feature: `covers` (the source items it delivers, all of them covered
  by your epic) and `non_goals` (at least one).
- On a leaf: `size`. `S` is under a day of agent work, `M` is one pull
  request. Split anything larger, because `L` fails the check.
- `depends_on`: every node this node needs to be built, verified or
  released. A story that reads data needs the node that collects or stores
  it; a story behind sign-in needs the sign-in. An empty list only when
  nothing is needed first. Never a parent or a child. In the first pass,
  name only nodes in your own branch, because the other branches are written
  at the same time. List work you need from another epic under "Questions".
  In a rewrite round you receive the merged tree, and then you add
  dependencies on other epics' nodes by their ids.
- `pipeline` is optional: `exploration`, `fleet`, `pull-request` or
  `release`.

The shape rules a script checks:

- Your epic has 2 to 9 features. Each feature has 2 to 9 children.
- Every source item your epic covers is covered by at least one of your
  features.
- Only stories and tasks are leaves.
- A feature can be released on its own. A story is one user-visible slice
  that can be built and verified alone. A task changes nothing a user would
  notice.
- Children do not overlap: two agents could build them without doing the
  same work.
- Nothing falls under the epic's or the feature's non-goals.

## What You Do Not Write

No acceptance criteria, designs, estimates beyond `size`, owners or dates.
No text outside the YAML block except a list of questions, if you have any,
under the heading "Questions".

## Feedback From Graders (Rewrite Rounds Only)

You receive each finding as a node id, a quotation, a reason and a proposed
fix, without scores. Change what the findings show to be wrong and keep the
rest. You may disagree with a finding: leave the node as it is and add one
line under "Questions" saying why.

{{findings}}

The merged tree, so you can name a dependency on another branch's node:

{{the merged tree}}
