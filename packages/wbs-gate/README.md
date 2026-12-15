# wbs-gate

[ai-toolkit](../../README.md) / [Packages](../README.md)

The scripts behind the [Work Breakdown Shape Gate](../../practices/factory/wbs/README.md).
It checks a delivery's `tree.yaml` and `sources.yaml` against Part A of the
[shape rubric](../../practices/factory/wbs/shape-rubric.md), turns the
graders' records into the shape view and the report, plants seeded defects
in a copy of the tree, writes the calibration sheet, and reports drift
between an approved tree and its issues.

Private for now. Run it from a checkout:

```sh
bun packages/wbs-gate/src/cli.ts check path/to/wbs
```

| Command       | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Exit 1 when                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `check`       | Runs A1 to A12. One line per failure: check id, node id, reason. `--record` adds the failures to `checks.jsonl`. `--epics-only` checks a stage 1 tree that holds epics only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | any check fails                                              |
| `grades`      | Adds one grader's output (`--from`) to `grades.jsonl`, with `--round`, `--grader`, `--model` and the run time added to each line, and validates every line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | a line is malformed                                          |
| `groups`      | Prints the parent groups as JSON, with the epic each sits under and how many graders it needs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | the tree fails Part A                                        |
| `view`        | Writes `shape.md` from the tree and `grades.jsonl`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | the tree fails Part A                                        |
| `report`      | Writes `report.md` from the tree and every record file. `--seeded-dir` and `--planted` add the seeded defect result.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | a record file is malformed or a named seeded file is missing |
| `seed`        | Writes a copy of the tree with five planted defects to `--out`, and the record of them to `--planted`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | no place keeps Part A passing                                |
| `calibration` | Writes `calibration-sheet.md` for ten random groups that pass, so their grader scores are not in the shape view, and `calibration-sheet.html`, the same groups one per phone screen. The sheet starts with the scale and the eight questions. Each group shows the parent with the text of the source items it covers, and each child with its outcome, non-goals, dependencies by title and leaves with their sizes. A question that cannot apply is filled as N/A with the reason. The operator writes a score, 0 to 3 or N/A, and a note per question, and a confidence per group. N/A is left out of agreement. The same seed picks the same groups. Refuses to replace a sheet the operator has scored. | the sheet holds scores                                       |
| `drift`       | Compares an approved tree (one with `baseline`) with its issues, read through the GitHub CLI.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | anything differs                                             |

Exit code 2 is a usage error.

## Layout

| Folder          | Holds                                                                    |
| --------------- | ------------------------------------------------------------------------ |
| `src/tree/`     | The tree types, structure questions, and the Part A checks.              |
| `src/grading/`  | Grade records, the pass rule, the shape view, the report, calibration.   |
| `src/seeding/`  | The seeded defect planter and its random number generator.               |
| `src/drift/`    | Drift between the baseline and the issues; `drift.system.ts` calls `gh`. |
| `src/commands/` | The command line; `commands.system.ts` reads and writes the files.       |

The two JSON schemas live with the practice, in
[practices/factory/wbs](../../practices/factory/wbs/README.md), and are
bundled into the build.

```sh
bun test          # 71 tests on the invented lending example
bun run check     # type check and tests
bun run build     # dist/cli.js for Node
```
