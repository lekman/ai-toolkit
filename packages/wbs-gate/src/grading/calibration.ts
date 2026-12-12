import { stringify } from "yaml";

import type { ParentGroup } from "../tree";
import type { CalibrationScore, Criterion, GradeRecord } from "./types";

import { PassRules } from "./pass-rule";
import { GROUP_CRITERIA } from "./pass-rule";

/** Where the rubric is published, so a sheet copied into another repository still links to it. */
export const RUBRIC_URL =
  "https://github.com/lekman/ai-toolkit/blob/main/practices/factory/wbs/shape-rubric.md";

/** The practice page the sheet follows. */
export const PRACTICE_URL =
  "https://github.com/lekman/ai-toolkit/blob/main/practices/factory/calibration.md";

/** How the calibration sheet picks its groups. */
export interface SheetOptions {
  count: number;
  random: () => number;
  seed: number;
  shown?: ReadonlySet<string>;
}

/** Agreement between the operator and the graders on one criterion. */
export interface Agreement {
  criterion: Criterion;
  exact: number;
  /** Pairs of two graders on the same calibration group. */
  graderPairs: number;
  /** Grader pairs whose scores are at most one point apart. */
  graderWithinOne: number;
  pairs: number;
  withinOne: number;
}

/**
 * How to read one rubric question. "operator" means the graders agree with
 * the operator. "habit" means they agree with each other and not with the
 * operator, which points to a habit the graders share. "none" means nobody
 * agrees, so the question is unclear.
 */
export type Reading = "habit" | "none" | "operator";

/** The share of pairs within one point that counts as agreement. */
export const AGREEMENT_TARGET = 0.8;

/** The calibration sheet: groups for the operator to score by hand. */
export class Calibration {
  /**
   * Agreement by criterion. Each operator score is compared with each
   * grader's score for the same group and criterion in that grader's latest
   * round, so one operator score with three graders makes three pairs.
   */
  static agreement(
    operator: CalibrationScore[],
    grades: GradeRecord[],
  ): Agreement[] {
    const latest = new Map<string, number>();
    const key = (g: GradeRecord): string => `${g.group}\u0000${g.grader}`;
    for (const g of grades)
      latest.set(key(g), Math.max(latest.get(key(g)) ?? 0, g.round));
    return GROUP_CRITERIA.map((criterion) => {
      let exact = 0;
      let pairs = 0;
      let withinOne = 0;
      let graderPairs = 0;
      let graderWithinOne = 0;
      for (const o of operator.filter((x) => x.criterion === criterion)) {
        const own = grades.filter(
          (g) =>
            g.group === o.group &&
            g.criterion === criterion &&
            g.round === latest.get(key(g)),
        );
        const scores = [...PassRules.perGrader(own).values()];
        for (const score of scores) {
          pairs += 1;
          if (score === o.score) exact += 1;
          if (Math.abs(score - o.score) <= 1) withinOne += 1;
        }
        for (let i = 0; i < scores.length; i++)
          for (let j = i + 1; j < scores.length; j++) {
            graderPairs += 1;
            if (Math.abs((scores[i] ?? 0) - (scores[j] ?? 0)) <= 1)
              graderWithinOne += 1;
          }
      }
      return {
        criterion,
        exact,
        graderPairs,
        graderWithinOne,
        pairs,
        withinOne,
      };
    });
  }

  /** Read one question's agreement as one of the three outcomes. */
  static reading(a: Agreement): Reading {
    if (a.pairs > 0 && a.withinOne / a.pairs >= AGREEMENT_TARGET)
      return "operator";
    if (
      a.graderPairs > 0 &&
      a.graderWithinOne / a.graderPairs >= AGREEMENT_TARGET
    )
      return "habit";
    return "none";
  }

  /**
   * Read the operator's scores back from a filled sheet. Empty cells are
   * skipped. A score of 2 or 3 without a quote is an error.
   */
  static parse(sheet: string): CalibrationScore[] {
    const out: CalibrationScore[] = [];
    let group: string | undefined;
    for (const line of sheet.split("\n")) {
      const heading = /^## ([EFST]-\d+)\b/.exec(line);
      if (heading) {
        group = heading[1];
        continue;
      }
      const row = /^\|\s*(B[1-8])\s*\|\s*([0-3])\s*\|([^|]*)\|/.exec(line);
      if (!row || !group) continue;
      const score = Number(row[2]);
      if (score >= 2 && !(row[3] ?? "").trim())
        throw new Error(
          `calibration sheet: ${group} ${row[1]} scores ${score} with no quote`,
        );
      out.push({ criterion: row[1] as Criterion, group, score });
    }
    return out;
  }

  /**
   * Write the sheet for `count` groups picked by `random`, which `seed`
   * started. It shows each group's nodes exactly as the graders read them,
   * with empty score cells and no grader scores. Groups in `shown` are left
   * out, because the shape view already prints their grader scores and the
   * operator would not score them blind.
   */
  static sheet(groups: ParentGroup[], options: SheetOptions): string {
    const shown = options.shown ?? new Set<string>();
    const pool = groups.filter((g) => !shown.has(g.parent.id));
    const picked: ParentGroup[] = [];
    while (picked.length < options.count && pool.length > 0) {
      const [g] = pool.splice(Math.floor(options.random() * pool.length), 1);
      if (g) picked.push(g);
    }
    picked.sort((a, b) => PassRules.byGroupId(a.parent.id, b.parent.id));
    const lines = [
      "# Calibration Sheet",
      "",
      `Score each group on B1 to B8 with 0, 1, 2 or 3, as the [shape rubric](${RUBRIC_URL}) says, and follow [Calibration for Agent Grading](${PRACTICE_URL}). Score every group before you read the shape view or the grades. A score of 2 or 3 needs a quote from the group that shows it.`,
      "",
      `The graders read the same nodes, the whole \`tree.yaml\` and \`sources.yaml\`, which sit beside this sheet. ${picked.length} groups, picked at random with seed ${options.seed} from those whose grader scores the shape view does not print.`,
      "",
    ];
    for (const g of picked) {
      lines.push(
        `## ${g.parent.id} ${g.parent.title}`,
        "",
        "```yaml",
        stringify([g.parent, ...g.children]).trimEnd(),
        "```",
        "",
        "| Criterion | Score | Quote |",
        "| --------- | ----- | ----- |",
      );
      for (const c of GROUP_CRITERIA) lines.push(`| ${c} | | |`);
      lines.push("");
    }
    return lines.join("\n");
  }
}
