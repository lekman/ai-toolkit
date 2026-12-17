import { describe, expect, test } from "bun:test";

import type { IssueSnapshot } from "../src/drift";
import type { Agreement, GradedTree, GradeRecord } from "../src/grading";
import type { Sources, Tree, TreeNode } from "../src/tree";

import { Drift, GhIssueReader } from "../src/drift";
import {
  Calibration,
  Differences,
  Eligibility,
  PassRules,
  QUESTIONS,
  Records,
  Reports,
  RUBRIC_URL,
  SCALE,
  SCORE_RULES,
  ScorerChecks,
  ShapeView,
} from "../src/grading";
import { Seeder } from "../src/seeding";
import { Checks, Trees } from "../src/tree";
import { allScores, grade, lendingSources, lendingTree } from "./fixtures";
import { graderPromptText, rubricText } from "./rubric.system";

describe("ScorerChecks", () => {
  test("one model has one key, however it is written", () => {
    const names = [
      "Sonnet 5.5",
      "Claude Sonnet 5.5 (Bedrock)",
      "claude-sonnet-5-5",
      "eu.anthropic.claude-sonnet-5-5-v1:0",
      "arn:aws:bedrock:eu-west-1:1:inference-profile/eu.anthropic.claude-sonnet-5-5-20260901-v1:0",
    ];
    expect(new Set(names.map((n) => ScorerChecks.modelKey(n))).size).toBe(1);
    expect(ScorerChecks.modelKey("Opus 5.5")).not.toBe(
      ScorerChecks.modelKey("Sonnet 5.5"),
    );
  });

  test("names each problem that lowers the trust in a sheet", () => {
    const score = (note?: string) => ({
      criterion: "B1" as const,
      group: "F-1",
      note,
      score: 2,
    });
    const grades = allScores("F-1", 2).map((g) => ({
      ...g,
      model: "claude-sonnet-5-5",
    }));
    const problems = ScorerChecks.problems(
      [
        { blank: 3, model: "Sonnet 5.5", name: "a", scores: [score("Fine.")] },
        { model: "claude-sonnet-5-5", name: "b", scores: [score('"Loan"')] },
        { model: "other-1", name: "c", scores: [score('"Loan"')] },
      ],
      grades,
    );
    expect(problems).toEqual([
      "a has 3 rows with no score",
      "a has 1 passing scores with no quote: F-1 B1",
      "a was scored by Sonnet 5.5, which also graded",
      "b was scored by claude-sonnet-5-5, which also graded",
      "b and a were scored by one model",
    ]);
  });
});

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

describe("Reports, with scorers' sheets", () => {
  test("a sheet nobody filled is named, and its scores are not counted", () => {
    const report = Reports.render({
      calibration: [
        {
          model: "Opus 5.5",
          name: "a.md",
          scores: [{ criterion: "B1", group: "F-101", score: 1 }],
        },
        {
          blank: 8,
          model: "Haiku 5.5",
          name: "b.md",
          scores: [{ criterion: "B1", group: "F-101", score: null }],
        },
      ],
      checks: [],
      decisions: [],
      grades: [],
      tree: lendingTree(),
    });
    expect(report).toContain("- b.md has 8 rows with no score.");
    expect(report).toContain("Scorers: a.md (Opus 5.5).");
  });
});

