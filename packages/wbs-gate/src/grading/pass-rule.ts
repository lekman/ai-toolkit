import type {
  Criterion,
  CriterionResult,
  GradeRecord,
  GroupResult,
  PassRule,
} from "./types";

import { TREE_GROUP } from "./types";

/** The criteria scored on each parent group. */
export const GROUP_CRITERIA: Criterion[] = [
  "B1",
  "B2",
  "B3",
  "B4",
  "B5",
  "B6",
  "B7",
  "B8",
];

/** The criteria scored once on the whole tree. */
export const TREE_CRITERIA: Criterion[] = ["B9", "B10"];

/** The pass rule of the shape rubric, applied to grade records. */
export class PassRules {
  /**
   * Judge every group in the records. For each group, each grader's latest
   * round counts, so a regrade by some graders does not erase the others'
   * scores. When a grader scored one criterion more than once in a round
   * (one score per node), its lowest score counts.
   */
  static judge(records: GradeRecord[]): GroupResult[] {
    const latest = new Map<string, number>();
    for (const r of records) {
      const key = `${r.group}\u0000${r.grader}`;
      latest.set(key, Math.max(latest.get(key) ?? 0, r.round));
    }
    const groups = [...new Set(records.map((r) => r.group))].sort(
      PassRules.byGroupId,
    );
    return groups.map((group) => {
      const own = records.filter(
        (r) =>
          r.group === group &&
          r.round === latest.get(`${group}\u0000${r.grader}`),
      );
      const round = Math.max(...own.map((r) => r.round));
      const criteria = (
        group === TREE_GROUP ? TREE_CRITERIA : GROUP_CRITERIA
      ).map((c) =>
        PassRules.criterion(
          c,
          own.filter((r) => r.criterion === c),
        ),
      );
      const failed = criteria.flatMap((c) => c.failed);
      const graders = new Set(own.map((r) => r.grader)).size;
      const route =
        failed.length === 0
          ? "pass"
          : failed.some((f) => f !== 3)
            ? "writer"
            : "operator";
      return {
        criteria,
        graders,
        group,
        passed: route === "pass",
        round,
        route,
      };
    });
  }

  /** The median of a list of numbers; 0 for an empty list. */
  static median(values: number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? (sorted[mid] as number)
      : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  }

  /** Sort group ids as E-2 before E-10, and TREE last. */
  static byGroupId(a: string, b: string): number {
    const key = (id: string): [number, string, number] => {
      if (id === TREE_GROUP) return [1, "", 0];
      const [p = "", n = "0"] = id.split("-");
      return [0, p, Number(n)];
    };
    const [ax, ap, an] = key(a);
    const [bx, bp, bn] = key(b);
    return ax - bx || ap.localeCompare(bp) || an - bn;
  }

  /** Each grader's score on a criterion: its lowest when it gave several. */
  static perGrader(records: GradeRecord[]): Map<string, number> {
    const out = new Map<string, number>();
    for (const r of records)
      out.set(r.grader, Math.min(out.get(r.grader) ?? 3, r.score));
    return out;
  }

  private static criterion(
    criterion: Criterion,
    records: GradeRecord[],
  ): CriterionResult {
    const scores = [...PassRules.perGrader(records).values()];
    const failed: PassRule[] = [];
    if (scores.length === 0)
      return { criterion, failed: [2], gap: 0, median: 0, records };
    const median = PassRules.median(scores);
    const gap = Math.max(...scores) - Math.min(...scores);
    if (scores.includes(0)) failed.push(1);
    if (median < 2) failed.push(2);
    if (gap >= 2) failed.push(3);
    return { criterion, failed, gap, median, records };
  }
}
