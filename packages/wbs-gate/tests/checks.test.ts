import { describe, expect, test } from "bun:test";

import type { CheckId, Sources, Tree, TreeNode } from "../src/tree";

import { Checks } from "../src/tree";
import { lendingSources, lendingTree } from "./fixtures";

function node(tree: Tree, id: string): TreeNode {
  const n = tree.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`no ${id}`);
  return n;
}

function failing(tree: Tree, sources: Sources = lendingSources()): string[] {
  return Checks.run({ sources, tree }).failures.map(
    (f) => `${f.check} ${f.node}`,
  );
}

describe("Checks", () => {
  test("the lending tree passes every check", () => {
    expect(
      Checks.run({ sources: lendingSources(), tree: lendingTree() }).failures,
    ).toEqual([]);
  });

  test("a source item may list the criteria that satisfy it", () => {
    const sources = lendingSources();
    const first = sources.sources[0];
    if (first) first.criteria = ["#388 AC-5", "#401 D-2"];
    expect(Checks.run({ sources, tree: lendingTree() }).failures).toEqual([]);
  });

  const cases: [CheckId, string, (t: Tree, s: Sources) => void, string][] = [
    [
      "A1",
      "a node has an unknown type",
      (t) => {
        (node(t, "S-1") as { type: string }).type = "chore";
      },
      "A1 tree.yaml",
    ],
    [
      "A1",
      "a source item has no text",
      (_t, s) => {
        delete (s.sources[0] as { text?: string }).text;
      },
      "A1 sources.yaml",
    ],
    [
      "A1",
      "a source item names a criterion without its issue",
      (_t, s) => {
        (s.sources[0] as { criteria?: string[] }).criteria = ["AC-5"];
      },
      "A1 sources.yaml",
    ],
    [
      "A2",
      "two nodes share an id",
      (t) => {
        node(t, "S-2").id = "S-1";
      },
      "A2 S-1",
    ],
    [
      "A2",
      "an id does not match its type",
      (t) => {
        node(t, "T-2").type = "story";
      },
      "A2 T-2",
    ],
    [
      "A3",
      "a story sits under an epic",
      (t) => {
        node(t, "S-6").parent = "E-2";
      },
      "A3 S-6",
    ],
    [
      "A3",
      "a parent does not exist",
      (t) => {
        node(t, "S-6").parent = "F-9";
      },
      "A3 S-6",
    ],
    [
      "A4",
      "two stories depend on each other",
      (t) => {
        node(t, "S-1").depends_on = ["S-2"];
      },
      "A4 S-1",
    ],
    [
      "A4",
      "two features depend on each other through a child",
      (t) => {
        node(t, "F-2").depends_on = ["F-1"];
        node(t, "S-1").depends_on = ["S-3"];
      },
      "A4 F-1",
    ],
    [
      "A4",
      "a story depends on its parent",
      (t) => {
        node(t, "S-5").depends_on = ["F-3"];
      },
      "A4 S-5",
    ],
    [
      "A5",
      "a feature has one child",
      (t) => {
        t.nodes = t.nodes.filter((n) => n.id !== "S-6");
      },
      "A5 F-3",
    ],
    [
      "A6",
      "an epic's target is empty",
      (t) => {
        (node(t, "E-1").value_measure as { target: string }).target = " ";
      },
      "A6 E-1",
    ],
    [
      "A7",
      "a feature has no non-goal",
      (t) => {
        node(t, "F-2").non_goals = [];
      },
      "A7 F-2",
    ],
    [
      "A8",
      "a leaf has no size",
      (t) => {
        delete node(t, "S-4").size;
      },
      "A8 S-4",
    ],
    [
      "A9",
      "a leaf is size L",
      (t) => {
        node(t, "S-7").size = "L";
      },
      "A9 S-7",
    ],
    [
      "A10",
      "a source item is covered by no feature",
      (t) => {
        node(t, "F-3").covers = ["SRC-1"];
        node(t, "F-4").covers = ["SRC-1"];
        node(t, "E-2").covers = ["SRC-1", "SRC-2"];
      },
      "A10 SRC-2",
    ],
    [
      "A10",
      "an epic covers an item none of its own features covers",
      (t) => {
        node(t, "E-1").covers = ["SRC-1", "SRC-2"];
      },
      "A10 E-1",
    ],
    [
      "A11",
      "a feature covers what its epic does not",
      (t) => {
        node(t, "F-1").covers = ["SRC-1", "SRC-2"];
      },
      "A11 F-1",
    ],
    [
      "A12",
      "an outcome has two sentences",
      (t) => {
        node(t, "S-3").outcome = "The loan closes. The member is told.";
      },
      "A12 S-3",
    ],
    [
      "A12",
      "two siblings share a title",
      (t) => {
        node(t, "S-4").title = "close a loan when the book is dropped";
      },
      "A12 S-4",
    ],
    [
      "A12",
      "a title is longer than 80 characters",
      (t) => {
        node(t, "S-4").title = "x".repeat(81);
      },
      "A12 S-4",
    ],
  ];

  for (const [check, what, change, expected] of cases) {
    test(`${check} fails when ${what}`, () => {
      const tree = lendingTree();
      const sources = lendingSources();
      change(tree, sources);
      expect(failing(tree, sources)).toContain(expected);
    });
  }

  test("A1 stops the other checks", () => {
    const tree = lendingTree();
    (node(tree, "S-1") as { size: string }).size = "XL";
    node(tree, "S-2").parent = "F-9";
    expect(failing(tree).every((f) => f.startsWith("A1 "))).toBe(true);
  });

  test("A8 fails when a feature is a leaf", () => {
    const tree = lendingTree();
    tree.nodes = tree.nodes.filter((n) => n.parent !== "F-4");
    expect(failing(tree)).toContain("A8 F-4");
  });

  test("pipeline is optional on a leaf", () => {
    const tree = lendingTree();
    delete node(tree, "S-1").pipeline;
    expect(failing(tree)).toEqual([]);
  });

  test("format puts the check id first, then the node id", () => {
    expect(
      Checks.format({ check: "A5", message: "has 1 child", node: "F-3" }),
    ).toBe("A5 F-3: has 1 child");
  });

  test("isOneSentence accepts one sentence and refuses two or none", () => {
    expect(Checks.isOneSentence("A member can borrow a book.")).toBe(true);
    expect(Checks.isOneSentence("A member can borrow a book")).toBe(false);
    expect(Checks.isOneSentence("A member borrows. Staff see it.")).toBe(false);
  });

  test("isOneSentence accepts abbreviations and a closing quotation mark", () => {
    expect(Checks.isOneSentence("Dr. Smith can approve the loan.")).toBe(true);
    expect(Checks.isOneSentence('The page displays "Loan approved."')).toBe(
      true,
    );
    expect(
      Checks.isOneSentence("Staff see open items, e.g. Overdue loans."),
    ).toBe(true);
    expect(
      Checks.isOneSentence('The member is told "Loan approved." Staff see it.'),
    ).toBe(false);
  });

  test("--epics-only accepts a tree of epics alone", () => {
    const tree = lendingTree();
    tree.nodes = tree.nodes.filter((n) => n.type === "epic");
    expect(failing(tree).length).toBeGreaterThan(0);
    expect(
      Checks.run({ sources: lendingSources(), tree }, { epicsOnly: true })
        .failures,
    ).toEqual([]);
  });
});