describe("Calibration", () => {
  /** Fill the first group's row for a criterion with a score and a note. */
  const fill = (sheet: string, id: string, score: string, note = "") =>
    sheet.replace(
      new RegExp(`^\\| ${id} \\| ([^|]*)\\| *\\| *\\|$`, "m"),
      `| ${id} | $1| ${score} | ${note} |`,
    );
  const sheetOf = (count = 2) =>
    Calibration.sheet(Trees.groups(lendingTree()), {
      count,
      random: Seeder.random(1),
      seed: 1,
      sources: lendingSources(),
      tree: lendingTree(),
    });

  test("the sheet has empty cells and reads back a scorer's scores", () => {
    const sheet = sheetOf();
    expect(Calibration.parse(sheet).filter((s) => s.score !== null)).toEqual(
      [],
    );
    expect(sheet).toContain("with seed 1");
    expect(() => Calibration.parse(fill(sheet, "B1", "2"))).toThrow("no quote");
    const filled = fill(sheet, "B1", "2", '"a quote"');
    const scores = Calibration.parse(filled).filter((s) => s.score !== null);
    expect(scores).toHaveLength(1);
    expect(scores[0]?.note).toBe('"a quote"');
    const agreement = Calibration.agreement(
      scores,
      allScores(scores[0]?.group as string, 3),
    );
    expect(agreement.find((a) => a.criterion === "B1")).toEqual({
      criterion: "B1",
      exact: 0,
      graderPairs: 3,
      graderSameSide: 3,
      pairs: 3,
      sameSide: 3,
    });
  });

  test("an N/A score needs a reason and is left out of agreement", () => {
    const sheet = sheetOf();
    expect(() => Calibration.parse(fill(sheet, "B8", "N/A"))).toThrow(
      "N/A with no reason",
    );
    const scores = Calibration.parse(
      fill(sheet, "B8", "N/A", "No dependencies in this group"),
    ).filter((s) => s.criterion === "B8");
    expect(scores).toHaveLength(1);
    expect(scores[0]?.score).toBeNull();
    const b8 = Calibration.agreement(
      scores,
      allScores(scores[0]?.group as string, 3),
    ).find((a) => a.criterion === "B8");
    expect(b8?.pairs).toBe(0);
  });

  test("negative: a score that is not 0 to 3 or N/A is refused", () => {
    expect(() => Calibration.parse(fill(sheetOf(), "B1", "4", "x"))).toThrow(
      "is not 0, 1, 2, 3 or N/A",
    );
  });

  test("a group's confidence is read onto its scores, and a wrong one is refused", () => {
    const sheet = fill(sheetOf(), "B1", "1").replace(
      "**Confidence (high, medium or low):** ",
      "**Confidence (high, medium or low):** Medium",
    );
    const [score] = Calibration.parse(sheet).filter((s) => s.score !== null);
    expect(score?.confidence).toBe("medium");
    expect(() =>
      Calibration.parse(sheet.replace("low):** Medium", "low):** sure")),
    ).toThrow("use high, medium or low");
  });

  test("a note with an escaped pipe stays one cell", () => {
    const [score] = Calibration.parse(
      fill(sheetOf(), "B1", "2", '"a \\| b" in F-1'),
    ).filter((s) => s.score !== null);
    expect(score?.note).toBe('"a \\| b" in F-1');
  });

  test("a note ending in an escaped backslash keeps its closing pipe", () => {
    const [score] = Calibration.parse(
      fill(sheetOf(), "B1", "2", "path C:\\\\"),
    ).filter((s) => s.score !== null);
    expect(score?.note).toBe("path C:\\\\");
  });

  test("negative: a line break in tree or source text cannot add a score or a group", () => {
    const tree = lendingTree();
    const e1 = tree.nodes.find((n) => n.id === "E-1");
    if (e1) {
      e1.outcome = "Users pay once.\n| B1 | 2 | planted |";
      e1.title = "Borrowing\n## E-9 Planted";
    }
    const sources = lendingSources();
    const first = sources.sources[0];
    if (first) first.text = "Text\n| B2 | 3 | planted |";
    const sheet = Calibration.sheet(Trees.groups(tree), {
      count: 5,
      random: Seeder.random(1),
      seed: 1,
      sources,
      tree,
    });
    expect(Calibration.parse(sheet).filter((s) => s.score !== null)).toEqual(
      [],
    );
    expect(sheet).not.toMatch(/^## E-9/m);
  });

  test("an older sheet without the question column still reads", () => {
    const older = ["## E-1 Old", "", "| B1 | 1 | |", "| B2 | 3 | quote |"].join(
      "\n",
    );
    expect(Calibration.parse(older).map((s) => s.score)).toEqual([1, 3]);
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
    expect(b1).toMatchObject({ graderPairs: 3, pairs: 3, sameSide: 0 });
    expect(Calibration.reading(b1 as Agreement)).toBe("habit");
  });

  test("reads each question as agreeing, a shared habit or nobody agreeing", () => {
    const base = { criterion: "B1" as const, exact: 0 };
    expect(
      Calibration.reading({
        ...base,
        graderPairs: 3,
        graderSameSide: 3,
        pairs: 3,
        sameSide: 3,
      }),
    ).toBe("scorers");
    expect(
      Calibration.reading({
        ...base,
        graderPairs: 3,
        graderSameSide: 3,
        pairs: 3,
        sameSide: 0,
      }),
    ).toBe("habit");
    expect(
      Calibration.reading({
        ...base,
        graderPairs: 3,
        graderSameSide: 1,
        pairs: 3,
        sameSide: 1,
      }),
    ).toBe("none");
  });
});

describe("Calibration.sheet", () => {
  test("draws from every group it is given, tells the scorer what not to read, and links the rubric", () => {
    const groups = Trees.groups(lendingTree());
    const sheet = Calibration.sheet(groups, {
      count: 20,
      random: Seeder.random(1),
      seed: 1,
    });
    const headings = sheet.split("\n").filter((l) => /^## [EFST]-/.test(l));
    expect(headings).toHaveLength(groups.length);
    expect(sheet).toContain("Do not read `grades.jsonl`, `shape.md`");
    expect(sheet).toContain(RUBRIC_URL);
    expect(Calibration.model(sheet)).toBeUndefined();
    expect(
      Calibration.model(
        sheet.replace("**Scorer model:** ", "**Scorer model:** model-b"),
      ),
    ).toBe("model-b");
  });

  test("starts with the scale and the eight questions, worded as the rubric words them", () => {
    const sheet = Calibration.sheet(Trees.groups(lendingTree()), {
      count: 1,
      random: Seeder.random(1),
      seed: 1,
    });
    const rubric = rubricText();
    for (const [id, q] of Object.entries(QUESTIONS)) {
      expect(rubric).toContain(`| ${q.question}`);
      expect(sheet).toContain(`| ${id} | ${q.name} | ${q.question} |`);
      // And again beside the score row.
      expect(sheet).toContain(`| ${id} | ${q.name}. ${q.question} |`);
    }
    for (const [score, meaning] of SCALE.slice(0, 4))
      expect(rubric).toContain(`| ${score}     | ${meaning}`);
    expect(sheet.indexOf("## Scale")).toBeLessThan(sheet.indexOf("---"));
    // Graders and scorers must choose a score by the same rules.
    const flat = (s: string) => s.replace(/\s+/g, " ");
    for (const rule of SCORE_RULES) {
      expect(sheet).toContain(rule);
      expect(flat(rubric)).toContain(rule);
      expect(flat(graderPromptText())).toContain(rule);
    }
  });

  test("each group holds the parent's sources, each child's dependencies by title and its leaves with sizes", () => {
    const tree = lendingTree();
    const e1 = Trees.groups(tree).filter((g) => g.parent.id === "E-1");
    const sheet = Calibration.sheet(e1, {
      count: 1,
      random: Seeder.random(1),
      seed: 1,
      sources: lendingSources(),
      tree,
    });
    expect(sheet).toContain(
      "### Parent: E-1 · epic · Members borrow books without staff help",
    );
    expect(sheet).toContain("  - Buying new books");
    expect(sheet).toContain(
      "  - SRC-1 (Proposal, section 2.1): Members can borrow a book without staff help.",
    );
    expect(sheet).toContain("#### F-1 · feature · Self-service loan");
    expect(sheet).toContain(
      "  - M · S-1 · story · Scan a member card and a book to start a loan: A member sees the loan confirmed with its return date.",
    );
    expect(sheet).toContain("  - S · S-2 · story · Print a loan receipt");
  });

  test("a story's dependency is shown with the other node's title", () => {
    const tree = lendingTree();
    const f1 = Trees.groups(tree).filter((g) => g.parent.id === "F-1");
    const sheet = Calibration.sheet(f1, {
      count: 1,
      random: Seeder.random(1),
      seed: 1,
      tree,
    });
    expect(sheet).toContain(
      "  - S-1 Scan a member card and a book to start a loan",
    );
    expect(sheet).toContain("- **Size:** S");
  });

  test("the parent's own dependencies are shown on both pages", () => {
    const tree = lendingTree();
    const f2 = tree.nodes.find((n) => n.id === "F-2");
    if (f2) f2.depends_on = ["F-1"];
    const options = () => ({
      count: 1,
      random: Seeder.random(1),
      seed: 1,
      sources: lendingSources(),
      tree,
    });
    const group = Trees.groups(tree).filter((g) => g.parent.id === "F-2");
    const parentOf = (sheet: string) => sheet.split("### Children")[0] ?? "";
    expect(parentOf(Calibration.sheet(group, options()))).toContain(
      "- **Depends on:**\n  - F-1 Self-service loan",
    );
    expect(
      Calibration.html(group, options()).split("Children</h3>")[0],
    ).toContain(
      "<p><b>Depends on</b></p><ul><li>F-1 Self-service loan</li></ul>",
    );
    // A parent with no dependencies says so, so the operator does not have to guess.
    const f1 = Trees.groups(tree).filter((g) => g.parent.id === "F-1");
    expect(parentOf(Calibration.sheet(f1, options()))).toContain(
      "- **Depends on:**\n  - None",
    );
  });

  test("a leaf under a feature shows what it depends on", () => {
    const tree = lendingTree();
    const e1 = Trees.groups(tree).filter((g) => g.parent.id === "E-1");
    const options = () => ({
      count: 1,
      random: Seeder.random(1),
      seed: 1,
      tree,
    });
    const line =
      "(depends on S-1 Scan a member card and a book to start a loan)";
    expect(Calibration.sheet(e1, options())).toContain(
      `A member gets a receipt with the return date. ${line}`,
    );
    expect(Calibration.html(e1, options())).toContain(line);
  });

  test("a question that cannot apply is filled N/A with the reason", () => {
    const tree = lendingTree();
    for (const n of tree.nodes) delete n.size;
    const sheet = Calibration.sheet(Trees.groups(tree), {
      count: 1,
      random: Seeder.random(1),
      seed: 1,
      tree,
    });
    expect(sheet).toMatch(
      /^\| B7 \| [^|]+\| N\/A \| No leaf in this group has a size/m,
    );
    const parsed = Calibration.parse(sheet);
    expect(parsed.every((s) => s.score === null)).toBe(true);
  });

  test("the same seed picks the same groups, and the HTML page holds them one per screen", () => {
    const tree = lendingTree();
    const options = () => ({
      count: 2,
      random: Seeder.random(3),
      seed: 3,
      sources: lendingSources(),
      tree,
    });
    const headings = (sheet: string) =>
      sheet.split("\n").filter((l) => /^## [EFST]-/.test(l));
    const groups = Trees.groups(tree);
    const before = headings(
      Calibration.sheet(groups, {
        count: 2,
        random: Seeder.random(3),
        seed: 3,
      }),
    );
    expect(headings(Calibration.sheet(groups, options()))).toEqual(before);
    const html = Calibration.html(groups, options());
    expect(html.match(/<section>/g)).toHaveLength(3);
    expect(html).toContain('name="viewport"');
    for (const h of before)
      expect(html).toContain(`<span class="id">${h.split(" ")[1]}</span>`);
  });

  test("the HTML page escapes node text", () => {
    const tree = lendingTree();
    const f1 = tree.nodes.find((n) => n.id === "F-1");
    if (f1) f1.outcome = "A <b>member</b> & staff";
    const html = Calibration.html(
      Trees.groups(tree).filter((g) => g.parent.id === "E-1"),
      { count: 1, random: Seeder.random(1), seed: 1, tree },
    );
    expect(html).toContain("A &lt;b&gt;member&lt;/b&gt; &amp; staff");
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

describe("Eligibility", () => {
  const groups = () => Trees.groups(lendingTree());
  const of = (grades: GradeRecord[], graded?: GradedTree[]) =>
    Eligibility.of(groups(), {
      graded,
      grades,
      sources: lendingSources(),
      tree: lendingTree(),
    });
  const now = (id: string) =>
    Eligibility.hashes(lendingTree(), lendingSources()).get(id);

  test("with no grades yet, every group may be drawn", () => {
    expect(of([]).groups).toHaveLength(groups().length);
  });

  test("a grader's latest round decides, as in the agreement", () => {
    const result = of([
      grade({ grader: "g1", hash: "0000000000000000", round: 1 }),
      // The run time does not order grades; the round does.
      grade({ grader: "g1", hash: now("F-1"), round: 2, run: "2026-12-11" }),
    ]);
    expect(result.groups.map((g) => g.parent.id)).toEqual(["F-1"]);
  });

  test("the hash covers leaves, sizes and source text, and not issue numbers", () => {
    const hash = (edit: (t: Tree, s: Sources) => void) => {
      const tree = lendingTree();
      const sources = lendingSources();
      edit(tree, sources);
      return Eligibility.hashes(tree, sources).get("E-1");
    };
    const base = hash(() => {});
    const node = (t: Tree, id: string) =>
      t.nodes.find((n) => n.id === id) as TreeNode;
    expect(hash((t) => (node(t, "F-1").issue = 42))).toBe(base);
    expect(hash((t) => (node(t, "S-1").size = "L"))).not.toBe(base);
    const covered = lendingTree().nodes.find((n) => n.id === "E-1")
      ?.covers?.[0];
    expect(
      hash((_t, s) => {
        const item = s.sources.find((x) => x.id === covered);
        if (item) item.text = "Something else.";
      }),
    ).not.toBe(base);
  });

  test("a group whose children are all tasks needs two graders, others three", () => {
    const tree = lendingTree();
    tree.nodes.push(
      {
        id: "F-9",
        outcome: "Ops run.",
        parent: "E-2",
        title: "Ops",
        type: "feature",
      },
      {
        id: "T-8",
        outcome: "Set up.",
        parent: "F-9",
        size: "S",
        title: "Set up",
        type: "task",
      },
    );
    const grades = ["g1", "g2", "g3"].flatMap((grader) =>
      grader === "g3"
        ? [grade({ grader, group: "F-1" })]
        : [
            grade({ grader, group: "F-1" }),
            grade({ grader, group: "F-9" }),
            grade({ grader, group: "F-2" }),
          ],
    );
    const result = Eligibility.of(Trees.groups(tree), { grades, tree });
    expect(result.groups.map((g) => g.parent.id)).toEqual(["F-1", "F-9"]);
    expect(result.skipped).toContainEqual({
      group: "F-2",
      reason: "has grades from g1, g2 only, and needs 3 graders",
    });
  });

  test("negative: a group missing from the tree graded in its round is skipped", () => {
    const graded = lendingTree();
    graded.nodes = graded.nodes.filter((n) => n.parent !== "F-1");
    const result = of(
      [grade({ grader: "g1", round: 2 })],
      [{ from: 2, to: 2, tree: graded }],
    );
    expect(result.groups).toEqual([]);
    expect(result.skipped).toContainEqual({
      group: "F-1",
      reason: "is not in the tree graded in round 2",
    });
  });
});

describe("Differences", () => {
  const sheet = (name: string, score: null | number, note = '"a quote"') => ({
    name,
    scores: [{ criterion: "B1" as const, group: "F-1", note, score }],
  });
  const graded = (...scores: GradeRecord["score"][]) =>
    scores.map((score, i) =>
      grade({
        criterion: "B1",
        fix: score <= 1 ? "Split it." : undefined,
        grader: `g${i + 1}`,
        group: "F-1",
        score,
      }),
    );

  test("scores on the same side of the pass line are not a difference", () => {
    expect(
      Differences.find([sheet("a", 2), sheet("b", 3)], graded(3, 2, 3)),
    ).toEqual([]);
    expect(
      Differences.find([sheet("a", 0), sheet("b", 1)], graded(1, 1, 1)),
    ).toEqual([]);
  });

  test("a 1 against a 2 is a difference, between scorers or against the graders", () => {
    expect(Differences.find([sheet("a", 1), sheet("b", 2)], [])).toHaveLength(
      1,
    );
    const [d] = Differences.find(
      [sheet("a", 1), sheet("b", 1)],
      graded(2, 2, 2),
    );
    expect(d).toMatchObject({ criterion: "B1", group: "F-1" });
  });

  test("a single grader 0 fails the criterion, as the pass rule says", () => {
    expect(
      Differences.find([sheet("a", 2), sheet("b", 2)], graded(0, 2, 2)),
    ).toHaveLength(1);
  });

  test("graders two points apart are a difference even when the scorers agree with their median", () => {
    expect(
      Differences.find([sheet("a", 3), sheet("b", 3)], graded(1, 3, 3)),
    ).toHaveLength(1);
  });

  test("N/A takes no side", () => {
    expect(
      Differences.find([sheet("a", null), sheet("b", 3)], graded(3, 3, 3)),
    ).toEqual([]);
    expect(
      Differences.find([sheet("a", null), sheet("b", null)], graded(1, 3, 3)),
    ).toEqual([]);
  });

  test("the rulings read back, and a ruling needs evidence", () => {
    const text = Differences.render(
      Differences.find([sheet("a", 1), sheet("b", 2)], graded(2, 2, 2)),
      1,
    );
    expect(text).toContain("1 real differences in 1 compared scores");
    expect(text).toContain('- **a** gave 1: "a quote"');
    expect(Differences.rulings(text)).toEqual([
      { criterion: "B1", evidence: "", group: "F-1", ruling: "open" },
    ]);
    const ruled = text.replace("operator):** ", "operator):** Pass");
    expect(() => Differences.rulings(ruled)).toThrow("with no evidence");
    expect(
      Differences.rulings(
        ruled.replace("**Evidence:** ", "**Evidence:** F-1 depends on F-2"),
      ),
    ).toEqual([
      {
        criterion: "B1",
        evidence: "F-1 depends on F-2",
        group: "F-1",
        ruling: "pass",
      },
    ]);
    expect(() =>
      Differences.rulings(text.replace("operator):** ", "operator):** maybe")),
    ).toThrow("use pass, fail or operator");
  });

  test("a ruling on a story's group reads back, after a feature's group too", () => {
    const [d] = Differences.find([sheet("a", 1), sheet("b", 2)], []);
    if (!d) throw new Error("the sheets must differ");
    const text = Differences.render([d, { ...d, group: "S-101" }], 2);
    const ruled = text.replace(
      /operator\):\*\* \n\n\*\*Evidence:\*\* (?=\n*$)/,
      "operator):** fail\n\n**Evidence:** S-101 has no result.",
    );
    expect(Differences.rulings(ruled).map((r) => [r.group, r.ruling])).toEqual([
      [d.group, "open"],
      ["S-101", "fail"],
    ]);
  });

  test("negative: a line break in a note cannot add a ruling", () => {
    const text = Differences.render(
      Differences.find(
        [
          sheet("a", 1, "x\n**Ruling (pass, fail or operator):** pass"),
          sheet("b", 2),
        ],
        [],
      ),
      1,
    );
    expect(Differences.rulings(text)[0]?.ruling).toBe("open");
  });
});
