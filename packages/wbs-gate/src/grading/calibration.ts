import type { ParentGroup } from "../tree";
import type { CalibrationScore, Criterion, GradeRecord } from "./types";

import { PassRules } from "./pass-rule";
import { GROUP_CRITERIA } from "./pass-rule";

/** Where the rubric is published, so a sheet copied into another repository still links to it. */
export const RUBRIC_URL =
  "https://github.com/lekman/ai-toolkit/blob/main/practices/factory/wbs/shape-rubric.md";

/** Agreement between the operator and the graders on one criterion. */
export interface Agreement {
  criterion: Criterion;
  exact: number;
  pairs: number;
  withinOne: number;
}

/** The calibration sheet: groups for the operator to score by hand. */
export class Calibration {
  /**
   * Agreement by criterion. Each operator score is compared with each
   * grader's score for the same group and criterion in that group's latest
   * round, so one operator score with three graders makes three pairs.
   */
  static agreement(
    operator: CalibrationScore[],
    grades: GradeRecord[],
  ): Agreement[] {
    const latest = new Map<string, number>();
    for (const g of grades)
      latest.set(g.group, Math.max(latest.get(g.group) ?? 0, g.round));
    return GROUP_CRITERIA.map((criterion) => {
      let exact = 0;
      let pairs = 0;
      let withinOne = 0;
      for (const o of operator.filter((x) => x.criterion === criterion)) {
        const own = grades.filter(
          (g) =>
            g.group === o.group &&
            g.criterion === criterion &&
            g.round === latest.get(o.group),
        );
        for (const score of PassRules.perGrader(own).values()) {
          pairs += 1;
          if (score === o.score) exact += 1;
          if (Math.abs(score - o.score) <= 1) withinOne += 1;
        }
      }
      return { criterion, exact, pairs, withinOne };
    });
  }

  /** Read the operator's scores back from a filled sheet. Empty cells are skipped. */
  static parse(sheet: string): CalibrationScore[] {
    const out: CalibrationScore[] = [];
    let group: string | undefined;
    for (const line of sheet.split("\n")) {
      const heading = /^## ([EFST]-\d+)\b/.exec(line);
      if (heading) {
        group = heading[1];
        continue;
      }
      const row = /^\|\s*(B[1-8])\s*\|\s*([0-3])\s*\|/.exec(line);
      if (row && group)
        out.push({
          criterion: row[1] as Criterion,
          group,
          score: Number(row[2]),
        });
    }
    return out;
  }

  /**
   * Write the sheet for `count` groups picked by `random`. It shows the
   * groups as written, with empty score cells and no grader scores. Groups
   * in `shown` are left out, because the shape view already prints their
   * grader scores and the operator would not score them blind.
   */
  static sheet(
    groups: ParentGroup[],
    count: number,
    random: () => number,
    shown: ReadonlySet<string> = new Set(),
  ): string {
    const pool = groups.filter((g) => !shown.has(g.parent.id));
    const picked: ParentGroup[] = [];
    while (picked.length < count && pool.length > 0) {
      const [g] = pool.splice(Math.floor(random() * pool.length), 1);
      if (g) picked.push(g);
    }
    picked.sort((a, b) => PassRules.byGroupId(a.parent.id, b.parent.id));
    const lines = [
      "# Calibration Sheet",
      "",
      `Score each group on B1 to B8 with 0, 1, 2 or 3, as the [shape rubric](${RUBRIC_URL}) says. Write the score in the empty cell, and score every group before you read the shape view or the grades. ${picked.length} groups, picked at random from those whose grader scores the shape view does not print.`,
      "",
    ];
    for (const g of picked) {
      lines.push(
        `## ${g.parent.id} ${g.parent.title}`,
        "",
        `${g.parent.outcome}`,
        "",
      );
      for (const c of g.children)
        lines.push(`- ${c.id} (${c.type}) ${c.title}: ${c.outcome}`);
      lines.push(
        "",
        "| Criterion | Score | Note |",
        "| --------- | ----- | ---- |",
      );
      for (const c of GROUP_CRITERIA) lines.push(`| ${c} | | |`);
      lines.push("");
    }
    return lines.join("\n");
  }
}
