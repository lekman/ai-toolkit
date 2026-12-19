import type { Tree } from "../tree";
import type { ClosesResult } from "./types";

/**
 * The rule that every pull request delivers planned work: it must close the
 * issue of at least one leaf of the approved tree.
 */
export class Closes {
  /**
   * Judge pull request `pr` from the numbers of the issues it closes.
   * A leaf is a node with no children.
   */
  static judge(tree: Tree, closing: number[], pr: number): ClosesResult {
    const parents = new Set(tree.nodes.map((n) => n.parent));
    const leaves = tree.nodes.filter(
      (n) => !parents.has(n.id) && n.issue !== undefined,
    );
    if (leaves.length === 0)
      return {
        message:
          "no leaf in tree.yaml has an issue number; this rule applies after the operator approves the shape and the issues exist",
        ok: false,
      };
    const hits = leaves.filter((n) => closing.includes(n.issue as number));
    if (hits.length > 0)
      return {
        message: `ok: pull request #${pr} closes ${hits
          .map((n) => `#${n.issue} (${n.type}: ${n.title})`)
          .join(", ")}`,
        ok: true,
      };
    const byIssue = new Map(tree.nodes.map((n) => [n.issue, n]));
    const known = closing
      .map((number) => byIssue.get(number))
      .filter((n) => n !== undefined);
    const why =
      closing.length === 0
        ? "it closes no issue; add a line such as `Closes #123` to its description"
        : known.length > 0
          ? `${known
              .map(
                (n) => `#${n.issue} is ${n.type} ${n.id}, which has children`,
              )
              .join("; ")}; close one of its stories or tasks`
          : `${closing.map((n) => `#${n}`).join(", ")} ${
              closing.length === 1 ? "is" : "are"
            } not in the tree; add the work to the tree first`;
    return {
      message: `pull request #${pr} closes no leaf issue of the tree: ${why}`,
      ok: false,
    };
  }
}
