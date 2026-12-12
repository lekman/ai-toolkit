import type { Tree, TreeNode } from "../tree";
import type { GroupResult } from "./types";

import { Trees } from "../tree";

/** `shape.md`: the tree at a glance, then one epic at a time. */
export class ShapeView {
  /** Render the shape view from the tree and the judged groups. */
  static render(tree: Tree, results: GroupResult[]): string {
    const byGroup = new Map(results.map((r) => [r.group, r]));
    const epics = tree.nodes.filter((n) => n.type === "epic");
    const lines = [
      `# Shape: ${tree.delivery}`,
      "",
      `Tree version ${tree.version}. Generated from \`tree.yaml\`; do not edit by hand.`,
      "",
      "| Epic | Title | Features | Leaves | Sizes | Passed |",
      "| ---- | ----- | -------- | ------ | ----- | ------ |",
    ];
    for (const e of epics) {
      const features = Trees.childrenOf(tree, e.id).filter(
        (n) => n.type === "feature",
      ).length;
      const leaves = Trees.leavesUnder(tree, e.id);
      lines.push(
        `| ${e.id} | ${ShapeView.cell(e.title)} | ${features} | ${leaves.length} | ${ShapeView.sizes(leaves)} | ${ShapeView.passed(tree, e.id, byGroup)} |`,
      );
    }
    lines.push("");
    for (const e of epics) {
      lines.push(`## ${e.id} ${e.title}`, "", e.outcome, "");
      for (const [n, depth] of Trees.outline(tree, e.id)) {
        const detail = [n.type, n.pipeline, n.size].filter(Boolean).join(", ");
        lines.push(`${"  ".repeat(depth)}- **${n.id}** ${n.title} (${detail})`);
      }
      lines.push("");
    }
    lines.push(...ShapeView.problems(results));
    return lines.join("\n");
  }

  private static cell(text: string): string {
    return text.replaceAll("|", "\\|");
  }

  private static passed(
    tree: Tree,
    epic: string,
    byGroup: Map<string, GroupResult>,
  ): string {
    const under = new Set([epic, ...Trees.descendantsOf(tree, epic)]);
    const current = Trees.groups(tree)
      .map((g) => g.parent.id)
      .filter((id) => under.has(id));
    const judged = current
      .map((id) => byGroup.get(id))
      .filter((r): r is GroupResult => r !== undefined);
    const groups = current.length;
    if (judged.length === 0) return "not graded";
    if (judged.some((r) => r.route === "writer")) return "no";
    if (judged.some((r) => r.route === "operator")) return "operator";
    return judged.length < groups
      ? `partly (${judged.length} of ${groups} groups)`
      : "yes";
  }

  private static problems(results: GroupResult[]): string[] {
    const open = results.filter((r) => r.route === "operator");
    const failed = results.filter((r) => r.route === "writer");
    const lines = ["## Open Disagreements", ""];
    if (open.length === 0) lines.push("None.", "");
    for (const r of open) lines.push(...ShapeView.quotes(r, [3]));
    lines.push("## Failed Groups", "");
    if (failed.length === 0) lines.push("None.", "");
    for (const r of failed) lines.push(...ShapeView.quotes(r, [1, 2, 3]));
    return lines;
  }

  private static quotes(r: GroupResult, rules: number[]): string[] {
    const lines = [`### ${r.group}, round ${r.round}`, ""];
    for (const c of r.criteria.filter((x) =>
      x.failed.some((f) => rules.includes(f)),
    )) {
      lines.push(
        `- **${c.criterion}**: median ${c.median}, gap ${c.gap}, rule ${c.failed.join(" and ")}`,
      );
      for (const g of [...c.records].sort((a, b) =>
        a.grader.localeCompare(b.grader),
      )) {
        const fix = g.fix ? ` Fix: ${g.fix}` : "";
        lines.push(
          `  - ${g.grader} gave ${g.score} on ${g.node}: "${g.quote}" ${g.reason}${fix}`,
        );
      }
    }
    lines.push("");
    return lines;
  }

  private static sizes(leaves: TreeNode[]): string {
    const count = (s: string): number =>
      leaves.filter((l) => l.size === s).length;
    return ["S", "M", "L"].map((s) => `${count(s)}${s}`).join(" ");
  }
}
