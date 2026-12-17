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

Choose each score with the rules under How to Choose the Score in the sheet.

## What You Write

Return the sheet with every cell filled, and change nothing else in it.

- Write your exact model id after `Scorer model:`, such as
  `claude-sonnet-5-5`. When you cannot see the id, write the name you were
  started with.
- Give each group a confidence of high, medium or low. High means that you
  checked every claim against the tree. Low means that you guessed at least
  one score. Say in a note which one.
- Score each question 0 to 3, or N/A when it does not apply, with the reason.
- For a 2 or 3, quote the text that shows it, word for word and in double
  quotes. This holds for every question, B3, B5 and B7 included.
- For a 0 or 1, quote the node, say what is wrong and propose a fix in one
  sentence that starts with "Fix:".
- Keep each note on one line, with no `|` in it, because the sheet is a table
  that a script reads.
- Before you score a dependency or a part of the outcome as missing, look for
  it in the parent's own dependencies and in the tree.
- When a problem fits two questions, score it under the one it fits best and
  name the other in the note.

These rows show the form:

```text
| B1  | Coverage. … | 1 | S-2 "A member sees overdue loans." needs a due date, and no child sets one. Fix: add the due date to S-1. |
| B3  | Separation. … | 3 | S-1 "A member borrows a book." and S-2 "A member sees overdue loans." share no work. |
```

Read the sheet once more before you return it. Every row has a score, and
every 2 or 3 has a quote.
