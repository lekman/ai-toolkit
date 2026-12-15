import { describe, expect, test } from "bun:test";
import { stringify } from "yaml";

import type { CommandIo, IFiles } from "../src/commands";
import type { IIssueReader, IssueSnapshot } from "../src/drift";

import { Commands } from "../src/commands";
import { Records } from "../src/grading";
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
) {
  const files = new MemoryFiles();
  files.write("wbs/tree.yaml", stringify(tree));
  files.write("wbs/sources.yaml", stringify(lendingSources()));
  const out: string[] = [];
  const err: string[] = [];
  const reader: IIssueReader = { read: async () => issues };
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

  test("usage errors exit 2", async () => {
    const { io } = setup();
    expect(await Commands.run([], io)).toBe(2);
    expect(await Commands.run(["check", "--nope"], io)).toBe(2);
    expect(await Commands.run(["seed", "--out"], io)).toBe(2);
    expect(await Commands.run(["drift"], io)).toBe(2);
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
