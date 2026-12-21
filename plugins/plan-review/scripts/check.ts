/**
 * Checks a plan for what makes it hard to review. Each issue names where it
 * is, the plan line and the fix. The rules follow jordyvanvorselen/
 * herdr-architect's lint.js (MIT), see NOTICE.
 */
import {
  CLASSES,
  classUses,
  objectsOf,
  renderSvg,
  STATUSES,
  styleUses,
  unlabelled,
  validate,
} from "./d2.ts";
import { type Plan, REQUIRED, SECTIONS, type View } from "./plan.ts";

export interface Issue {
  severity: "error" | "warning";
  rule: string;
  where: string;
  line: number | null;
  message: string;
}

/** Shapes in one view above which the check warns, and above which it fails. */
export const SHAPE_BUDGET = 12;
export const SHAPE_LIMIT = 20;

const issue = (
  severity: Issue["severity"],
  rule: string,
  where: string,
  line: number | null | undefined,
  message: string,
): Issue => ({ severity, rule, where, line: line ?? null, message });

const named = (v: View) => `${v.id} "${v.heading}"`;

function structure(plan: Plan): Issue[] {
  const out: Issue[] = [];
  if (plan.unclosedFence)
    out.push(
      issue(
        "error",
        "unclosed-fence",
        "plan",
        plan.unclosedFence,
        "The code block that opens here never closes, so everything after it is read as code. Add the closing ``` line.",
      ),
    );
  if (!plan.title)
    out.push(
      issue(
        "error",
        "title",
        "plan",
        1,
        'The plan has no title. Start the file with "# <plan title>".',
      ),
    );
  if (!plan.goal)
    out.push(
      issue(
        "warning",
        "goal",
        "plan",
        plan.titleLine,
        'The plan has no goal. Add "> Goal: <one sentence>" under the title.',
      ),
    );
  const seen = new Map<string, number>();
  for (const s of plan.sections) {
    if (!s.canonical) {
      out.push(
        issue(
          "warning",
          "unknown-section",
          "plan",
          s.line,
          `"## ${s.name}" is not a plan section. Move its text into a view, a step or Risks. The sections are ${SECTIONS.join(", ")}.`,
        ),
      );
      continue;
    }
    if (seen.has(s.canonical))
      out.push(
        issue(
          "error",
          "section-order",
          "plan",
          s.line,
          `"## ${s.canonical}" appears twice. Merge the two into one section.`,
        ),
      );
    seen.set(s.canonical, s.line);
  }
  const order = plan.sections.filter((s) => s.canonical);
  for (let i = 1; i < order.length; i++) {
    const a = order[i - 1]!;
    const b = order[i]!;
    if (SECTIONS.indexOf(b.canonical!) < SECTIONS.indexOf(a.canonical!))
      out.push(
        issue(
          "error",
          "section-order",
          "plan",
          b.line,
          `"## ${b.canonical}" comes after "## ${a.canonical}". Keep the sections in the order ${SECTIONS.join(", ")}.`,
        ),
      );
  }
  for (const name of REQUIRED)
    if (!seen.has(name))
      out.push(
        issue(
          "error",
          "missing-section",
          "plan",
          null,
          `The plan has no "## ${name}" section. Add it.`,
        ),
      );
  if (seen.has("Views") && !plan.views.length)
    out.push(
      issue(
        "error",
        "missing-section",
        "plan",
        seen.get("Views")!,
        '"## Views" has no views. Add at least one "### What changes: <claim>" view with a d2 block.',
      ),
    );
  if (seen.has("Steps") && !plan.steps.length)
    out.push(
      issue(
        "error",
        "missing-section",
        "plan",
        seen.get("Steps")!,
        '"## Steps" has no steps. Add numbered steps such as "1. <step title>".',
      ),
    );
  return out;
}

function decisions(plan: Plan): Issue[] {
  const out: Issue[] = [];
  const ids = new Set<string>();
  for (const d of plan.decisions) {
    const name = `${d.id} "${d.question}"`;
    if (ids.has(d.id))
      out.push(
        issue(
          "error",
          "decision-id",
          d.id,
          d.line,
          `Two decisions are called ${d.id}. Give each decision its own number.`,
        ),
      );
    ids.add(d.id);
    const n = d.options.length;
    if (n < 2 || n > 4)
      out.push(
        issue(
          "error",
          "decision-options",
          d.id,
          d.line,
          `${name} has ${n} option${n === 1 ? "" : "s"}; a decision needs 2 to 4. ${n < 2 ? "Add the alternatives the reviewer can choose from, or drop the decision." : "Keep the 4 strongest."}`,
        ),
      );
    const rec = d.options.filter((o) => o.recommended).length;
    if (rec > 1)
      out.push(
        issue(
          "error",
          "decision-recommended",
          d.id,
          d.line,
          `${name} marks ${rec} options as recommended. Mark at most one with "(recommended)".`,
        ),
      );
    if (rec === 0 && n >= 2)
      out.push(
        issue(
          "warning",
          "decision-recommended",
          d.id,
          d.line,
          `${name} recommends no option. Mark the one you would pick with "(recommended)".`,
        ),
      );
  }
  return out;
}

