import { describe, expect, test } from "bun:test";

import type { IssueSnapshot } from "../src/drift";
import type { Agreement } from "../src/grading";

import { Drift, GhIssueReader } from "../src/drift";
import {
  Calibration,
  PassRules,
  Records,
  Reports,
  RUBRIC_URL,
  ShapeView,
} from "../src/grading";
import { Seeder } from "../src/seeding";
import { Checks, Trees } from "../src/tree";
import { allScores, grade, lendingSources, lendingTree } from "./fixtures";

describe("PassRules", () => {
  test("a group with every score 2 or 3 passes", () => {
    const [r] = PassRules.judge(allScores("F-1", 2));
    expect(r?.route).toBe("pass");
  });

  test("a single 0 sends the group back to the writer (rule 1)", () => {
    const records = allScores("F-1", 3).map((r) =>
      r.grader === "g2" && r.criterion === "B3"
        ? { ...r, fix: "Merge S-1 and S-2.", score: 0 as const }
        : r,
    );
    const [r] = PassRules.judge(records);
    expect(r?.route).toBe("writer");
    expect(r?.criteria.find((c) => c.criterion === "B3")?.failed).toContain(1);
  });

  test("a median below 2 sends the group back to the writer (rule 2)", () => {
    const [r] = PassRules.judge(allScores("F-1", 1));
    expect(r?.route).toBe("writer");
  });

  test("a gap of 2 with no 0 and a good median goes to the operator (rule 3)", () => {
    const records = allScores("F-1", 3).map((r) =>
      r.grader === "g3" && r.criterion === "B5"
        ? { ...r, fix: "Name the order.", score: 1 as const }
        : r,
    );
    const [r] = PassRules.judge(records);
    expect(r?.route).toBe("operator");
    expect(r?.criteria.find((c) => c.criterion === "B5")?.failed).toEqual([3]);
  });

  test("only the latest round counts", () => {
    const records = [
      ...allScores("F-1", 1),
      ...allScores("F-1", 3).map((r) => ({ ...r, round: 2 })),
    ];
    const [r] = PassRules.judge(records);
    expect(r?.round).toBe(2);
    expect(r?.passed).toBe(true);
  });

  test("a regrade by one grader keeps the other graders' latest scores", () => {
    const round1 = allScores("F-1", 3).map((r) =>
      r.grader === "g3" && r.criterion === "B5"
        ? { ...r, fix: "Name the order.", score: 1 as const }
        : r,
    );
    const g1Again = allScores("F-1", 3)
      .filter((r) => r.grader === "g1")
      .map((r) => ({ ...r, round: 2 }));
    const [r] = PassRules.judge([...round1, ...g1Again]);
    expect(r?.round).toBe(2);
    expect(r?.route).toBe("operator");
    expect(r?.graders).toBe(3);
  });

  test("a grader's lowest score counts when it scored a criterion per node", () => {
    const scores = PassRules.perGrader([
      grade({ score: 3 }),
      grade({ fix: "Split it.", node: "S-2", score: 1 }),
    ]);
    expect(scores.get("g1")).toBe(1);
  });

  test("the whole tree is judged on B9 and B10", () => {
    const [r] = PassRules.judge(allScores("TREE", 2, ["B9", "B10"]));
    expect(r?.criteria.map((c) => c.criterion)).toEqual(["B9", "B10"]);
    expect(r?.passed).toBe(true);
  });

  test("median and group order", () => {
    expect(PassRules.median([1, 3])).toBe(2);
    expect(PassRules.median([3, 1, 2])).toBe(2);
    expect(["TREE", "E-10", "E-2", "F-1"].sort(PassRules.byGroupId)).toEqual([
      "E-2",
      "E-10",
      "F-1",
      "TREE",
    ]);
  });
});

describe("Records", () => {
  test("a score of 0 or 1 without a fix is refused", () => {
    const line = JSON.stringify({ ...grade({ score: 1 }), fix: undefined });
    expect(() => Records.grades(line)).toThrow("needs a fix");
  });

  test("a score without a quotation is refused", () => {
    expect(() => Records.grades(JSON.stringify(grade({ quote: "" })))).toThrow(
      "quote is missing",
    );
  });

  test("records round-trip through JSON Lines", () => {
    const records = [grade({}), grade({ criterion: "B2" })];
    expect(Records.grades(Records.write(records))).toEqual(records);
  });
});

