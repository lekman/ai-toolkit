#!/usr/bin/env bun
/**
 * plan-review: write, check, render and approve an agent's plan.
 *
 *   bun cli.ts init [--force]      write a starter plan
 *   bun cli.ts check [--json]      check the plan and compile its views
 *   bun cli.ts render              save a version and render each view to SVG
 *   bun cli.ts approve             record the current version as approved
 *   bun cli.ts guide               print the path of the plan guide
 *
 * Each command works on `.plan-review/plan.md` in the current folder, or
 * on the file `--plan <path>` names. Exit codes: 0 fine, 1 the plan has
 * errors or the command failed, 2 the command was used wrongly.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

import { checkPlan, formatIssues, hasErrors } from "./check.ts";
import { d2Binary, renderSvg } from "./d2.ts";
import { parsePlan, type Plan } from "./plan.ts";

const HERE = import.meta.dir;
export const GUIDE = resolve(HERE, "../skills/plan-review/guide.md");
export const STARTER = resolve(HERE, "../examples/starter.md");

/** The versions saved beside a plan, oldest first. */
export function versions(folder: string): number[] {
  const dir = join(folder, "versions");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((f) => /^v(\d+)\.md$/.exec(f)?.[1])
    .filter((n): n is string => !!n)
    .map(Number)
    .sort((a, b) => a - b);
}

/**
 * The views that changed since the earlier version, and those added or
 * removed, by the new version's ids. A view is matched by its heading
 * first, so inserting a view does not mark the ones after it as changed,
 * and then by its id, so a view whose heading was reworded counts as changed.
 */
export function changedViews(
  before: Plan | null,
  after: Plan,
): { added: string[]; changed: string[]; removed: string[] } {
  if (!before)
    return { added: after.views.map((v) => v.id), changed: [], removed: [] };
  const byHeading = new Map(before.views.map((v) => [v.heading, v]));
  const byId = new Map(before.views.map((v) => [v.id, v]));
  const headings = new Set(after.views.map((v) => v.heading));
  const used = new Set<string>();
  const added: string[] = [];
  const changed: string[] = [];
  for (const v of after.views) {
    const same = byHeading.get(v.heading);
    const renamed = byId.get(v.id);
    const was =
      same ??
      (renamed && !headings.has(renamed.heading) && !used.has(renamed.id)
        ? renamed
        : undefined);
    if (!was) {
      added.push(v.id);
      continue;
    }
    used.add(was.id);
    if (
      was.heading !== v.heading ||
      was.source !== v.source ||
      was.prose !== v.prose
    )
      changed.push(v.id);
  }
  return {
    added,
    changed,
    removed: before.views.filter((v) => !used.has(v.id)).map((v) => v.id),
  };
}

/** What changed in the decisions and steps, by id. */
export function changedParts(before: Plan | null, after: Plan) {
  const diff = <T extends { id: string | number }>(
    a: T[],
    b: T[],
    same: (x: T, y: T) => boolean,
  ) => {
    const old = new Map(a.map((x) => [x.id, x]));
    const ids = new Set(b.map((x) => x.id));
    return {
      added: b.filter((x) => !old.has(x.id)).map((x) => x.id),
      changed: b
        .filter((x) => old.has(x.id) && !same(old.get(x.id)!, x))
        .map((x) => x.id),
      removed: a.filter((x) => !ids.has(x.id)).map((x) => x.id),
    };
  };
  if (!before) return null;
  return {
    decisions: diff(
      before.decisions,
      after.decisions,
      (x, y) =>
        JSON.stringify([
          x.question,
          x.options.map((o) => [o.text, o.recommended]),
        ]) ===
        JSON.stringify([
          y.question,
          y.options.map((o) => [o.text, o.recommended]),
        ]),
    ),
    steps: diff(
      before.steps,
      after.steps,
      (x, y) =>
        JSON.stringify([x.title, x.depends, x.touches, x.pr, x.detail]) ===
        JSON.stringify([y.title, y.depends, y.touches, y.pr, y.detail]),
    ),
  };
}

function args(argv: string[]) {
  const [command = "", ...rest] = argv;
  const flags = new Map<string, string | true>();
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith("--")) continue;
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(a.slice(2), next);
      i++;
    } else flags.set(a.slice(2), true);
  }
  return { command, flags };
}