function viewText(v: View): Issue[] {
  const out: Issue[] = [];
  if (v.d2Blocks === 0)
    out.push(
      issue(
        "error",
        "d2-block",
        v.id,
        v.line,
        `${named(v)} has no d2 block. Add one \`\`\`d2 block with the diagram.`,
      ),
    );
  if (v.d2Blocks > 1)
    out.push(
      issue(
        "error",
        "d2-block",
        v.id,
        v.line,
        `${named(v)} has ${v.d2Blocks} d2 blocks. Keep one diagram per view and move the others into views of their own.`,
      ),
    );
  if (!v.title)
    out.push(
      issue(
        "warning",
        "view-title",
        v.id,
        v.line,
        `${named(v)} has no claim in its title. Write "### <Kind>: <claim>", such as "How it flows: Exports never block the API".`,
      ),
    );
  else if (v.title.split(/\s+/).length < 4)
    out.push(
      issue(
        "warning",
        "view-title",
        v.id,
        v.line,
        `${named(v)} has a title of fewer than four words. State what the diagram shows as a sentence.`,
      ),
    );
  const at = (line: number) => (v.sourceLine ?? v.line) + line - 1;
  for (const u of classUses(v.source))
    if (!CLASSES.includes(u.name))
      out.push(
        issue(
          "error",
          "unknown-class",
          v.id,
          at(u.line),
          `${named(v)} uses the unknown class "${u.name}". Use one of ${CLASSES.join(", ")}.`,
        ),
      );
  for (const s of styleUses(v.source))
    out.push(
      issue(
        "error",
        "inline-style",
        v.id,
        at(s.line),
        `${named(v)} sets ${s.key}. Remove it and use a class: colours come from the plugin.`,
      ),
    );
  for (const c of unlabelled(v.source))
    out.push(
      issue(
        "error",
        "connection-label",
        v.id,
        at(c.line),
        `${named(v)} has an unlabelled connection \`${c.text}\`. Label it with what flows or why, as \`${c.text}: <label>\`.`,
      ),
    );
  return out;
}

/** What d2 says about a view, and the shapes it draws. */
export interface ViewFacts {
  diagnostics: {
    severity: "error" | "warning";
    message: string;
    line: number | null;
  }[];
  shapes: string[];
  connections: string[];
}

/** Validates and renders every view with d2. */
export function viewFacts(plan: Plan, d2: string): Record<string, ViewFacts> {
  const facts: Record<string, ViewFacts> = {};
  for (const v of plan.views) {
    if (!v.source) continue;
    const diagnostics = validate(v.source, d2);
    let shapes: string[] = [];
    let connections: string[] = [];
    if (!diagnostics.some((d) => d.severity === "error"))
      try {
        ({ shapes, connections } = objectsOf(renderSvg(v.source, d2)));
      } catch (error) {
        diagnostics.push({
          severity: "error",
          message: (error as Error).message,
          line: null,
        });
      }
    facts[v.id] = { diagnostics, shapes, connections };
  }
  return facts;
}

function compiled(plan: Plan, facts: Record<string, ViewFacts>): Issue[] {
  const out: Issue[] = [];
  for (const v of plan.views) {
    const f = facts[v.id];
    if (!f) continue;
    for (const d of f.diagnostics)
      out.push(
        issue(
          d.severity,
          d.severity === "error" ? "d2-compile" : "d2-warning",
          v.id,
          d.line ? (v.sourceLine ?? v.line) + d.line - 1 : v.line,
          `${named(v)}: d2 says "${d.message}". Fix the d2 source.`,
        ),
      );
    const n = f.shapes.length;
    if (n > SHAPE_LIMIT)
      out.push(
        issue(
          "error",
          "budget",
          v.id,
          v.line,
          `${named(v)} has ${n} shapes; the limit is ${SHAPE_LIMIT}. Split it into an overview and a detail view.`,
        ),
      );
    else if (n > SHAPE_BUDGET)
      out.push(
        issue(
          "warning",
          "budget",
          v.id,
          v.line,
          `${named(v)} has ${n} shapes; the budget is ${SHAPE_BUDGET}. Split it into an overview and a detail view.`,
        ),
      );
  }
  return out;
}