describe("Records.current", () => {
  test("drops grades for a group the tree no longer has", () => {
    const grades = [
      ...allScores("F-1", 3),
      ...allScores("F-9", 0),
      ...allScores("TREE", 2, ["B9", "B10"]),
    ];
    const kept = Records.current(grades, lendingTree());
    expect(new Set(kept.map((g) => g.group))).toEqual(new Set(["F-1", "TREE"]));
  });
});

describe("ShapeView", () => {
  test("lists each epic with its counts and an outline", () => {
    const tree = lendingTree();
    const view = ShapeView.render(
      tree,
      PassRules.judge([
        ...allScores("E-1", 3),
        ...allScores("F-1", 3),
        ...allScores("F-2", 3),
      ]),
    );
    expect(view).toContain(
      "| E-1 | Members borrow books without staff help | 2 | 5 | 3S 2M 0L | yes |",
    );
    expect(view).toContain(
      "| E-2 | Staff follow up overdue books | 2 | 4 | 2S 2M 0L | not graded |",
    );
    expect(view).toContain(
      "  - **S-1** Scan a member card and a book to start a loan (story, pull-request, M)",
    );
  });

  test("lists failed groups with the graders' quotations", () => {
    const view = ShapeView.render(
      lendingTree(),
      PassRules.judge(allScores("F-3", 1)),
    );
    expect(view).toContain("### F-3, round 1");
    expect(view).toContain(
      'g1 gave 1 on S-1: "Scan a member card and a book to start a loan"',
    );
  });

  test("a writer-routed group also shows a criterion that fails only on the gap", () => {
    const records = allScores("F-3", 3).map((r) =>
      r.criterion === "B1"
        ? { ...r, fix: "Add the missing child.", score: 1 as const }
        : r.criterion === "B2" && r.grader === "g1"
          ? { ...r, fix: "Drop the child.", score: 1 as const }
          : r,
    );
    const view = ShapeView.render(lendingTree(), PassRules.judge(records));
    expect(view).toContain("- **B1**: median 1, gap 0, rule 2");
    expect(view).toContain("- **B2**: median 3, gap 2, rule 3");
  });

  test("a result for a node that is no longer a group does not count", () => {
    const tree = lendingTree();
    const view = ShapeView.render(
      tree,
      PassRules.judge([
        ...allScores("E-1", 3),
        ...allScores("F-1", 3),
        ...allScores("S-1", 3),
      ]),
    );
    expect(view).toContain("| partly (2 of 3 groups) |");
  });
});

describe("Reports", () => {
  test("expected runs: three per group, two where every child is a task, three on the tree", () => {
    const tree = lendingTree();
    expect(Reports.expectedRuns(tree)).toEqual({ full: 21, reduced: 21 });
    tree.nodes.push(
      {
        id: "T-3",
        outcome: "Index exists.",
        parent: "S-7",
        size: "S",
        title: "Index",
        type: "task",
      },
      {
        id: "T-4",
        outcome: "Job logs.",
        parent: "S-7",
        size: "S",
        title: "Logs",
        type: "task",
      },
    );
    expect(Reports.expectedRuns(tree)).toEqual({ full: 24, reduced: 23 });
  });

  test("the report shows the measures", () => {
    const grades = [
      ...allScores("F-1", 2),
      ...allScores("F-2", 3).map((r) =>
        r.grader === "g1" && r.criterion === "B4"
          ? { ...r, fix: "Say the result.", score: 1 as const }
          : r,
      ),
    ];
    const report = Reports.render({
      calibration: [],
      checks: [{ check: "A5", message: "x", node: "F-3", run: "r1" }],
      decisions: [
        {
          differs: true,
          graders: "back to writer",
          group: "F-2",
          operator: "accepted",
        },
      ],
      grades,
      seeded: {
        grades: [
          grade({ criterion: "B3", fix: "Merge.", group: "F-1", score: 0 }),
        ],
        planted: [
          {
            criterion: "B3",
            group: "F-1",
            kind: "duplicate-sibling",
            node: "S-9",
          },
          { criterion: "B6", group: "F-2", kind: "task-as-story", node: "S-8" },
        ],
      },
      tree: lendingTree(),
      writerModel: "model-b",
    });
    expect(report).toContain("| A5 | 1 |");
    expect(report).toContain("| B4 | 2 | 6 |");
    expect(report).toContain("1 of 2 caught");
    expect(report).toContain("100 percent differ from the graders");
    expect(report).toContain("Graders and writers share a model");
    expect(report).toContain("| B4 | 1 |");
  });
});

