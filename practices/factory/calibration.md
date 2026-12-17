# Calibration for Agent Grading

[ai-toolkit](../../README.md) / [Practices](../README.md) / [Software Factory](README.md)

How to find out whether agent graders can be trusted on a rubric, without
asking the operator to score the work by hand. Read it before you let agents
grade work on their own, and after the first full run of any gate that uses
agent graders, such as the [Work Breakdown Shape Gate](wbs/README.md).

## What It Is

Other agents score a random sample of the work that the graders scored.
Their scores are compared with the graders' scores, one rubric question at a
time. A referee agent settles the differences that the source material can
settle. The operator decides only what is left.

## Why

Graders that agree with each other have not shown that they are right. Two
agents on the same model share the same habits, so they can agree on the same
wrong answer. A scorer on another model has other habits, so the places where
they disagree are the places worth a person's time.

A person could score the sample instead. Ten groups with eight questions are
80 judgements about a complex tree, which takes hours, and most of them agree
with the graders. The operator's time is better spent on the few real
differences and on what they say about the process.

## Who Does What

| Role     | Who                                                   | Does                                                                         |
| -------- | ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| Scorers  | Two or more agents, on models other than the graders' | Score the whole sheet, each alone                                            |
| Script   | `wbs-gate differences`                                | Lists the real differences                                                   |
| Referee  | One agent that neither graded nor scored the sample   | Settles a difference with evidence from the source material, or passes it on |
| Operator | A person                                              | Decides what the referee passed on, and changes the rubric or the process    |

## What Counts as a Real Difference

A difference is real when it changes what happens to the work:

- One side scores below the pass line of 2 and another does not.
- The graders are two or more points apart.

A 2 against a 3 is not a real difference, because both pass. A 1 against a 2
is one, although the scores are only one point apart.

## Rules for a Valid Sample

- **A random sample with a recorded seed.** Pick the items at random and
  write the seed on the sheet, so the same sample can be drawn again.
- **Passed and failed items alike.** A sample of passed items can show that
  the graders are too kind, and never that they are too strict.
- **Only items every grader scored, as they scored them.** Leave out an item
  that a grader did not score, or that changed after the graders scored it,
  because its scores cannot be compared. Say which items were left out and
  why.
- **Scorers see exactly what the graders saw.** Give the same text, the same
  fields and the same source material, including the dependencies an item gets
  from its parent. A shorter summary is a different test.
- **Scorers see no scores.** They do not read the grades, the reports or
  each other's sheets.
- **Another model where one is available.** Each sheet names the model that
  scored it. When a scorer shares a model with the graders, the report says
  so.
- **The same rules for choosing a score.** Graders and scorers read the same
  words about where a pass starts. Without them, two agents find the same
  fault and score it on different sides of the pass line.
- **A quote for every positive answer.** A passing score quotes the text that
  shows it, as the graders must.
- **N/A when a question does not apply.** The scorer writes N/A with the
  reason, and the item is left out of agreement for that question. A guessed
  score would count as a disagreement that is not one.
- **A scored sheet is never overwritten.** Write a new sheet for a new round.

## Rules for the Referee

- Rule pass or fail only with evidence that anyone can check, such as a node
  id and its text. How many agents hold a view is not evidence.
- When the evidence does not settle it, rule operator and write the question
  the operator has to decide, in one sentence.
- When both sides saw the same problem and scored it under different
  questions, rule operator. The rubric has to say where that problem belongs.

## What the Operator Reads

1. The differences the referee passed on, each as one question.
2. The table of differences by rubric question, which shows where the
   process itself is weak.

| What you see                                                | What it means                                   | What to do                                               |
| ----------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------- |
| The graders agree with the scorers                          | The question works between agents               | Keep it. Agents may apply it on their own.               |
| The graders agree with each other but not with the scorers  | One side has a habit the other does not         | Read the rulings. Fix the question or the grader prompt. |
| Nobody agrees, the graders included                         | The question is unclear                         | Reword the question, or drop it.                         |
| The referee often rules against the graders on one question | The graders miss something they could have seen | Fix the grader prompt, and grade again.                  |
| One question keeps going to the operator                    | The rubric lacks a rule                         | Decide once, and write the decision into the rubric.     |

A decision about one group fixes one group. A decision written into the
rubric or a prompt fixes every later run, so prefer the second.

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

- **Agents are compared with agents.** Agreement shows that different models
  read a question the same way. It does not show that a person would. Every
  model can share a blind spot, and then no difference appears.
- Three other checks cover part of that gap. Planted defects have a known
  answer. The operator's decisions are recorded, so you can count how often
  they differ from the agents. The build shows later whether a tree that
  passed was good.
- Ten items is a small sample. It shows only clear passes and clear failures.
  A question near the threshold needs a larger sample before you trust it.
- A result holds for one rubric, one grader prompt, one set of models and one
  kind of work. When any of them changes, the result is out of date.
