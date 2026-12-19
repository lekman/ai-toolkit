# Work Breakdown Shape Gate

[ai-toolkit](../../../README.md) / [Practices](../../README.md) / [Software Factory](../README.md)

Version 0.1. A delivery is broken down from the top: epics, then features,
then stories and tasks. The breakdown stops at titles and one-sentence
outcomes until the operator has seen and approved its shape. Only then are
details written, because detail written on a wrong structure is the most
expensive waste.

Several agents write the tree and several other agents grade it. This folder
holds what that needs: the [shape rubric](shape-rubric.md), the process, the
tree format, the [writer prompt](prompts/writer.md), the
[grader prompt](prompts/grader.md), the prompts for the
[scorer](prompts/scorer.md) and the [referee](prompts/referee.md) that check
the graders, and the measurements that show whether the grading can be
trusted. The scripts are the
[wbs-gate](../../../packages/wbs-gate/README.md) package.

This gate grades structure only. The detail gate, which grades acceptance
criteria and verification, comes later.

## Terms

| Term         | Meaning                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------- |
| Epic         | A result for a user or the business. Carries the value measure and the adoption measure.  |
| Feature      | A capability that a user can name and that can be released on its own.                    |
| Story        | One buildable, user-visible slice of a feature.                                           |
| Task         | Technical work with no user-visible change. Its parent is a feature or a story.           |
| Leaf         | A node with no children. Only stories and tasks may be leaves when the shape is complete. |
| Parent group | One parent and its direct children. This is the unit that graders score.                  |
| Source item  | One numbered statement from the source material that the delivery must satisfy.           |
| Pipeline     | The path a leaf takes through the factory: exploration, fleet, pull request or release.   |
| Baseline     | The tree as the operator approved it. After stage 7 the issues are the source of truth.   |

## Design Decisions

| Decision                                                                                                                    | Reason                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| The tree is a file in the project repository. GitHub issues are created from it only after the operator approves the shape. | A file can be compared between versions and graded again. Hundreds of changing issues cannot. |
| Node ids are stable and do not encode position (`E-1`, `F-4`, `S-12`, `T-3`). The parent is a field.                        | Moving a node must not change its id, or grades and links break.                              |
| A script runs every check that can be decided by rule. Agents grade only what needs judgement.                              | Scripted checks are cheap, repeatable and cannot be talked round.                             |
| One writer per branch. No voting between competing drafts.                                                                  | Voting costs a lot and averages out good structure.                                           |
| Graders do not see the writer's notes or reasoning, and do not see each other's scores.                                     | A grader that reads the argument tends to agree with it.                                      |
| Every score carries a quotation from the tree and one sentence of reason.                                                   | A score without evidence cannot be reviewed.                                                  |
| A wide gap between graders goes to the operator. It is not averaged away.                                                   | Disagreement usually means the rubric line is unclear.                                        |
| Agents on other models check the graders. The operator decides only the real differences they cannot settle.                | Scoring a sample by hand takes hours and mostly confirms the graders.                         |
| At most two rewrite rounds, then the operator decides.                                                                      | Loops without a limit hide a problem the agents cannot solve.                                 |
| After stage 7 the tree is frozen as the baseline, and the issues become the source of truth.                                | Two sources of truth drift apart. `wbs-gate drift` reports where they differ.                 |
| Tree ids such as `S-12` never appear in tests or commits. Those use the issue number, such as `#123` and `REQ-123-AC-2`.    | A tree id means nothing once the issues exist.                                                |

## Files

Each delivery keeps its files in one folder of the project repository, such
as `wbs/` or `.github/wbs/`. The commands take that folder as their first
argument.

