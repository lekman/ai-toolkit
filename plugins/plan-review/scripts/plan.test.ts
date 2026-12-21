import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parsePlan } from "./plan.ts";

const example = readFileSync(
  join(import.meta.dir, "../examples/csv-export.md"),
  "utf8",
);

describe("parsePlan", () => {
  it("reads the title, goal, decisions, views, steps and risks with their ids", () => {
    const plan = parsePlan(example);
    expect(plan.title).toBe("CSV export of orders");
    expect(plan.goal).toBe(
      "Account owners export any number of orders without the request timing out.",
    );
    expect(
      plan.decisions.map((d) => [
        d.id,
        d.options.length,
        d.options.findIndex((o) => o.recommended),
      ]),
    ).toEqual([
      ["D1", 2, 0],
      ["D2", 2, 0],
    ]);
    expect(plan.views.map((v) => [v.id, v.kind, v.d2Blocks])).toEqual([
      ["V1", "What changes", 1],
      ["V2", "How it flows", 1],
      ["V3", "What data", 1],
    ]);
    expect(plan.views[0]!.title).toBe(
      "Exports run in a worker, outside the API request",
    );
    expect(plan.views[0]!.source.split("\n")[0]).toBe(
      "owner: Account owner {class: person}",
    );
    expect(plan.steps.map((s) => [s.id, s.depends, s.touches, s.pr])).toEqual([
      [1, [], ["exports"], "A"],
      [2, [1], ["backend.api", "backend.jobs"], "B"],
      [3, [2], ["backend.worker", "files"], "C"],
    ]);
    expect(plan.risks).toHaveLength(1);
  });

  it("points a view's source at its first line in the plan", () => {
    const plan = parsePlan(example);
    const lines = example.split("\n");
    const v = plan.views[0]!;
    expect(lines[v.sourceLine! - 1]).toBe(v.source.split("\n")[0]);
  });

  it("keeps a decision's written number and ignores headings inside code", () => {
    const plan = parsePlan(
      "# T\n\n## Decisions\n\n### D3: Which?\n\n- a\n- b\n\n## Views\n\n### What changes: x\n\n```d2\n### not a view\na -> b: c\n```\n\n## Steps\n\n1. One\n",
    );
    expect(plan.decisions[0]!.id).toBe("D3");
    expect(plan.views).toHaveLength(1);
    expect(plan.views[0]!.source).toBe("### not a view\na -> b: c\n");
  });

  it("never throws on text that is not a plan", () => {
    expect(() => parsePlan("")).not.toThrow();
    expect(parsePlan("just words").title).toBeNull();
  });

  it("keeps a heading's own trailing hash, and drops only a closing run", () => {
    const plan = parsePlan(
      "# Port to C# ##\n\n## Views\n\n### What changes: Move the service to C#\n\n```d2\na -> b: c\n```\n",
    );
    expect(plan.title).toBe("Port to C#");
    expect(plan.views[0]!.title).toBe("Move the service to C#");
  });

  it("counts only top-level bullets as options, and reads step fields at any indent", () => {
    const plan = parsePlan(
      "# T\n\n## Decisions\n\n### D1: Q\n\n- (recommended) a\n  - a detail\n- b\n\n## Steps\n\n1. One\n- depends: 2\n- pr: A\n",
    );
    expect(plan.decisions[0]!.options.map((o) => o.text)).toEqual(["a", "b"]);
    expect(plan.steps[0]!.depends).toEqual([2]);
    expect(plan.steps[0]!.pr).toBe("A");
  });

  it("records a code fence that never closes", () => {
    const plan = parsePlan(
      "# T\n\n## Views\n\n### What changes: x\n\n```d2\na -> b: c\n\n## Steps\n\n1. One\n",
    );
    expect(plan.unclosedFence).toBe(7);
    expect(parsePlan(example).unclosedFence).toBeNull();
  });
});
