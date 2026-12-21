import { afterAll, describe, expect, it, spyOn } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { changedParts, changedViews, GUIDE, main, STARTER } from "./cli.ts";
import { d2Binary } from "./d2.ts";
import { parsePlan } from "./plan.ts";

const example = readFileSync(
  join(import.meta.dir, "../examples/csv-export.md"),
  "utf8",
);
const dirs: string[] = [];
afterAll(() =>
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true })),
);

/** Runs the CLI in a fresh folder and returns its exit code and printed lines. */
function run(cwd: string, ...argv: string[]) {
  const lines: string[] = [];
  const log = spyOn(console, "log").mockImplementation(
    (s: string) => void lines.push(s),
  );
  const err = spyOn(console, "error").mockImplementation(
    (s: string) => void lines.push(s),
  );
  try {
    return { code: main(argv, cwd), text: lines.join("\n") };
  } finally {
    log.mockRestore();
    err.mockRestore();
  }
}
const folder = () => {
  const d = mkdtempSync(join(tmpdir(), "plan-review-"));
  dirs.push(d);
  return d;
};

describe("the command line", () => {
  it("finds its guide and starter as plain file paths", () => {
    for (const path of [GUIDE, STARTER]) {
      expect(path).not.toContain("%");
      expect(existsSync(path)).toBe(true);
    }
  });

  it("writes a starter plan once, and refuses to overwrite it", () => {
    const cwd = folder();
    expect(run(cwd, "init").code).toBe(0);
    expect(existsSync(join(cwd, ".plan-review/plan.md"))).toBe(true);
    expect(run(cwd, "init").code).toBe(1);
    expect(run(cwd, "init", "--force").code).toBe(0);
  });

  it("says when there is no plan, and how it is used", () => {
    expect(run(folder(), "check").code).toBe(1);
    expect(run(folder(), "nonsense").code).toBe(2);
  });

  it("names the views that changed between two versions", () => {
    const before = parsePlan(example);
    const after = parsePlan(
      example
        .replace("reads orders in pages", "reads orders in batches")
        .replace(/### What data[\s\S]*?## Steps/, "## Steps"),
    );
    expect(changedViews(before, after)).toEqual({
      changed: ["V1"],
      added: [],
      removed: ["V3"],
    });
  });

  it("does not mark the views after an inserted one as changed", () => {
    const before = parsePlan(example);
    const after = parsePlan(
      example.replace(
        "### How it flows:",
        "### What states: An export moves from queued to ready\n\n```d2\nq: queued\nr: ready\nq -> r: worker finishes\n```\n\n### How it flows:",
      ),
    );
    expect(changedViews(before, after)).toEqual({
      added: ["V2"],
      changed: [],
      removed: [],
    });
  });

  it("counts a view whose heading was reworded as changed", () => {
    const before = parsePlan(example);
    const after = parsePlan(
      example.replace(
        "Exports run in a worker, outside the API request",
        "Exports run in a worker, never in the request",
      ),
    );
    expect(changedViews(before, after)).toEqual({
      added: [],
      changed: ["V1"],
      removed: [],
    });
  });
});

describe.if(!!d2Binary())("rendering and approving", () => {
  it("renders one SVG per view, keeps the version while the text is the same, and counts what changed", () => {
    const cwd = folder();
    run(cwd, "init");
    writeFileSync(join(cwd, ".plan-review/plan.md"), example);
    const first = run(cwd, "render");
    expect(first.code).toBe(0);
    const one = JSON.parse(first.text);
    expect(one.version).toBe(1);
    expect(one.since).toBeNull();
    expect(one.views.map((v: { id: string }) => v.id)).toEqual([
      "V1",
      "V2",
      "V3",
    ]);
    for (const v of one.views)
      expect(readFileSync(v.file, "utf8")).toContain("<svg");
    expect(JSON.parse(run(cwd, "render").text).version).toBe(1);

    expect(run(cwd, "approve").code).toBe(0);
    expect(
      readFileSync(join(cwd, ".plan-review/approved.md"), "utf8"),
    ).toStartWith("<!-- approved: v1,");

    writeFileSync(
      join(cwd, ".plan-review/plan.md"),
      example
        .replace("delivers job", "hands over the job")
        .replace(
          "- An email with the file attached",
          "- An email with the file attached\n- A file in a shared folder",
        ),
    );
    expect(run(cwd, "approve").code).toBe(1);
    const two = JSON.parse(run(cwd, "render").text);
    expect(two.version).toBe(2);
    expect(two.since.version).toBe(1);
    expect(two.since.views.changed).toEqual(["V1"]);
    expect(two.since.decisions.changed).toEqual(["D2"]);
    // A step whose only change is its pull request counts as changed.
    const three = example.replace("   - pr: C", "   - pr: D");
    expect(
      changedParts(parsePlan(example), parsePlan(three))!.steps.changed,
    ).toEqual([3]);
  });

  it("renders nothing while the plan has errors", () => {
    const cwd = folder();
    run(cwd, "init");
    writeFileSync(join(cwd, ".plan-review/plan.md"), "# T\n");
    expect(run(cwd, "render").code).toBe(1);
    expect(existsSync(join(cwd, ".plan-review/render"))).toBe(false);
  });
});
