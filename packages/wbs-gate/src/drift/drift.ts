import type { Tree, TreeNode } from "../tree";
import type { IssueSnapshot } from "./types";

import { Trees } from "../tree";

/** One way an issue differs from the approved baseline. */
export interface DriftLine {
  message: string;
  node: string;
}

/**
 * Compare the issues with the approved tree. After stage 7 the issues are
 * the source of truth, so a difference means the baseline is out of date or
 * an issue changed without a decision. Either way a person looks at it.
 */
export class Drift {
  /** Every difference between the baseline and the issues. */
  static compare(tree: Tree, issues: Map<number, IssueSnapshot>): DriftLine[] {
    const out: DriftLine[] = [];
    const byId = Trees.index(tree);
    for (const n of tree.nodes) {
      if (n.issue === undefined) {
        out.push({ message: "has no issue number", node: n.id });
        continue;
      }
      const issue = issues.get(n.issue);
      if (!issue) {
        out.push({ message: `issue #${n.issue} was not found`, node: n.id });
        continue;
      }
      out.push(...Drift.node(n, issue, byId));
    }
    return out;
  }

  /** The issue title without the form's prefix, such as `[Story] `. */
  static plainTitle(title: string): string {
    return title.replace(/^\[(Epic|Feature|Story|Task)\]\s*/i, "").trim();
  }

  private static node(
    n: TreeNode,
    issue: IssueSnapshot,
    byId: Map<string, TreeNode>,
  ): DriftLine[] {
    const out: DriftLine[] = [];
    const say = (message: string): void => {
      out.push({ message: `#${issue.number} ${message}`, node: n.id });
    };
    if (Drift.plainTitle(issue.title) !== n.title.trim())
      say(
        `title is "${Drift.plainTitle(issue.title)}"; the baseline says "${n.title}"`,
      );
    if (issue.type && issue.type.toLowerCase() !== n.type)
      say(`type is ${issue.type}; the baseline says ${n.type}`);
    if (issue.state === "closed" && issue.stateReason === "not_planned")
      say("was closed as not planned");
    const parentIssue =
      n.parent === null ? undefined : byId.get(n.parent)?.issue;
    if (parentIssue !== issue.parent) {
      say(
        `parent is ${issue.parent ? `#${issue.parent}` : "none"}; the baseline says ${parentIssue ? `#${parentIssue}` : "none"}`,
      );
    }
    return out;
  }
}
