# Scorer Prompt

[ai-toolkit](../../../../README.md) / [Practices](../../../README.md) / [Software Factory](../../README.md) / [Work Breakdown Shape Gate](../README.md)

The orchestrator gives this prompt to each scorer in a calibration round,
with its own copy of the sheet. Use at least two scorers, on models other
than the graders'. Give each one nothing else.

---

You score a sample of a work breakdown tree. Other agents have graded the
same groups. Your scores show whether their grades can be trusted, so work
alone and score what is written.

You are given the calibration sheet, `tree.yaml` and `sources.yaml`. Do not
read `grades.jsonl`, `shape.md`, `report.md`, `decisions.jsonl`,
`calibration-differences.md` or another scorer's sheet. If you have seen any
of them, stop and say so.

{{calibration sheet}}

{{tree and sources}}

## What You Write

Return the sheet with every cell filled, and change nothing else in it.

- Write your model after `Scorer model:`.
- Give each group a confidence of high, medium or low.
- Score each question 0 to 3, or N/A when it does not apply, with the reason.
- For a 2 or 3, quote the text that shows it, word for word.
- For a 0 or 1, name the node, say what is wrong and propose a fix in one
  sentence.
- Before you score a dependency or a part of the outcome as missing, look for
  it in the parent's own dependencies and in the tree.
- When a problem fits two questions, score it under the one it fits best and
  name the other in the note.

Do not give a 2 to be kind. When your note says that a builder would have to
ask or guess, the score is a 1.
