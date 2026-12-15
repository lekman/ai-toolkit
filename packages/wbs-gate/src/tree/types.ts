/** The four levels of a work breakdown tree. */
export type NodeType = "epic" | "feature" | "story" | "task";

/** The path a leaf takes through the factory. */
export type Pipeline = "exploration" | "fleet" | "pull-request" | "release";

/** S is under a day of agent work, M is one pull request, L is more than one. */
export type Size = "L" | "M" | "S";

/** A value or adoption measure on an epic. */
export interface Measure {
  measure?: string;
  read_on?: string;
  target?: string;
  today?: string;
}

/** One node of `tree.yaml`. */
export interface TreeNode {
  adoption_measure?: Measure;
  covers?: string[];
  depends_on?: string[];
  id: string;
  issue?: number;
  non_goals?: string[];
  outcome: string;
  parent: null | string;
  pipeline?: Pipeline;
  size?: Size;
  title: string;
  type: NodeType;
  value_measure?: Measure;
}

/** The whole of `tree.yaml`. */
export interface Tree {
  baseline?: { approved_by: string; approved_on: string };
  delivery: string;
  nodes: TreeNode[];
  version: number;
}

/** One source item from `sources.yaml`. */
export interface SourceItem {
  /** The acceptance criteria that satisfy this item, such as "#388 AC-5". */
  criteria?: string[];
  from: string;
  id: string;
  text: string;
}

/** The whole of `sources.yaml`. */
export interface Sources {
  sources: SourceItem[];
}

/** The ids of the scripted checks, Part A of the shape rubric. */
export type CheckId =
  | "A1"
  | "A2"
  | "A3"
  | "A4"
  | "A5"
  | "A6"
  | "A7"
  | "A8"
  | "A9"
  | "A10"
  | "A11"
  | "A12";

/** One failed scripted check. `node` is the node or source id it is about. */
export interface CheckFailure {
  check: CheckId;
  message: string;
  node: string;
}

/** A parent and its direct children: the unit that graders score. */
export interface ParentGroup {
  children: TreeNode[];
  parent: TreeNode;
}

/** The two files of a delivery, before they are checked. */
export interface RawDelivery {
  sources: unknown;
  tree: unknown;
}

/** How strictly to check. */
export interface CheckOptions {
  /**
   * Stage 1: the tree holds epics only. Skips the rules that need features
   * and leaves (A5 and A8 on epics, and feature coverage in A10).
   */
  epicsOnly?: boolean;
}

/** A checked delivery: the parsed files and every failed check. */
export interface CheckResult {
  failures: CheckFailure[];
  sources?: Sources;
  tree?: Tree;
}
