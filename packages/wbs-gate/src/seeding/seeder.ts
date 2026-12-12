import type { PlantedDefect } from "../grading";
import type { RawDelivery, Sources, Tree, TreeNode } from "../tree";
import type { SeededTree } from "./types";

import { Checks, Trees } from "../tree";

type Planter = (tree: Tree, random: () => number) => PlantedDefect | undefined;

const SWAPS: [RegExp, string][] = [
  [/\bshow(s)?\b/i, "display$1"],
  [/\bsee(s)?\b/i, "view$1"],
  [/\blist(s)?\b/i, "overview$1"],
  [/\badd(s)?\b/i, "create$1"],
  [/\bcheck(s)?\b/i, "verify$1"],
  [/\bopen(s)?\b/i, "access$1"],
  [/\bchange(s)?\b/i, "update$1"],
  [/\bremove(s)?\b/i, "delete$1"],
  [/\bsend(s)?\b/i, "deliver$1"],
  [/\bfind(s)?\b/i, "locate$1"],
];

/**
 * Copies a tree and plants one defect of each kind the graders should
 * catch. Each planted copy still passes Part A, so it reaches the graders.
 */
export class Seeder {
  /** A small seeded random number generator (mulberry32). */
  static random(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Reword a title so it reads as different work that is the same work. */
  static reword(title: string): string {
    for (const [pattern, replacement] of SWAPS) {
      if (pattern.test(title))
        return title.replace(pattern, (_m, s?: string) =>
          replacement.replace("$1", s ?? ""),
        );
    }
    return `Handle ${title.charAt(0).toLowerCase()}${title.slice(1)}`;
  }

  /**
   * Plant the five defects in random places. Throws when the tree has no
   * place for one of them that keeps Part A passing.
   */
  static seed(tree: Tree, sources: Sources, random: () => number): SeededTree {
    const copy = structuredClone(tree);
    // The defects with the fewest possible places go first.
    const planters: [PlantedDefect["kind"], Planter][] = [
      ["task-as-story", Seeder.relabel],
      ["removed-child", Seeder.removeChild],
      ["non-goal-child", Seeder.nonGoalChild],
      ["duplicate-sibling", Seeder.duplicate],
      ["activity-outcome", Seeder.activity],
    ];
    const planted: PlantedDefect[] = [];
    for (const [kind, plant] of planters) {
      let done = false;
      for (let attempt = 0; attempt < 50 && !done; attempt += 1) {
        const trial = structuredClone(copy);
        const defect = plant(trial, random);
        if (!defect || planted.some((p) => p.group === defect.group)) continue;
        if (!Seeder.keeps(trial, planted)) continue;
        const raw: RawDelivery = { sources, tree: trial };
        if (Checks.run(raw).failures.length > 0) continue;
        copy.nodes = trial.nodes;
        planted.push(defect);
        done = true;
      }
      if (!done)
        throw new Error(
          `No place for the ${kind} defect keeps the tree passing Part A`,
        );
    }
    return { planted, tree: copy };
  }

  /**
   * True when the trial still holds every earlier defect: its group, and its
   * node unless the defect is the removed node itself.
   */
  static keeps(trial: Tree, planted: PlantedDefect[]): boolean {
    const ids = new Set(trial.nodes.map((n) => n.id));
    return planted.every(
      (p) =>
        ids.has(p.group) && (p.kind === "removed-child" || ids.has(p.node)),
    );
  }

  private static activity(
    tree: Tree,
    random: () => number,
  ): PlantedDefect | undefined {
    const node = Seeder.pick(
      tree.nodes.filter((n) => n.parent !== null),
      random,
    );
    if (!node) return undefined;
    node.outcome = `Implement ${node.title.charAt(0).toLowerCase()}${node.title.slice(1)}.`;
    return {
      criterion: "B4",
      group: node.parent as string,
      kind: "activity-outcome",
      node: node.id,
    };
  }

  private static duplicate(
    tree: Tree,
    random: () => number,
  ): PlantedDefect | undefined {
    const node = Seeder.pick(
      tree.nodes.filter(
        (n) =>
          (n.type === "story" || n.type === "task") &&
          Trees.isLeaf(tree, n.id) &&
          Trees.childrenOf(tree, n.parent as string).length < 9,
      ),
      random,
    );
    if (!node) return undefined;
    const twin: TreeNode = {
      ...structuredClone(node),
      id: Trees.nextId(tree, node.id.charAt(0)),
      outcome: Seeder.reword(node.outcome),
      title: Seeder.reword(node.title),
    };
    tree.nodes.splice(tree.nodes.indexOf(node) + 1, 0, twin);
    return {
      criterion: "B3",
      group: node.parent as string,
      kind: "duplicate-sibling",
      node: twin.id,
    };
  }

  private static nonGoalChild(
    tree: Tree,
    random: () => number,
  ): PlantedDefect | undefined {
    const parent = Seeder.pick(
      tree.nodes.filter(
        (n) =>
          n.type === "feature" &&
          (n.non_goals ?? []).length > 0 &&
          Trees.childrenOf(tree, n.id).length < 9,
      ),
      random,
    );
    if (!parent) return undefined;
    const goal = Seeder.pick(parent.non_goals ?? [], random) as string;
    const text = goal.replace(/[.\s]+$/, "");
    const id = Trees.nextId(tree, "S");
    tree.nodes.push({
      id,
      outcome: `A user can use ${text.charAt(0).toLowerCase()}${text.slice(1)}.`,
      parent: parent.id,
      size: "M",
      title: text.slice(0, 80),
      type: "story",
      ...(Trees.childrenOf(tree, parent.id).some((c) => c.pipeline)
        ? { pipeline: "pull-request" as const }
        : {}),
    });
    return {
      criterion: "B2",
      group: parent.id,
      kind: "non-goal-child",
      node: id,
    };
  }

  private static pick<T>(items: T[], random: () => number): T | undefined {
    return items.length === 0
      ? undefined
      : items[Math.floor(random() * items.length)];
  }

  private static relabel(
    tree: Tree,
    random: () => number,
  ): PlantedDefect | undefined {
    const byId = Trees.index(tree);
    const task = Seeder.pick(
      tree.nodes.filter(
        (n) =>
          n.type === "task" &&
          byId.get(n.parent as string)?.type === "feature" &&
          Trees.childrenOf(tree, n.id).every((c) => c.type === "task"),
      ),
      random,
    );
    if (!task) return undefined;
    const oldId = task.id;
    const newId = Trees.nextId(tree, "S");
    task.type = "story";
    task.id = newId;
    for (const n of tree.nodes) {
      if (n.parent === oldId) n.parent = newId;
      if (n.depends_on)
        n.depends_on = n.depends_on.map((d) => (d === oldId ? newId : d));
    }
    return {
      criterion: "B6",
      group: task.parent as string,
      kind: "task-as-story",
      node: newId,
    };
  }

  private static removeChild(
    tree: Tree,
    random: () => number,
  ): PlantedDefect | undefined {
    const group = Seeder.pick(
      Trees.groups(tree).filter((g) => g.children.length >= 3),
      random,
    );
    if (!group) return undefined;
    const child = Seeder.pick(group.children, random) as TreeNode;
    const gone = Trees.descendantsOf(tree, child.id);
    gone.add(child.id);
    tree.nodes = tree.nodes.filter((n) => !gone.has(n.id));
    for (const n of tree.nodes)
      if (n.depends_on) n.depends_on = n.depends_on.filter((d) => !gone.has(d));
    return {
      criterion: "B1",
      group: group.parent.id,
      kind: "removed-child",
      node: child.id,
    };
  }
}
