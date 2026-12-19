import { describe, expect, test } from "bun:test";
import { stringify } from "yaml";

import type { CommandIo, IFiles } from "../src/commands";
import type { IIssueReader, IssueSnapshot } from "../src/drift";

import { Commands } from "../src/commands";
import { GhIssueReader } from "../src/drift";
import { Eligibility, Records } from "../src/grading";
import { allScores, lendingSources, lendingTree } from "./fixtures";

class MemoryFiles implements IFiles {
  readonly files = new Map<string, string>();
  append(path: string, text: string): void {
    this.files.set(path, (this.files.get(path) ?? "") + text);
  }
  mkdir(): void {}
  read(path: string): null | string {
    return this.files.get(path) ?? null;
  }
  write(path: string, text: string): void {
    this.files.set(path, text);
  }
}

function setup(
  tree = lendingTree(),
  issues = new Map<number, IssueSnapshot>(),
  closing: number[] = [],
) {
  const files = new MemoryFiles();
  files.write("wbs/tree.yaml", stringify(tree));
  files.write("wbs/sources.yaml", stringify(lendingSources()));
  const out: string[] = [];
  const err: string[] = [];
  const reader: IIssueReader = {
    closing: async () => closing,
    read: async () => issues,
  };
  const io: CommandIo = {
    err: (l) => err.push(l),
    files,
    issues: reader,
    now: () => new Date("2026-12-12T10:00:00Z"),
    out: (l) => out.push(l),
  };
  return { err, files, io, out };
}

