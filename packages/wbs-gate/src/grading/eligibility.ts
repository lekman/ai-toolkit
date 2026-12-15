import { createHash } from "node:crypto";

import type { ParentGroup, Tree, TreeNode } from "../tree";
import type { Eligible, GradedTree, GradeRecord, Skipped } from "./types";

import { Trees } from "../tree";
import { TREE_GROUP } from "./types";

/**
 * Decides which groups can be compared with the graders: a group needs
 * grades from every grader, and its content must be what they graded.
 */
export class Eligibility {
  /**
   * A short hash of what a grader reads for a group: the parent and its
   * direct children, without the issue numbers, which change no wording.
   */
  static hash(group: ParentGroup): string {
    const strip = (n: TreeNode) => ({ ...n, issue: undefined });
    const text = Eligibility.stable([
      strip(group.parent),
      ...group.children.map(strip),
    ]);
    return createHash("sha256").update(text).digest("hex").slice(0, 16);
  }

  /** Each group's hash in a tree, by parent id. */
  static hashes(tree: Tree): Map<string, string> {
    return new Map(
      Trees.groups(tree).map((g) => [g.parent.id, Eligibility.hash(g)]),
    );
  }

  /**
   * The groups the sheet may draw from, in the tree's order, so the same
   * seed gives the same draw. With no grades at all, every group may be
   * drawn, so the sheet can be written before grading. Each grader's latest
   * grades of a group are compared with the group now: through the hash the
   * grade carries, or else through the graded tree given for its round.
   */
  static of(
    groups: ParentGroup[],
    grades: GradeRecord[],
    graded: GradedTree[] = [],
  ): Eligible {
    const byGroup = grades.filter((g) => g.group !== TREE_GROUP);
    if (byGroup.length === 0) return { groups, skipped: [], unchecked: [] };
    const graders = [...new Set(byGroup.map((g) => g.grader))].sort();
    const trees = graded.map((g) => ({
      ...g,
      hashes: Eligibility.hashes(g.tree),
    }));
    const eligible: ParentGroup[] = [];
    const skipped: Skipped[] = [];
    const unchecked: string[] = [];
    for (const g of groups) {
      const id = g.parent.id;
      const mine = byGroup.filter((r) => r.group === id);
      const missing = graders.filter((x) => !mine.some((r) => r.grader === x));
      if (missing.length > 0) {
        skipped.push({
          group: id,
          reason:
            missing.length === graders.length
              ? "has no grades"
              : `has no grades from ${missing.join(", ")}`,
        });
        continue;
      }
      const now = Eligibility.hash(g);
      let why = "";
      let checked = true;
      for (const r of Eligibility.latest(mine)) {
        const tree = trees.find((t) => r.round >= t.from && r.round <= t.to);
        const then = r.hash ?? tree?.hashes.get(id);
        if (r.hash === undefined && !tree) checked = false;
        else if (then === undefined)
          why = `is not in the tree graded in round ${r.round}`;
        else if (then !== now)
          why = `changed since ${r.grader} graded it in round ${r.round}, on ${r.run}`;
        if (why) break;
      }
      if (why) skipped.push({ group: id, reason: why });
      else {
        if (!checked) unchecked.push(id);
        eligible.push(g);
      }
    }
    return { groups: eligible, skipped, unchecked };
  }

  /** Each grader's grades from that grader's latest run on the group. */
  private static latest(grades: GradeRecord[]): GradeRecord[] {
    const last = new Map<string, string>();
    for (const r of grades)
      if ((last.get(r.grader) ?? "") < r.run) last.set(r.grader, r.run);
    return grades.filter((r) => last.get(r.grader) === r.run);
  }

  /** JSON with object keys sorted, so the same content always gives the same text. */
  private static stable(value: unknown): string {
    if (Array.isArray(value))
      return `[${value.map((v) => Eligibility.stable(v)).join(",")}]`;
    if (value && typeof value === "object")
      return `{${Object.keys(value)
        .sort()
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .map(
          (k) =>
            `${JSON.stringify(k)}:${Eligibility.stable((value as Record<string, unknown>)[k])}`,
        )
        .join(",")}}`;
    return JSON.stringify(value);
  }
}