/** Steps whose dependencies form a cycle, each cycle once. */
export function cycles(steps: Plan["steps"]): number[][] {
  const next = new Map(steps.map((s) => [s.id, s.depends]));
  const found: number[][] = [];
  const keys = new Set<string>();
  const walk = (id: number, path: number[]) => {
    const at = path.indexOf(id);
    if (at >= 0) {
      const cycle = path.slice(at);
      const start = cycle.indexOf(Math.min(...cycle));
      const turned = [...cycle.slice(start), ...cycle.slice(0, start)];
      const key = turned.join(",");
      if (!keys.has(key)) {
        keys.add(key);
        found.push(turned);
      }
      return;
    }
    for (const d of next.get(id) ?? []) if (next.has(d)) walk(d, [...path, id]);
  };
  for (const s of steps) walk(s.id, []);
  return found;
}

function stepIssues(
  plan: Plan,
  facts: Record<string, ViewFacts> | null,
): Issue[] {
  const out: Issue[] = [];
  const ids = new Set<number>();
  for (const s of plan.steps) {
    if (ids.has(s.id))
      out.push(
        issue(
          "error",
          "step-number",
          `S${s.id}`,
          s.line,
          `Step ${s.id} is numbered twice. Number the steps 1, 2, 3 in order.`,
        ),
      );
    ids.add(s.id);
  }
  for (const s of plan.steps) {
    for (const token of s.dependsInvalid)
      out.push(
        issue(
          "error",
          "step-depends",
          `S${s.id}`,
          s.line,
          `Step ${s.id} has "depends: ${token}", which is not a step number. List step numbers separated by commas.`,
        ),
      );
    for (const d of s.depends)
      if (!ids.has(d))
        out.push(
          issue(
            "error",
            "step-depends",
            `S${s.id}`,
            s.line,
            `Step ${s.id} depends on step ${d}, which does not exist. Refer to an existing step.`,
          ),
        );
  }
  for (const cycle of cycles(plan.steps))
    out.push(
      issue(
        "error",
        "step-cycle",
        `S${cycle[0]}`,
        plan.steps.find((s) => s.id === cycle[0])?.line,
        `Steps ${[...cycle, cycle[0]].join(" -> ")} depend on each other in a cycle. Remove one of these dependencies.`,
      ),
    );
  if (facts) {
    const objects = new Set(Object.values(facts).flatMap((f) => f.shapes));
    if (objects.size)
      for (const s of plan.steps)
        for (const t of s.touches)
          if (!objects.has(t))
            out.push(
              issue(
                "error",
                "step-touches",
                `S${s.id}`,
                s.line,
                `Step ${s.id} touches "${t}", which is not a part in any view. Use the d2 id of a shape, such as ${[...objects][0]}.`,
              ),
            );
  }
  return out;
}

function change(plan: Plan): Issue[] {
  const out: Issue[] = [];
  const marked = plan.views.some((v) =>
    classUses(v.source).some((u) => STATUSES.includes(u.name)),
  );
  if (plan.views.length && !marked)
    out.push(
      issue(
        "warning",
        "no-change",
        "plan",
        null,
        'No part in any view is marked new, changed or removed, so the plan shows nothing changing. Use the status classes in a "What changes" view.',
      ),
    );
  const first = plan.views[0];
  if (first && first.kind.toLowerCase() !== "what changes")
    out.push(
      issue(
        "warning",
        "first-view",
        first.id,
        first.line,
        `The first view ${first.id} is "${first.kind}". Put a "What changes" view first, so the reviewer sees the change before the details.`,
      ),
    );
  return out;
}

/**
 * Every issue in a plan. With `d2` (the binary's path) the views are also
 * compiled and their shapes counted; without it, one error says d2 is missing.
 */
export function checkPlan(plan: Plan, d2: null | string): Issue[] {
  const facts = d2 ? viewFacts(plan, d2) : null;
  const issues = [
    ...structure(plan),
    ...decisions(plan),
    ...plan.views.flatMap(viewText),
    ...(facts ? compiled(plan, facts) : []),
    ...stepIssues(plan, facts),
    ...change(plan),
  ];
  if (!d2)
    issues.unshift(
      issue(
        "error",
        "d2-missing",
        "plan",
        null,
        "d2 is not installed, so the views were not compiled. Install it with `brew install d2` (or see https://d2lang.com/tour/install) and run the check again.",
      ),
    );
  return issues;
}

export const hasErrors = (issues: readonly Issue[]) =>
  issues.some((i) => i.severity === "error");

/** One line per issue: "plan.md:42: error: <message>". */
export const formatIssues = (issues: readonly Issue[], file: string) =>
  issues.map(
    (i) => `${file}${i.line ? `:${i.line}` : ""}: ${i.severity}: ${i.message}`,
  );
