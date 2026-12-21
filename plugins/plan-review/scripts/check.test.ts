import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { checkPlan, cycles, hasErrors } from "./check.ts";
import { d2Binary } from "./d2.ts";
import { parsePlan } from "./plan.ts";

const d2 = d2Binary();
const example = readFileSync(
  join(import.meta.dir, "../examples/csv-export.md"),
  "utf8",
);
const plan = (decisions: string, view: string, steps = "1. One\n") =>
  parsePlan(
    `# T\n\n> Goal: g\n\n## Decisions\n\n${decisions}\n## Views\n\n### What changes: four words of claim\n\n\`\`\`d2\n${view}\n\`\`\`\n\n## Steps\n\n${steps}`,
  );
const ok = "a: A {class: [service; new]}\nb: B {class: store}\na -> b: writes";
const rules = (issues: { rule: string }[]) => issues.map((i) => i.rule);

describe("checkPlan without d2", () => {
  it("passes a good plan apart from the missing binary, and says how to install it", () => {
    const issues = checkPlan(parsePlan(example), null);
    expect(rules(issues)).toEqual(["d2-missing"]);
    expect(issues[0]!.message).toContain("brew install d2");
    expect(hasErrors(issues)).toBe(true);
  });

  it("refuses a decision with one option, five options or two recommended", () => {
    for (const d of [
      "### D1: Q\n\n- (recommended) a\n",
      "### D1: Q\n\n- a\n- b\n- c\n- d\n- (recommended) e\n",
      "### D1: Q\n\n- (recommended) a\n- (recommended) b\n",
    ]) {
      const issues = checkPlan(plan(d, ok), null).filter(
        (i) => i.where === "D1",
      );
      expect(issues[0]!.severity).toBe("error");
      expect(issues[0]!.line).toBe(7);
    }
  });

  it("refuses an unknown class, an inline style and an unlabelled arrow, at their plan lines", () => {
    const issues = checkPlan(
      plan(
        "### D1: Q\n\n- (recommended) a\n- b\n",
        "a: A {class: [widget; new]}\nb.style.fill: red\na -> b {class: new}",
      ),
      null,
    );
    const found = issues.filter(
      (i) => i.where === "V1" && i.severity === "error",
    );
    expect(found.map((i) => [i.rule, i.line])).toEqual([
      ["unknown-class", 17],
      ["inline-style", 18],
      ["connection-label", 19],
    ]);
  });

  it("refuses steps that depend on a missing step or on each other", () => {
    const issues = checkPlan(
      plan("", ok, "1. One\n   - depends: 2\n2. Two\n   - depends: 1, 7, x\n"),
      null,
    );
    expect(rules(issues).filter((r) => r.startsWith("step"))).toEqual([
      "step-depends",
      "step-depends",
      "step-cycle",
    ]);
    expect(cycles(parsePlan(example).steps)).toEqual([]);
  });

  it("requires the views and steps, in order", () => {
    const issues = checkPlan(
      parsePlan("# T\n\n## Steps\n\n1. a\n\n## Decisions\n"),
      null,
    );
    expect(rules(issues)).toContain("missing-section");
    expect(rules(issues)).toContain("section-order");
  });
});

describe("an unclosed code block", () => {
  it("is an error at the line it opens", () => {
    const issues = checkPlan(
      parsePlan(
        "# T\n\n## Views\n\n### What changes: x\n\n```d2\na -> b: c\n\n## Steps\n\n1. One\n",
      ),
      null,
    );
    expect(issues.find((i) => i.rule === "unclosed-fence")?.line).toBe(7);
  });
});

describe.if(!!d2)("checkPlan with d2", () => {
  it("passes the example with no issue", () => {
    expect(checkPlan(parsePlan(example), d2)).toEqual([]);
  });

  it("reports d2's own error at the plan line", () => {
    const issues = checkPlan(
      plan("", "a: A {class: [service; new]}\nx -> "),
      d2,
    );
    const err = issues.find((i) => i.rule === "d2-compile")!;
    expect(err.line).toBe(14);
    expect(err.message).toContain("connection missing destination");
  });

  it("refuses a view with more than 20 shapes, and a step that touches no part", () => {
    const many = Array.from(
      { length: 21 },
      (_, i) => `s${i}: S${i} {class: [service; new]}`,
    ).join("\n");
    const issues = checkPlan(
      plan("", many, "1. One\n   - touches: nowhere\n"),
      d2,
    );
    expect(rules(issues)).toContain("budget");
    expect(rules(issues)).toContain("step-touches");
  });
});
