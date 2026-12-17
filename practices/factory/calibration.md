# Calibration for Agent Grading

[ai-toolkit](../../README.md) / [Practices](../README.md) / [Software Factory](README.md)

How to find out whether agent graders can be trusted on a rubric. Read it
before you let agents grade work on their own, and after the first full run
of any gate that uses agent graders, such as the
[Work Breakdown Shape Gate](wbs/README.md).

## What It Is

Calibration is a blind sample that the operator scores by hand. The operator's
scores are then compared with the agent graders' scores, one rubric question
at a time.

## Why

Graders that agree with each other have not shown that they are right. Two
agents on the same model share the same habits, so they can agree on the same
wrong answer. Only a comparison with a person shows whether a grade means what
the rubric says.

## Rules for a Valid Sheet

- **A random sample with a recorded seed.** Pick the items at random and
  write the seed on the sheet, so the same sample can be drawn again.
- **Only items every grader scored, as they scored them.** Leave out an item
  that a grader did not score, or that changed after the graders scored it,
  because its scores cannot be compared with the operator's. Say which items
  were left out and why.
- **The operator sees exactly what the graders saw.** Give the same text, the
  same fields and the same source material. A shorter summary is a different
  test.
- **No grader scores where the operator can see them first.** Leave out items
  whose scores already appear in a report or a view the operator reads.
- **The sheet is written before anyone looks at the scores.** The sample does
  not change after the grader scores are known.
- **Everything needed to score is on the page.** Show each item with the
  context the graders read elsewhere, such as the text of its sources, the
  titles of its dependencies, its parent's dependencies and the sizes of its leaves, so the operator
  never looks it up. The scale and the questions sit at the top and beside
  each score.
- **A quote for every positive answer.** When the operator gives an item a
  passing score, they quote the text that shows it, as the graders must.
- **N/A when a question does not apply.** The operator writes N/A with the
  reason, and the item is left out of agreement for that question. A guessed
  score would count as a disagreement that is not one.
- **A scored sheet is never overwritten.** Write a new sheet for a new round.

## How to Read the Result

Compare the scores for each rubric question on its own. Three outcomes are
possible.

| What you see                                                | What it means                                   | What to do                                                      |
| ----------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------- |
| The graders agree with the operator                         | The question works                              | Keep it. Agents may apply it on their own.                      |
| The graders agree with each other but not with the operator | The graders share a habit the operator does not | The most useful finding. Fix the question or the grader prompt. |
| Nobody agrees, the graders included                         | The question is unclear                         | Reword the question, or drop it.                                |

## What Happens Next

A question that passes becomes a rubric line that agents may apply without the
operator. A question that fails is reworded, and the reworded question is
calibrated again before agents apply it alone.

## When to Run It

- After the first full run of any gate.
- Again after any change to the rubric or to the grader prompt.
- Again when the grading model changes, or when the gate starts to grade a new
  kind of work.

## Limits

- Ten items is a small sample. It shows only clear passes and clear failures.
  A question near the threshold needs a larger sample before you trust it.
- A result holds for one rubric, one grader prompt, one model and one kind of
  work. When any of them changes, the result is out of date.
