import type { ParentGroup, Sources, Tree, TreeNode } from "../tree";

/** The judged criteria, Part B of the shape rubric. */
export type Criterion =
  "B1" | "B10" | "B2" | "B3" | "B4" | "B5" | "B6" | "B7" | "B8" | "B9";

/** The group id that the whole-tree criteria B9 and B10 are scored on. */
export const TREE_GROUP = "TREE";

/** One line of `grades.jsonl`: one grader's score on one criterion. */
export interface GradeRecord {
  criterion: Criterion;
  fix?: string;
  grader: string;
  group: string;
  /** The hash of the group's content when it was graded; see Eligibility.hash. */
  hash?: string;
  model: string;
  node: string;
  quote: string;
  reason: string;
  round: number;
  run: string;
  score: 0 | 1 | 2 | 3;
}

/** One line of `decisions.jsonl`: what the operator decided for a group. */
export interface DecisionRecord {
  differs: boolean;
  graders: string;
  group: string;
  operator: string;
}

/** Why a criterion failed the pass rule, by rule number. */
export type PassRule = 1 | 2 | 3;

/** One criterion of one group, judged by the pass rule. */
export interface CriterionResult {
  criterion: Criterion;
  failed: PassRule[];
  gap: number;
  median: number;
  records: GradeRecord[];
}

/** One parent group (or the whole tree), judged by the pass rule. */
export interface GroupResult {
  criteria: CriterionResult[];
  graders: number;
  group: string;
  passed: boolean;
  round: number;
  /** Back to the writer (rule 1 or 2), to the operator (rule 3 only), or none. */
  route: "operator" | "pass" | "writer";
}

/** How sure the scorer is of one group's scores. */
export type Confidence = "high" | "low" | "medium";

/** One score from a filled calibration sheet. */
export interface CalibrationScore {
  /** The confidence the scorer gave the whole group, when given. */
  confidence?: Confidence;
  criterion: Criterion;
  group: string;
  /** The scorer's note: the quote, or the reason for N/A. */
  note?: string;
  /** 0 to 3, or null for N/A: the question does not apply, so it is left out of agreement. */
  score: null | number;
}

/** One filled calibration sheet. */
export interface ScorerSheet {
  /** How many rows have no score. */
  blank?: number;
  /** The model that scored the sheet, when the sheet names it. */
  model?: string;
  /** The scorer's name, which is the sheet's file name. */
  name: string;
  scores: CalibrationScore[];
}

/** One group and criterion that one side passes and another fails. */
export interface Difference {
  criterion: Criterion;
  /** The graders' latest scores, judged by the pass rule, when there are any. */
  graders?: CriterionResult;
  group: string;
  scorers: { name: string; note?: string; score: number }[];
}

/** What the referee ruled on one difference. */
export interface Ruling {
  criterion: Criterion;
  /** The evidence for pass or fail, or the question the operator decides. */
  evidence: string;
  group: string;
  ruling: "fail" | "open" | "operator" | "pass";
}

/** One planted defect, as the seeding step records it. */
export interface PlantedDefect {
  criterion: Criterion;
  group: string;
  kind:
    | "activity-outcome"
    | "duplicate-sibling"
    | "non-goal-child"
    | "removed-child"
    | "task-as-story";
  node: string;
}

/** A node another node depends on, with its title. */
export interface DependencyView {
  id: string;
  title: string;
}

/** A leaf under a picked group's child, with the nodes it depends on. */
export interface LeafView {
  dependsOn: DependencyView[];
  node: TreeNode;
}

/** One child of a picked group, with what the calibration sheet shows about it. */
export interface ChildView {
  dependsOn: DependencyView[];
  leaves: LeafView[];
  node: TreeNode;
}

/** One picked group, with everything needed to score it on the calibration sheet. */
export interface GroupView {
  children: ChildView[];
  covers: { from?: string; id: string; text?: string }[];
  /** The parent's own dependencies, which apply to every child. */
  dependsOn: DependencyView[];
  notApplicable: Partial<Record<Criterion, string>>;
  parent: TreeNode;
}

/** The tree that grades of these rounds were given on. */
export interface GradedTree {
  /** The first round, inclusive. */
  from: number;
  /** The last round, inclusive. */
  to: number;
  tree: Tree;
}

/** What eligibility is decided from. */
export interface EligibilityInput {
  /** The trees older grades without a hash were given on, by round. */
  graded?: GradedTree[];
  grades: GradeRecord[];
  /** The source items, whose text is part of a group's hash. */
  sources?: Sources;
  /** The tree now. */
  tree: Tree;
}

/** A group the calibration sheet leaves out, and why. */
export interface Skipped {
  group: string;
  reason: string;
}

/** Which groups the calibration sheet may draw from. */
export interface Eligible {
  groups: ParentGroup[];
  /** Groups whose grades carry no hash, when no graded tree was given to check them against. */
  unchecked: string[];
  skipped: Skipped[];
}
