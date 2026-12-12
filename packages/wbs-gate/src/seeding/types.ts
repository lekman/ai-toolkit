import type { PlantedDefect } from "../grading";
import type { Tree } from "../tree";

/** A tree with five planted defects, and the record of where they are. */
export interface SeededTree {
  planted: PlantedDefect[];
  tree: Tree;
}