describe("Calibration", () => {
  test("the sheet has empty cells and reads back the operator's scores", () => {
    const sheet = Calibration.sheet(Trees.groups(lendingTree()), {
      count: 2,
      random: Seeder.random(1),
      seed: 1,
    });
    expect(Calibration.parse(sheet)).toEqual([]);
    expect(sheet).toContain("with seed 1");
    expect(() =>
      Calibration.parse(sheet.replace("| B1 | | |", "| B1 | 2 | |")),
    ).toThrow("no quote");
    const filled = sheet.replace("| B1 | | |", '| B1 | 2 | "a quote" |');
    const scores = Calibration.parse(filled);
    expect(scores).toHaveLength(1);
    const agreement = Calibration.agreement(
      scores,
      allScores(scores[0]?.group as string, 3),
    );
    expect(agreement.find((a) => a.criterion === "B1")).toEqual({
      criterion: "B1",
      exact: 0,
      graderPairs: 3,
      graderWithinOne: 3,
      pairs: 3,
      withinOne: 3,
    });
  });

  test("keeps each grader's latest round after a partial regrade", () => {
    const first = allScores("F-1", 3);
    const again = allScores("F-1", 3)
      .filter((g) => g.grader === "g1")
      .map((g) => ({ ...g, round: 2 }));
    const [b1] = Calibration.agreement(
      [{ criterion: "B1", group: "F-1", score: 0 }],
      [...first, ...again],
    );
    expect(b1).toMatchObject({ graderPairs: 3, pairs: 3, withinOne: 0 });
    expect(Calibration.reading(b1 as Agreement)).toBe("habit");
  });

  test("reads each question as agreeing, a shared habit or nobody agreeing", () => {
    const base = { criterion: "B1" as const, exact: 0 };
    expect(
      Calibration.reading({
        ...base,
        graderPairs: 3,
        graderWithinOne: 3,
        pairs: 3,
        withinOne: 3,
      }),
    ).toBe("operator");
    expect(
      Calibration.reading({
        ...base,
        graderPairs: 3,
        graderWithinOne: 3,
        pairs: 3,
        withinOne: 0,
      }),
    ).toBe("habit");
    expect(
      Calibration.reading({
        ...base,
        graderPairs: 3,
        graderWithinOne: 1,
        pairs: 3,
        withinOne: 1,
      }),
    ).toBe("none");
  });
});

describe("Calibration.sheet", () => {
  test("leaves out groups whose scores the shape view prints, and links the rubric", () => {
    const groups = Trees.groups(lendingTree());
    const shown = new Set(groups.slice(1).map((g) => g.parent.id));
    const sheet = Calibration.sheet(groups, {
      count: 5,
      random: Seeder.random(1),
      seed: 1,
      shown,
    });
    const headings = sheet.split("\n").filter((l) => l.startsWith("## "));
    expect(headings).toHaveLength(1);
    expect(headings[0]).toContain(groups[0]?.parent.id as string);
    expect(sheet).toContain(RUBRIC_URL);
    expect(sheet).toContain(`id: ${groups[0]?.parent.id as string}`);
  });
});