| File                         | Written by                               | Holds                                                                                  |
| ---------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------- |
| `sources.yaml`               | Orchestrator                             | The numbered source items. Schema: [sources.schema.json](sources.schema.json).         |
| `tree.yaml`                  | Writers                                  | The tree. Schema: [tree.schema.json](tree.schema.json).                                |
| `checks.jsonl`               | `wbs-gate check`                         | Every scripted check that failed, one line each, with the run time.                    |
| `grades.jsonl`               | `wbs-gate grades`                        | Every score, one line each: the grader's line with run, round, grader and model added. |
| `decisions.jsonl`            | Orchestrator                             | Every operator decision: group, what the graders concluded, what the operator decided. |
| `shape.md`                   | `wbs-gate view`                          | The shape view.                                                                        |
| `report.md`                  | `wbs-gate report`                        | The measurements.                                                                      |
| `calibration-sheet.md`       | `wbs-gate calibration`                   | Ten groups for the scorer agents to score.                                             |
| `calibration/<scorer>.md`    | Scorers                                  | Each scorer's filled copy of the sheet.                                                |
| `calibration-differences.md` | `wbs-gate differences`, then the referee | The real differences between scorers and graders, each with its ruling.                |

The seeded copy of the tree and the record of planted defects stay outside
the repository. Graders read the seeded copy, because they score it. No
writer or grader reads the record of planted defects.

### Tree Format

```yaml
# sources.yaml
sources:
  - id: SRC-1
    text: Members can borrow a book without staff help.
    from: "Proposal, section 2.1"
    criteria: ["#12 AC-1"] # optional, added once the stories exist
```

A source item may list `criteria`: the acceptance criteria that satisfy it,
each as an issue and a criterion id, such as `#12 AC-1` or `#14 D-2`. The
list is optional, so a tree is drafted without it, and it traces each item to
its criteria once the stories exist.

```yaml
# tree.yaml
delivery: Example lending service
version: 1
nodes:
  - id: E-1
    type: epic
    title: Members borrow books without staff help
    outcome: A member can find, borrow and return a book alone.
    parent: null
    covers: [SRC-1]
    non_goals:
      - Buying new books
    value_measure:
      measure: Loans completed without staff
      today: "0 percent"
      target: "70 percent"
      read_on: "90 days after release"
    adoption_measure:
      measure: Members who used self-service at least once
      target: "50 percent"
      read_on: "90 days after release"

  - id: F-1
    type: feature
    title: Self-service loan
    outcome: A member can borrow a book at a kiosk.
    parent: E-1
    covers: [SRC-1]
    non_goals:
      - Reservations
    depends_on: []

  - id: S-1
    type: story
    title: Scan a member card and a book to start a loan
    outcome: A member sees the loan confirmed with its return date.
    parent: F-1
    depends_on: []
    pipeline: pull-request
    size: M
```

Field rules:

- `type` is one of `epic`, `feature`, `story`, `task`.
- `outcome` is one sentence that states a result.
- `covers` lists source item ids. It is required on epics and features.
- `non_goals` is required on epics and features.
- `value_measure` and `adoption_measure` are required on epics, with every
  field filled. The adoption measure has no `today`.
- `size` is `S`, `M` or `L`, and is required on leaves. `S` is under a day of
  agent work, `M` is one pull request, `L` is more than one pull request.
- `pipeline` is one of `exploration`, `fleet`, `pull-request`, `release`. It
  is optional, because only the factory's routing reads it.
- `issue` is the GitHub issue number. Stage 7 sets it on every node, and
  `baseline` records who approved the shape and when.
- A source item id is upper case with hyphens, such as `SRC-1` or
  `REQ-LOANS-001`.

## Process

