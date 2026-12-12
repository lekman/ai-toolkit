import type { ParentGroup, Tree, TreeNode } from "./types";

/** Read-only questions about a tree's structure. */
export class Trees {
  /** Every node with `id` as its parent, in file order. */
  static childrenOf(tree: Tree, id: string): TreeNode[] {
    return tree.nodes.filter((n) => n.parent === id);
  }

  /** The ids of every node below `id`. */
  static descendantsOf(tree: Tree, id: string): Set<string> {
    const out = new Set<string>();
    const queue = [id];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      for (const child of Trees.childrenOf(tree, current)) {
        if (out.has(child.id)) continue;
        out.add(child.id);
        queue.push(child.id);
      }
    }
    return out;
  }

  /** The ids of every node above `id`, nearest first. Stops on a loop. */
  static ancestorsOf(tree: Tree, id: string): string[] {
    const byId = Trees.index(tree);
    const out: string[] = [];
    let parent = byId.get(id)?.parent ?? null;
    while (parent !== null && !out.includes(parent)) {
      out.push(parent);
      parent = byId.get(parent)?.parent ?? null;
    }
    return out;
  }

  /** The epic a node sits under, or the node itself when it is an epic. */
  static epicOf(tree: Tree, id: string): string | undefined {
    const chain = [id, ...Trees.ancestorsOf(tree, id)];
    const byId = Trees.index(tree);
    return chain.find((c) => byId.get(c)?.type === "epic");
  }

  /** Every parent group: each node that has children, with those children. */
  static groups(tree: Tree): ParentGroup[] {
    return tree.nodes
      .map((parent) => ({
        children: Trees.childrenOf(tree, parent.id),
        parent,
      }))
      .filter((g) => g.children.length > 0);
  }

  /** Nodes by id. The first node wins when an id repeats. */
  static index(tree: Tree): Map<string, TreeNode> {
    const map = new Map<string, TreeNode>();
    for (const n of tree.nodes) if (!map.has(n.id)) map.set(n.id, n);
    return map;
  }

  /** The nodes below `id` in outline order, each with its depth from 0. */
  static outline(tree: Tree, id: string, depth = 0): [TreeNode, number][] {
    return Trees.childrenOf(tree, id).flatMap((child): [TreeNode, number][] => [
      [child, depth],
      ...Trees.outline(tree, child.id, depth + 1),
    ]);
  }

  /** True when no node has this node as its parent. */
  static isLeaf(tree: Tree, id: string): boolean {
    return !tree.nodes.some((n) => n.parent === id);
  }

  /** The leaves under a node, or the node itself when it is a leaf. */
  static leavesUnder(tree: Tree, id: string): TreeNode[] {
    const ids = Trees.descendantsOf(tree, id);
    ids.add(id);
    return tree.nodes.filter((n) => ids.has(n.id) && Trees.isLeaf(tree, n.id));
  }

  /** The next free id for a type, such as `S-25` after `S-24`. */
  static nextId(tree: Tree, prefix: string): string {
    const used = tree.nodes
      .map((n) => n.id)
      .filter((id) => id.startsWith(`${prefix}-`))
      .map((id) => Number(id.slice(prefix.length + 1)));
    return `${prefix}-${Math.max(0, ...used) + 1}`;
  }
}