describe("Seeder", () => {
  test("plants five defects and the copy still passes Part A", () => {
    const tree = lendingTree();
    tree.nodes.push({
      id: "S-8",
      outcome: "Staff can export the overdue list.",
      parent: "F-3",
      size: "S",
      title: "Export the overdue list",
      type: "story",
    });
    tree.nodes.push({
      id: "T-3",
      outcome: "Loans are kept for a year.",
      parent: "F-2",
      size: "S",
      title: "Keep loans for a year",
      type: "task",
    });
    const seeded = Seeder.seed(tree, lendingSources(), Seeder.random(7));
    expect(seeded.planted.map((p) => p.criterion).sort()).toEqual([
      "B1",
      "B2",
      "B3",
      "B4",
      "B6",
    ]);
    expect(
      Checks.run({ sources: lendingSources(), tree: seeded.tree }).failures,
    ).toEqual([]);
    expect(tree.nodes).toHaveLength(17);
  });

  test("reword changes the words but not the work", () => {
    expect(Seeder.reword("Show overdue loans")).toBe("display overdue loans");
    expect(Seeder.reword("Print a receipt")).toBe("Handle print a receipt");
  });

  test("throws when no place keeps the tree passing", () => {
    const tree = lendingTree();
    for (const n of tree.nodes) if (n.id === "T-1") n.parent = "S-1";
    for (const n of tree.nodes)
      if (n.id === "T-2") Object.assign(n, { id: "S-8", type: "story" });
    expect(() => Seeder.seed(tree, lendingSources(), Seeder.random(1))).toThrow(
      "No place for the task-as-story defect",
    );
  });
});

describe("Seeder.keeps", () => {
  test("a later removal may not delete an earlier defect's node", () => {
    const tree = lendingTree();
    const planted = [
      {
        criterion: "B6" as const,
        group: "F-1",
        kind: "task-as-story" as const,
        node: "S-2",
      },
    ];
    expect(Seeder.keeps(tree, planted)).toBe(true);
    tree.nodes = tree.nodes.filter((n) => n.id !== "S-2");
    expect(Seeder.keeps(tree, planted)).toBe(false);
    tree.nodes = tree.nodes.filter((n) => n.parent !== "E-1" && n.id !== "F-1");
    expect(
      Seeder.keeps(tree, [{ ...planted[0]!, kind: "removed-child" }]),
    ).toBe(false);
  });
});

describe("Drift", () => {
  test("reports title, type, parent and missing issues", () => {
    const tree = lendingTree();
    tree.nodes.forEach((n, i) => (n.issue = i + 1));
    const issues = new Map<number, IssueSnapshot>(
      tree.nodes.map((n): [number, IssueSnapshot] => [
        n.issue as number,
        {
          number: n.issue as number,
          parent: n.parent
            ? tree.nodes.find((p) => p.id === n.parent)?.issue
            : undefined,
          state: "open" as const,
          title: `[${n.type}] ${n.title}`,
          type: n.type,
        },
      ]),
    );
    expect(Drift.compare(tree, issues, "acme/lending")).toEqual([]);
    issues.set(3, {
      ...(issues.get(3) as IssueSnapshot),
      title: "[Story] Something else",
      type: "Task",
    });
    issues.delete(4);
    const lines = Drift.compare(tree, issues, "acme/lending").map(
      (l) => `${l.node} ${l.message}`,
    );
    expect(lines).toContain(
      'S-1 #3 title is "Something else"; the baseline says "Scan a member card and a book to start a loan"',
    );
    expect(lines).toContain("S-1 #3 type is Task; the baseline says story");
    expect(lines).toContain("S-2 issue #4 was not found");
  });

  test("reports a parent in another repository with the same number", () => {
    const tree = lendingTree();
    tree.nodes.forEach((n, i) => (n.issue = i + 1));
    const issues = new Map<number, IssueSnapshot>(
      tree.nodes.map((n): [number, IssueSnapshot] => {
        const parent = n.parent
          ? tree.nodes.find((p) => p.id === n.parent)?.issue
          : undefined;
        return [
          n.issue as number,
          {
            number: n.issue as number,
            parent,
            parentRepo: parent === undefined ? undefined : "Acme/Lending",
            state: "open",
            title: n.title,
          },
        ];
      }),
    );
    expect(Drift.compare(tree, issues, "acme/lending")).toEqual([]);
    issues.set(3, {
      ...(issues.get(3) as IssueSnapshot),
      parentRepo: "acme/other",
    });
    expect(
      Drift.compare(tree, issues, "acme/lending").map(
        (l) => `${l.node} ${l.message}`,
      ),
    ).toEqual([
      "S-1 #3 parent is acme/other#2, in another repository; the baseline says #2",
    ]);
  });

  test("repoOf reads owner/name from an API repository URL", () => {
    expect(
      GhIssueReader.repoOf("https://api.github.com/repos/acme/lending"),
    ).toBe("acme/lending");
    expect(GhIssueReader.repoOf(undefined)).toBeUndefined();
  });
});