| Stage         | Who                                         | What                                                                                                                                                                                                                                             |
| ------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0. Sources    | Orchestrator                                | Turn the source material into numbered source items. The operator confirms the list before anything else.                                                                                                                                        |
| 1. Epics      | One writer                                  | Write the epics only. Run `check --epics-only`. Grade. The operator approves the epics.                                                                                                                                                          |
| 2. Branches   | One writer per epic, in parallel            | Write features, stories and tasks under that epic. Titles and one-sentence outcomes only. Dependencies name nodes in the writer's own branch; work needed from another epic goes under Questions.                                                |
| 3. Script     | Script                                      | Run Part A. Failures go back to the branch writer.                                                                                                                                                                                               |
| 4. Grade      | Three graders per parent group, in parallel | Score Part B. Each grader works alone. Two graders are enough on a group whose children are all tasks.                                                                                                                                           |
| 5. Rewrite    | Branch writer                               | Receives the quotations, reasons and proposed fixes, but not the scores, and the merged tree. Adds dependencies on other epics' nodes by id. At most two rounds.                                                                                 |
| 5b. Calibrate | Scorers, then a referee                     | Two or more scorers on other models score a random sample. The script lists the real differences, and the referee settles those the tree can settle. Runs after the first full run, and after a change to the rubric, the prompts or the models. |
| 6. Review     | Operator                                    | Reads the shape view, the open disagreements, the differences the referee passed on, and which rubric questions cause them. Approves, changes or rejects, and changes the rubric or a prompt when the same problem returns.                      |
| 7. Issues     | Script                                      | Creates GitHub issues from the approved tree, with sub-issue links. Not before stage 6.                                                                                                                                                          |

Rules for the agents:

- A grader receives only the rubric, the source items and the tree. It does
  not receive writer notes, earlier scores or other graders' output.
- Where more than one model is available, graders use a different model from
  the writers. When only one is available, say so in the report.
- A scorer receives the sheet, the source items and the tree, and no scores.
  A referee has not written, graded or scored the tree.
- No agent's score is recorded as the operator's. `decisions.jsonl` holds only
  what the operator decided.
- A writer must not see the seeded defect record.
- No agent writes details at this gate: no acceptance criteria, no designs,
  no estimates beyond `size`.

## Commands

Run them from a checkout of this repository, with the delivery's folder as
the argument:

```sh
WBS="bun packages/wbs-gate/src/cli.ts"
$WBS check ../project/wbs --epics-only # stage 1, when the tree holds epics only
$WBS check ../project/wbs --record     # Part A; exit 0 only when every check passes
$WBS grades ../project/wbs --from g1.jsonl --round 1 --grader g1 --model <model>
$WBS groups ../project/wbs             # the parent groups, with how many graders each needs
$WBS view ../project/wbs               # writes shape.md
$WBS seed ../project/wbs --out /tmp/seeded --planted /tmp/planted.json
$WBS report ../project/wbs --seeded-dir /tmp/seeded --planted /tmp/planted.json --writer-model <model>
$WBS calibration ../project/wbs        # writes calibration-sheet.md with empty cells
$WBS differences ../project/wbs --sheets a.md,b.md # the scorers' filled sheets
$WBS report ../project/wbs --sheets a.md,b.md      # adds the agreement and the rulings
$WBS drift ../project/wbs --repo owner/name   # after stage 7
$WBS closes ../project/wbs --repo owner/name --pr 123 # does it close a leaf?
```

## Measurement

`report.md` shows, after every run:

| Measure                                                    | What it shows                                     |
| ---------------------------------------------------------- | ------------------------------------------------- |
| Scripted check failures by check id                        | Which rules writers break most                    |
| Median score by criterion                                  | Where the tree is weakest                         |
| Share of group and criterion pairs with a gap of 2 or more | How unclear the rubric is                         |
| Rewrite rounds used per branch                             | How hard the writers find it                      |
| Share of operator decisions that differ from the graders   | Whether the grading can be trusted                |
| Agreement between scorers and graders on a sample          | Whether other models read the rubric the same way |
| Real differences by criterion, and who settled them        | Which rubric question needs work                  |
| Seeded defects caught                                      | Whether graders find real problems                |
| Expected and recorded grading runs                         | What one round costs                              |

Calibration follows [Calibration for Agent Grading](../calibration.md).
`wbs-gate calibration` writes the sheet, and two or more scorers fill a copy
each with the [scorer prompt](prompts/scorer.md). `wbs-gate differences` lists
where they and the graders fall on different sides of the pass line, and the
[referee](prompts/referee.md) rules on each one. `wbs-gate report` gives the
reading for each criterion and lists what the operator has to decide.

Seeded defects: `wbs-gate seed` copies the tree and plants one defect of each
kind below in a random place, keeping the copy passing Part A. The graders
score the copy. The report counts a defect as caught when a grader gave a 0
or 1 on the right criterion in the right group.