/** Runs one command and returns its exit code. */
export function main(argv: string[], cwd = process.cwd()): number {
  const { command, flags } = args(argv);
  const planPath = resolve(
    cwd,
    String(flags.get("plan") ?? ".plan-review/plan.md"),
  );
  const folder = dirname(planPath);
  const out = (s: string) => console.log(s);

  if (command === "guide") {
    out(GUIDE);
    return 0;
  }
  if (command === "init") {
    if (existsSync(planPath) && !flags.has("force")) {
      console.error(`${planPath} exists. Pass --force to overwrite it.`);
      return 1;
    }
    mkdirSync(folder, { recursive: true });
    copyFileSync(STARTER, planPath);
    out(planPath);
    return 0;
  }
  if (!["check", "render", "approve"].includes(command)) {
    console.error(
      "usage: plan-review init|check|render|approve|guide [--plan <path>]",
    );
    return 2;
  }
  if (!existsSync(planPath)) {
    console.error(`There is no plan at ${planPath}. Run init first.`);
    return 1;
  }
  const text = readFileSync(planPath, "utf8");
  const plan = parsePlan(text);
  const d2 = d2Binary();
  const issues = checkPlan(plan, d2);

  if (command === "check") {
    if (flags.has("json"))
      out(JSON.stringify({ ok: !hasErrors(issues), issues }, null, 2));
    else {
      for (const line of formatIssues(issues, planPath)) out(line);
      const errors = issues.filter((i) => i.severity === "error").length;
      out(
        `${errors} error${errors === 1 ? "" : "s"}, ${issues.length - errors} warning${issues.length - errors === 1 ? "" : "s"}.`,
      );
    }
    return hasErrors(issues) ? 1 : 0;
  }

  if (hasErrors(issues)) {
    for (const line of formatIssues(issues, planPath)) console.error(line);
    console.error("Fix the errors, then run the command again.");
    return 1;
  }

  const saved = versions(folder);
  const last = saved.at(-1);
  const lastText = last
    ? readFileSync(join(folder, "versions", `v${last}.md`), "utf8")
    : null;

  if (command === "approve") {
    if (!last || lastText !== text) {
      console.error(
        "This version has not been rendered and shown. Run render, show it, and approve after the review.",
      );
      return 1;
    }
    writeFileSync(
      join(folder, "approved.md"),
      `<!-- approved: v${last}, ${new Date().toISOString()} -->\n${text}`,
    );
    out(
      JSON.stringify({
        approved: `v${last}`,
        file: join(folder, "approved.md"),
      }),
    );
    return 0;
  }

  // render: a new version when the text changed since the last one saved.
  const version = last && lastText === text ? last : (last ?? 0) + 1;
  // The version this one is compared with: the one saved before it, if any.
  const previous = version - 1;
  const before = saved.includes(previous)
    ? parsePlan(
        readFileSync(join(folder, "versions", `v${previous}.md`), "utf8"),
      )
    : null;
  const dir = join(folder, "render", `v${version}`);
  mkdirSync(dir, { recursive: true });
  const views = plan.views.map((v) => {
    const file = join(dir, `${v.id}.svg`);
    writeFileSync(file, renderSvg(v.source, d2!));
    return { id: v.id, heading: v.heading, file };
  });
  // The version is saved only once every view is drawn, so approve never takes a half-rendered one.
  mkdirSync(join(folder, "versions"), { recursive: true });
  writeFileSync(join(folder, "versions", `v${version}.md`), text);
  out(
    JSON.stringify(
      {
        version,
        title: plan.title,
        goal: plan.goal,
        decisions: plan.decisions.map((d) => ({
          id: d.id,
          question: d.question,
          options: d.options.map((o) =>
            o.recommended ? `${o.text} (recommended)` : o.text,
          ),
        })),
        views,
        since: before
          ? {
              version: previous,
              views: changedViews(before, plan),
              ...changedParts(before, plan),
            }
          : null,
        warnings: formatIssues(issues, planPath),
      },
      null,
      2,
    ),
  );
  return 0;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