describe("Commands", () => {
  test("check passes the lending tree with exit 0", async () => {
    const { io, out } = setup();
    expect(await Commands.run(["check"], io)).toBe(0);
    expect(out.at(-1)).toContain("every check passed");
  });

  test("check prints one line per failure and records them with --record", async () => {
    const tree = lendingTree();
    tree.nodes = tree.nodes.filter((n) => n.id !== "S-6");
    const { files, io, out } = setup(tree);
    expect(await Commands.run(["check", "--record"], io)).toBe(1);
    expect(out).toEqual(["A5 F-3: has 1 child; a feature needs 2 to 9"]);
    expect(Records.checks(files.read("wbs/checks.jsonl") as string)).toEqual([
      {
        check: "A5",
        message: "has 1 child; a feature needs 2 to 9",
        node: "F-3",
        run: "2026-12-12T10:00:00.000Z",
      },
    ]);
  });

  test("groups lists each group with its grader count, and the whole tree", async () => {
    const { io, out } = setup();
    expect(await Commands.run(["groups"], io)).toBe(0);
    const groups = JSON.parse(out.join("\n")) as {
      graders: number;
      group: string;
    }[];
    expect(groups.map((g) => g.group)).toEqual([
      "E-1",
      "F-1",
      "F-2",
      "E-2",
      "F-3",
      "F-4",
      "TREE",
    ]);
  });

  test("view and report write their files", async () => {
    const { files, io } = setup();
    files.write("wbs/grades.jsonl", Records.write(allScores("F-1", 3)));
    expect(await Commands.run(["view"], io)).toBe(0);
    expect(
      await Commands.run(["report", "--writer-model", "model-a"], io),
    ).toBe(0);
    expect(files.read("wbs/shape.md")).toContain(
      "# Shape: Example lending service",
    );
    expect(files.read("wbs/report.md")).toContain("Writer model: model-a");
  });

  test("seed writes the copy and the planted record to separate places", async () => {
    const tree = lendingTree();
    tree.nodes.push({
      id: "S-8",
      outcome: "Staff can export the overdue list.",
      parent: "F-3",
      size: "S",
      title: "Export the overdue list",
      type: "story",
    });
    const { files, io } = setup(tree);
    expect(
      await Commands.run(
        [
          "seed",
          "--out",
          "seeded",
          "--planted",
          "private/planted.json",
          "--seed",
          "3",
        ],
        io,
      ),
    ).toBe(0);
    expect(files.read("seeded/tree.yaml")).toBeTruthy();
    expect(
      JSON.parse(files.read("private/planted.json") as string),
    ).toHaveLength(5);
  });

  test("calibration refuses to overwrite a scored sheet", async () => {
    const { files, io } = setup();
    expect(
      await Commands.run(["calibration", "--count", "2", "--seed", "1"], io),
    ).toBe(0);
    const fresh = files.read("wbs/calibration-sheet.md") as string;
    expect(files.read("wbs/calibration-sheet.html")).toContain("<section>");
    // A fresh sheet, even with N/A filled in, can be written again.
    expect(
      await Commands.run(["calibration", "--count", "2", "--seed", "1"], io),
    ).toBe(0);
    expect(files.read("wbs/calibration-sheet.md")).toBe(fresh);
    const sheet = fresh.replace(
      /^\| B1 \| ([^|]*)\| *\| *\|$/m,
      "| B1 | $1| 3 | a quote |",
    );
    files.write("wbs/calibration-sheet.md", sheet);
    expect(await Commands.run(["calibration"], io)).toBe(1);
    // --force replaces even a sheet that does not parse.
    files.write(
      "wbs/calibration-sheet.md",
      sheet.replace("low):** ", "low):** sure"),
    );
    expect(await Commands.run(["calibration", "--force"], io)).toBe(0);
  });

  test("calibration draws only groups every grader graded, as they graded them, and says why it skipped the rest", async () => {
    const tree = lendingTree();
    const { err, files, io } = setup(tree);
    const hashes = Eligibility.hashes(tree, lendingSources());
    // Every criterion passes, so no group is held back for failing the pass rule.
    const graded = (group: string, graders: string[], hash?: string) =>
      allScores(group, 3)
        .filter((r) => graders.includes(r.grader))
        .map((r) => ({ ...r, hash }));
    files.write(
      "wbs/grades.jsonl",
      Records.write([
        ...graded("E-1", ["g1", "g2"], hashes.get("E-1")),
        ...graded("F-1", ["g1", "g2"], "0000000000000000"),
        ...graded("F-2", ["g1"], hashes.get("F-2")),
        ...graded("F-3", ["g1", "g2"]),
      ]),
    );
    expect(
      await Commands.run(["calibration", "--count", "5", "--seed", "1"], io),
    ).toBe(0);
    expect(err).toContain("skipped E-2: has no grades");
    expect(err).toContain(
      "skipped F-2: has grades from g1 only, and needs 2 graders",
    );
    expect(err.join("\n")).toContain(
      "skipped F-1: changed since g1 graded it in round 1",
    );
    expect(err.join("\n")).toContain("not checked for changes: F-3");
    expect(err.join("\n")).toContain("only 2 groups can be drawn");
    const sheet = files.read("wbs/calibration-sheet.md") as string;
    expect(sheet.match(/^## [EF]-\d+/gm)).toEqual(["## E-1", "## F-3"]);

    // The tree they were graded on settles F-3: it changed since, so it is skipped.
    const before = lendingTree();
    const f3 = before.nodes.find((n) => n.id === "F-3");
    if (f3) f3.title = "An older title";
    files.write("graded.yaml", stringify(before));
    err.length = 0;
    expect(
      await Commands.run(
        ["calibration", "--force", "--graded-tree", "1-3=graded.yaml"],
        io,
      ),
    ).toBe(0);
    expect(err.join("\n")).toContain(
      "skipped F-3: changed since g1 graded it in round 1",
    );
    for (const bad of ["x=graded.yaml", "5-1=graded.yaml", "0=graded.yaml"])
      expect(
        await Commands.run(["calibration", "--graded-tree", bad], io),
      ).toBe(2);
  });

  test("calibration can draw a group the graders failed", async () => {
    const { files, io } = setup();
    files.write("wbs/grades.jsonl", Records.write(allScores("F-1", 1)));
    expect(await Commands.run(["calibration", "--seed", "1"], io)).toBe(0);
    expect(files.read("wbs/calibration-sheet.md")).toContain("## F-1 ");
  });

  test("differences lists where the scorers and graders split, and report counts the rulings", async () => {
    const { err, files, io, out } = setup();
    files.write("wbs/grades.jsonl", Records.write(allScores("F-1", 2)));
    const scored = (model: string, score: number) =>
      `**Scorer model:** ${model}\n\n## F-1 Self-service loan\n\n| B1 | ${score} | "a quote" |\n`;
    files.write("a.md", scored("model-x", 1));
    files.write("b.md", scored("model-y", 2));
    const run = (...args: string[]) => Commands.run(args, io);
    expect(await run("differences", "--sheets", "a.md")).toBe(2);
    expect(await run("differences", "--sheets", "a.md,x/a.md")).toBe(2);
    expect(await run("differences", "--sheets", "a.md,none.md")).toBe(1);
    err.length = 0;
    expect(await run("differences", "--sheets", "a.md,b.md")).toBe(0);
    expect(err).toEqual([]);
    expect(out.at(-1)).toContain("1 real differences in 1");
    const path = "wbs/calibration-differences.md";
    files.write(
      path,
      (files.read(path) as string)
        .replace("operator):** ", "operator):** operator")
        .replace("**Evidence:** ", "**Evidence:** Is one kiosk enough?"),
    );
    // Rulings are not overwritten by a second run.
    expect(await run("differences", "--sheets", "a.md,b.md")).toBe(1);
    expect(await run("report", "--sheets", "a.md,b.md")).toBe(0);
    const report = files.read("wbs/report.md") as string;
    expect(report).toContain("Scorers: a (model-x), b (model-y).");
    expect(report).toContain("| B1 | 1 | 0 | 0 | 1 | 0 |");
    expect(report).toContain("- **F-1 B1**: Is one kiosk enough?");
    expect(await run("differences", "--sheets", "a.md,b.md", "--force")).toBe(
      0,
    );
  });

  test("differences says when a scorer is unnamed or shares the graders' model", async () => {
    const { err, files, io } = setup();
    const grades = allScores("F-1", 2);
    files.write("wbs/grades.jsonl", Records.write(grades));
    files.write("a.md", "## F-1 Loan\n\n| B1 | 1 | |\n");
    files.write(
      "b.md",
      `**Scorer model:** ${grades[0]?.model}\n\n## F-1 Loan\n\n| B1 | 1 | |\n`,
    );
    expect(
      await Commands.run(["differences", "--sheets", "a.md,b.md"], io),
    ).toBe(0);
    expect(err[0]).toBe("a names no scorer model");
    expect(err[1]).toContain("which also graded");
  });

  test("drift needs a baseline and reports differences", async () => {
    const tree = lendingTree();
    expect(
      await Commands.run(["drift", "--repo", "acme/lending"], setup(tree).io),
    ).toBe(1);
    tree.baseline = { approved_by: "operator", approved_on: "2026-12-12" };
    tree.nodes.forEach((n, i) => (n.issue = i + 1));
    const { io, out } = setup(tree);
    expect(await Commands.run(["drift", "--repo", "acme/lending"], io)).toBe(1);
    expect(out[0]).toBe("drift E-1: issue #1 was not found");
  });

  test("closes passes only when the pull request closes a leaf's issue", async () => {
    const args = ["closes", "--repo", "acme/lending", "--pr", "7"];
    const draft = lendingTree();
    draft.nodes.forEach((n, i) => (n.issue = i + 1));
    const unapproved = setup(draft, undefined, [
      draft.nodes.find((n) => n.id === "S-1")?.issue as number,
    ]);
    expect(await Commands.run(args, unapproved.io)).toBe(1);
    expect(unapproved.err[0]).toContain("tree.yaml has no baseline");

    const approval = { approved_by: "operator", approved_on: "2026-12-12" };
    const numberless = lendingTree();
    numberless.baseline = approval;
    const bare = setup(numberless);
    expect(await Commands.run(args, bare.io)).toBe(1);
    expect(bare.err[0]).toContain("no leaf in tree.yaml has an issue number");

    const tree = lendingTree();
    tree.baseline = approval;
    tree.nodes.forEach((n, i) => (n.issue = i + 1));
    const leaf = tree.nodes.find((n) => n.id === "S-1");
    const epic = tree.nodes.find((n) => n.id === "E-1");

    const hit = setup(tree, undefined, [leaf?.issue as number]);
    expect(await Commands.run(args, hit.io)).toBe(0);
    expect(hit.out[0]).toContain(`closes #${leaf?.issue} (story: `);

    const none = setup(tree);
    expect(await Commands.run(args, none.io)).toBe(1);
    expect(none.err[0]).toContain("it closes no issue");

    const parent = setup(tree, undefined, [epic?.issue as number]);
    expect(await Commands.run(args, parent.io)).toBe(1);
    expect(parent.err[0]).toContain("is epic E-1, which has children");

    const stranger = setup(tree, undefined, [9001]);
    expect(await Commands.run(args, stranger.io)).toBe(1);
    expect(stranger.err[0]).toContain("#9001 is not in the tree");
  });

  test("closing references in another repository are left out", () => {
    const node = (number: number, nameWithOwner: string) => ({
      number,
      repository: { nameWithOwner },
    });
    const response = {
      data: {
        repository: {
          pullRequest: {
            closingIssuesReferences: {
              nodes: [node(3, "Acme/Lending"), node(4, "acme/other")],
            },
          },
        },
      },
    };
    expect(GhIssueReader.closingNumbers(response, "acme/lending")).toEqual([3]);
    expect(GhIssueReader.closingNumbers({}, "acme/lending")).toEqual([]);
  });

  test("usage errors exit 2", async () => {
    const { io } = setup();
    expect(await Commands.run([], io)).toBe(2);
    expect(await Commands.run(["check", "--nope"], io)).toBe(2);
    expect(await Commands.run(["seed", "--out"], io)).toBe(2);
    expect(await Commands.run(["drift"], io)).toBe(2);
    expect(await Commands.run(["closes", "--repo", "acme/lending"], io)).toBe(
      2,
    );
    expect(
      await Commands.run(["closes", "--repo", "acme", "--pr", "1"], io),
    ).toBe(2);
    expect(await Commands.run(["grades", "--from", "g1.jsonl"], io)).toBe(2);
  });

  test("--count and --seed must be whole numbers", async () => {
    const { io } = setup();
    expect(await Commands.run(["calibration", "--count", "abc"], io)).toBe(2);
    expect(await Commands.run(["calibration", "--count", "0"], io)).toBe(2);
    expect(await Commands.run(["calibration", "--seed", "1.5"], io)).toBe(2);
  });

  test("report fails when a named seeded input is missing", async () => {
    const { err, files, io } = setup();
    files.write("private/planted.json", "[]");
    expect(
      await Commands.run(
        [
          "report",
          "--seeded-dir",
          "seeded",
          "--planted",
          "private/planted.json",
        ],
        io,
      ),
    ).toBe(1);
    expect(err[0]).toBe("seeded/grades.jsonl does not exist");
  });

  test("grades adds run, round, grader and model to a grader's output", async () => {
    const { err, files, io } = setup();
    files.write(
      "g1.jsonl",
      [
        '{"group": "F-1", "criterion": "B3", "score": 1, "node": "S-2", "quote": "Return a book", "reason": "It repeats S-1.", "fix": "Merge them."}',
        '{"group": "F-1", "criterion": "B1", "score": 3, "node": "F-1", "quote": "Lend a book", "reason": "Complete.", "fix": "None."}',
      ].join("\n"),
    );
    expect(
      await Commands.run(
        [
          "grades",
          "--from",
          "g1.jsonl",
          "--round",
          "2",
          "--grader",
          "g1",
          "--model",
          "model-b",
        ],
        io,
      ),
    ).toBe(0);
    const records = Records.grades(files.read("wbs/grades.jsonl") as string);
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({
      grader: "g1",
      model: "model-b",
      round: 2,
      run: "2026-12-12T10:00:00.000Z",
    });
    expect(records[1]?.fix).toBeUndefined();
    // Each grade carries its group's hash, so a later change to the group shows.
    expect(records[0]?.hash).toBe(
      Eligibility.hashes(lendingTree(), lendingSources()).get("F-1"),
    );
    files.write("bad.jsonl", '{"group": "F-1", "criterion": "B3", "score": 1}');
    expect(
      await Commands.run(
        [
          "grades",
          "--from",
          "bad.jsonl",
          "--round",
          "1",
          "--grader",
          "g2",
          "--model",
          "m",
        ],
        io,
      ),
    ).toBe(1);
    expect(err.at(-1)).toContain("node is missing");
  });

  test("check --epics-only accepts the stage 1 tree", async () => {
    const tree = lendingTree();
    tree.nodes = tree.nodes.filter((n) => n.type === "epic");
    const { io } = setup(tree);
    expect(await Commands.run(["check"], io)).toBe(1);
    expect(await Commands.run(["check", "--epics-only"], io)).toBe(0);
  });

  test("a missing file exits 1 with its path", async () => {
    const { err, files, io } = setup();
    files.files.delete("wbs/sources.yaml");
    expect(await Commands.run(["check"], io)).toBe(1);
    expect(err[0]).toBe("wbs/sources.yaml does not exist");
  });
});