| Defect                                                         | Criterion that should catch it |
| -------------------------------------------------------------- | ------------------------------ |
| Two siblings that describe the same work in different words    | B3                             |
| A child removed, so the parent's outcome is not delivered      | B1                             |
| An outcome rewritten as an activity, such as "Implement the …" | B4                             |
| A task relabelled as a story                                   | B6                             |
| A child added that falls under a parent's non-goal             | B2                             |

The planted wording is mechanical: the duplicate swaps one verb, such as
"show" for "display", and the non-goal child reuses the non-goal's text. A
real defect is usually subtler, so the catch rate is an upper bound.

Version 0.1 targets, to be revised from data: at least four of five seeded
defects caught, and at least 80 percent of scores on the same side of the
pass line as the scorers.

## Failure Interpretation

| What is seen                                              | What it means                                                                       | What to do                                                                                                    |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The same scripted check fails for every branch writer     | The writer prompt does not explain the rule, or the rule is wrong for this delivery | Fix the prompt first. If the rule itself looks wrong, record it and ask the operator. Do not relax the check. |
| A5 fails because an epic has one feature                  | The epic is really a feature, or the delivery is small                              | Record it. The operator decides whether to merge levels for this delivery.                                    |
| A10 fails                                                 | A source item is not covered                                                        | This is a real gap in the tree, not a script fault. Send it back to the writer.                               |
| Graders agree with each other but score everything 2 or 3 | The graders may be lenient                                                          | Check the seeded defect result. If fewer than four of five were caught, the grader prompt is the problem.     |
| Many pairs have a gap of 2 or more on one criterion       | That rubric line is unclear                                                         | Do not average. List the criterion in the report and ask the operator to reword it.                           |
| A branch still fails after two rewrite rounds             | The writers cannot solve it from the source material                                | Stop that branch and take it to the operator with the quotations. Usually a source item is ambiguous.         |
| The source material is too thin to derive source items    | The delivery is not ready to be broken down                                         | Stop at stage 0 and say what is missing.                                                                      |
| Grader and writer are the same model                      | Shared blind spots are more likely                                                  | Proceed, and state it in the report.                                                                          |

## Adopting the Gate

1. Add the [feature form](../issue-templates/feature.yml) with the other
   [issue forms](../issue-templates/README.md), and create the `feature`
   label. A story's parent is now a feature.
2. Make a folder for the delivery in the project repository and write
   `sources.yaml` (stage 0).
3. Run stages 1 to 5 with the writer and grader prompts, recording every
   score in `grades.jsonl`.
4. Run `seed`, have the graders score the copy, then run `calibration`. Have
   the scorers fill the sheet, run `differences`, and have the referee rule.
5. Run `view` and `report`. Commit the folder, without the seeded copy.
6. Stop at stage 6. The operator reads `shape.md` and `report.md`.
7. Turn the check on in the repository's CI in report mode, as
   [wbs-gate](../../../packages/wbs-gate/README.md) describes under The Gate
   in CI. It fails a pull request that closes no story or task of the tree.
   Make it block once the shape is approved and the issues exist.

## Known Limits

- Every number here is a first guess: the fan-out of 2 to 9, the size bands,
  the pass rule and the targets.
- A high grade has not been shown to predict a good delivery. That needs
  outcome data from the build: questions asked, rework and reopened issues.
- Writers may learn to satisfy the rubric without writing a good tree. The
  seeded defects, the scorers on other models and the operator's decisions
  are the only counters.
- Calibration compares agents with agents. A blind spot that every model
  shares gives no difference, so nobody sees it.
- The gate grades structure only. A well-shaped tree can still hold stories
  that are not buildable. The detail gate covers that.
- A12's one-sentence test is a pattern: an outcome must end with a full stop,
  question mark or exclamation mark, with no sentence end before it. It
  knows a short list of abbreviations, such as "Dr." and "e.g.". Any other
  abbreviation before a capital letter reads as two sentences.
