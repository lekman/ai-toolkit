import { createHash } from "node:crypto";

import type { ParentGroup, Sources, Tree, TreeNode } from "../tree";
import type { EligibilityInput, Eligible, GradeRecord, Skipped } from "./types";

import { Trees } from "../tree";
import { TREE_GROUP } from "./types";

/**
 * Decides which groups can be compared with the graders: a group needs
 * grades from as many graders as the process gives it, and its content
 * must be what they graded.
 */
export class Eligibility {
  /**
   * Each group's hash in a tree, by parent id. The hash covers what a
   * grader reads for the group: the parent, its children, the leaves under
   * each child with their sizes, and the text of every source item the
   * group covers. Issue numbers are left out, because they change no
   * wording.
   */
  static hashes(tree: Tree, sources?: Sources): Map<string, string> {
    const text = new Map(
      (sources?.sources ?? []).map((s) => [s.id, s.text] as const),
    );
    const strip = (n: TreeNode) => ({ ...n, issue: undefined });
    return new Map(
      Trees.groups(tree).map((g) => {
        const nodes = [g.parent, ...g.children];
        const seen = new Set(nodes.map((n) => n.id));
        for (const c of g.children)
          for (const leaf of Trees.leavesUnder(tree, c.id))
            if (!seen.has(leaf.id)) {
              seen.add(leaf.id);
              nodes.push(leaf);
            }
        const covers = [...new Set(nodes.flatMap((n) => n.covers ?? []))]
          .sort()
          .map((id) => ({ id, text: text.get(id) }));
        const content = Eligibility.stable({
          covers,
          nodes: nodes.map(strip),
        });
        return [
          g.parent.id,
          createHash("sha256").update(content).digest("hex").slice(0, 16),
        ];
      }),
    );
  }

  /** How many graders the process gives a group: two when every child is a task, else three. */
  static graders(group: ParentGroup): number {
    return group.children.every((c) => c.type === "task") ? 2 : 3;
  }

  /**
   * The groups the sheet may draw from, in the tree's order, so the same
   * seed gives the same draw. With no grades at all, every group may be
   * drawn, so the sheet can be written before grading. Each grader's grades
   * from its latest round on a group, the round the agreement compares, are
   * checked against the group now: through the hash the grade carries, or
   * else through the graded tree given for that round. A grade with neither
   * leaves the group drawable and listed as unchecked.
   */
  static of(groups: ParentGroup[], input: EligibilityInput): Eligible {
    const byGroup = input.grades.filter((g) => g.group !== TREE_GROUP);
    if (byGroup.length === 0) return { groups, skipped: [], unchecked: [] };
    const all = new Set(byGroup.map((g) => g.grader)).size;
    const now = Eligibility.hashes(input.tree, input.sources);
    const trees = (input.graded ?? []).map((g) => ({
      ...g,
      hashes: Eligibility.hashes(g.tree, input.sources),
    }));
    const eligible: ParentGroup[] = [];
    const skipped: Skipped[] = [];
    const unchecked: string[] = [];
    for (const g of groups) {
      const id = g.parent.id;
      const mine = byGroup.filter((r) => r.group === id);
      const graders = [...new Set(mine.map((r) => r.grader))].sort();
      const needed = Math.min(Eligibility.graders(g), all);
      if (graders.length < needed) {
        skipped.push({
          group: id,
          reason:
            graders.length === 0
              ? "has no grades"
              : `has grades from ${graders.join(", ")} only, and needs ${needed} graders`,
        });
        continue;
      }
      let why = "";
      let checked = true;
      for (const r of Eligibility.latest(mine)) {
        const tree = trees.find((t) => r.round >= t.from && r.round <= t.to);
        const then = r.hash ?? tree?.hashes.get(id);
        if (r.hash === undefined && !tree) checked = false;
        else if (then === undefined)
          why = `is not in the tree graded in round ${r.round}`;
        else if (then !== now.get(id))
          why = `changed since ${r.grader} graded it in round ${r.round}`;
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

  /** Each grader's grades from that grader's latest round, as the agreement reads them. */
  private static latest(grades: GradeRecord[]): GradeRecord[] {
    const last = new Map<string, number>();
    for (const r of grades)
      last.set(r.grader, Math.max(last.get(r.grader) ?? 0, r.round));
    return grades.filter((r) => last.get(r.grader) === r.round);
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
