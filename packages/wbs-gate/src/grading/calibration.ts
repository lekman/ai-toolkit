import type { ParentGroup, Sources, Tree, TreeNode } from "../tree";
import type {
  CalibrationScore,
  Confidence,
  Criterion,
  DependencyView,
  GradeRecord,
  GroupView,
} from "./types";

import { Trees } from "../tree";
import { PassRules } from "./pass-rule";
import { GROUP_CRITERIA } from "./pass-rule";

/** Where the rubric is published, so a sheet copied into another repository still links to it. */
export const RUBRIC_URL =
  "https://github.com/lekman/ai-toolkit/blob/main/practices/factory/wbs/shape-rubric.md";

/** The practice page the sheet follows. */
export const PRACTICE_URL =
  "https://github.com/lekman/ai-toolkit/blob/main/practices/factory/calibration.md";

/** The name and question of each group criterion, as the shape rubric words them. */
export const QUESTIONS: Record<string, { name: string; question: string }> = {
  B1: {
    name: "Coverage",
    question:
      "Do the children together deliver the parent's outcome, with nothing missing?",
  },
  B2: {
    name: "No excess",
    question: "Does every child stay inside the parent's scope and non-goals?",
  },
  B3: {
    name: "Separation",
    question:
      "Could two children be built by different agents without doing the same work?",
  },
  B4: {
    name: "Outcome wording",
    question:
      "Does each outcome state a result that can be observed, and not an activity or a solution?",
  },
  B5: {
    name: "Independent delivery",
    question:
      "Can each feature be released alone? Can each story be built and verified alone?",
  },
  B6: {
    name: "Level fit",
    question:
      "Is each node the right type? For example, not a task written as a story.",
  },
  B7: {
    name: "Size sense",
    question:
      "Is each leaf's size believable, and is it small enough to review in one sitting?",
  },
  B8: {
    name: "Dependency sense",
    question:
      "Are the stated dependencies real, and is any obvious one missing?",
  },
};

/** How to choose a score, word for word as the shape rubric and the grader prompt say it. */
export const SCORE_RULES: string[] = [
  "Score 2 only when the fix changes wording alone. When the fix adds, moves or removes a child, a dependency or a covered source, the score is 1 at most.",
  "Score the finding, not your hope that a builder notices it. Two scorers who write the same finding must reach the same score.",
  "Count a dependency as stated when the node has it, when its parent has it, or when another stated dependency leads to it.",
  "Judge a node's own dependencies in the group where that node is a child. In the group where it is the parent, use them only to judge its children.",
  "Judge B5 on the features in an epic's group and on the stories in a feature's group. Score a fault one level down in the group it belongs to.",
];

/** The score scale, as the shape rubric words it, and N/A. */
export const SCALE: [string, string][] = [
  ["0", "Fails. The problem would cause wrong or wasted work."],
  ["1", "Weak. A builder would have to ask a question or guess."],
  ["2", "Acceptable. A builder could proceed. Minor wording issues only."],
  ["3", "Strong. Nothing to change."],
  [
    "N/A",
    "The question does not apply to this group. Give the reason in the note. It is left out of agreement.",
  ],
];

const CONFIDENCE: Confidence[] = ["high", "medium", "low"];

/** How the calibration sheet picks its groups. */
export interface SheetOptions {
  count: number;
  random: () => number;
  seed: number;
  /** The source items, so the sheet can quote what a parent covers. */
  sources?: Sources;
  /** The whole tree, for each child's leaves and the titles of its dependencies. */
  tree?: Tree;
}

/** Agreement between the scorers and the graders on one criterion. */
export interface Agreement {
  criterion: Criterion;
  exact: number;
  /** Pairs of two graders on the same calibration group. */
  graderPairs: number;
  /** Grader pairs whose scores both pass or both fail. */
  graderSameSide: number;
  pairs: number;
  /** Pairs of a scorer and a grader whose scores both pass or both fail. */
  sameSide: number;
}

/**
 * How to read one rubric question. "scorers" means the graders agree with
 * the scorers. "habit" means the graders agree with each other and not with
 * the scorers, which points to a habit on one side. "none" means nobody
 * agrees, so the question is unclear.
 */
export type Reading = "habit" | "none" | "scorers";

/** The share of pairs on the same side of the pass line that counts as agreement. */
export const AGREEMENT_TARGET = 0.8;

/** The calibration sheet: groups for scorer agents, which are not the graders, to score. */
export class Calibration {
  /**
   * Agreement by criterion. Each scorer's score is compared with each
   * grader's score for the same group and criterion in that grader's latest
   * round, so one score with three graders makes three pairs. Two scores
   * agree when both pass or both fail, because that decides what happens to
   * the group. An N/A score is left out.
   */
  static agreement(
    scores: CalibrationScore[],
    grades: GradeRecord[],
  ): Agreement[] {
    const latest = new Map<string, number>();
    const key = (g: GradeRecord): string => `${g.group}\u0000${g.grader}`;
    for (const g of grades)
      latest.set(key(g), Math.max(latest.get(key(g)) ?? 0, g.round));
    const side = (score: number): boolean => score >= 2;
    const scored = scores.filter(
      (o): o is CalibrationScore & { score: number } => o.score !== null,
    );
    return GROUP_CRITERIA.map((criterion) => {
      let exact = 0;
      let pairs = 0;
      let sameSide = 0;
      let graderPairs = 0;
      let graderSameSide = 0;
      for (const o of scored.filter((x) => x.criterion === criterion)) {
        const own = grades.filter(
          (g) =>
            g.group === o.group &&
            g.criterion === criterion &&
            g.round === latest.get(key(g)),
        );
        const given = [...PassRules.perGrader(own).values()];
        for (const score of given) {
          pairs += 1;
          if (score === o.score) exact += 1;
          if (side(score) === side(o.score)) sameSide += 1;
        }
        for (let i = 0; i < given.length; i++)
          for (let j = i + 1; j < given.length; j++) {
            graderPairs += 1;
            if (side(given[i] ?? 0) === side(given[j] ?? 0))
              graderSameSide += 1;
          }
      }
      return {
        criterion,
        exact,
        graderPairs,
        graderSameSide,
        pairs,
        sameSide,
      };
    });
  }

  /**
   * The same groups as the sheet, as one HTML file for a phone: the scale
   * and the questions on the first screen, then one group per screen. It has
   * no score cells; the scorers use the Markdown sheet, and the operator
   * reads a group here before deciding a difference.
   */
  static html(groups: ParentGroup[], options: SheetOptions): string {
    const views = Calibration.pick(groups, options).map((g) =>
      Calibration.view(g, options),
    );
    const e = Calibration.escape;
    const node = (n: TreeNode) =>
      `<span class="id">${e(n.id)}</span> <span class="type">${e(n.type)}</span> ${e(n.title)}`;
    const list = (items: string[]) =>
      items.length
        ? `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`
        : '<p class="none">None</p>';
    const screens = views.map((v, i) => {
      const children = v.children.map((c) => {
        const sizes =
          c.leaves.length === 1 && c.leaves[0]?.node.id === c.node.id
            ? `<p><b>Size</b> ${e(c.node.size ?? "none given")}</p>`
            : `<p><b>Leaves</b></p>${list(c.leaves.map((l) => `<span class="size">${e(l.node.size ?? "?")}</span> ${node(l.node)}: ${e(l.node.outcome)}${e(Calibration.needs(l.dependsOn))}`))}`;
        return `<div class="child">
<h3>${node(c.node)}</h3>
<p><b>Outcome</b> ${e(c.node.outcome)}</p>
<p><b>Non-goals</b></p>${list((c.node.non_goals ?? []).map(e))}
<p><b>Depends on</b></p>${list(c.dependsOn.map((d) => `${e(d.id)} ${e(d.title)}`))}
${sizes}
</div>`;
      });
      const rows = GROUP_CRITERIA.map((c) => {
        const na = v.notApplicable[c];
        return `<tr><th>${c}</th><td>${e(QUESTIONS[c]?.question ?? "")}${na ? `<div class="na">N/A: ${e(na)}</div>` : ""}</td></tr>`;
      }).join("");
      const covers = v.covers.map(
        (s) =>
          `<b>${e(s.id)}</b> ${s.text ? e(s.text) : "<i>not in sources.yaml</i>"}${s.from ? ` <span class="from">${e(s.from)}</span>` : ""}`,
      );
      return `<section>
<p class="count">${i + 1} of ${views.length}</p>
<h2>${node(v.parent)}</h2>
<p><b>Outcome</b> ${e(v.parent.outcome)}</p>
<p><b>Non-goals</b></p>${list((v.parent.non_goals ?? []).map(e))}
<p><b>Covers</b></p>${list(covers)}
<p><b>Depends on</b></p>${list(v.dependsOn.map((d) => `${e(d.id)} ${e(d.title)}`))}
<h3 class="kids">Children</h3>
${children.join("\n")}
<h3 class="kids">Questions</h3>
<table>${rows}</table>
</section>`;
    });
    const scale = SCALE.map(
      ([k, v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`,
    ).join("");
    const questions = GROUP_CRITERIA.map(
      (c) =>
        `<tr><th>${c}</th><td><b>${e(QUESTIONS[c]?.name ?? "")}</b> ${e(QUESTIONS[c]?.question ?? "")}</td></tr>`,
    ).join("");
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Calibration sheet</title>
<style>
html{scroll-snap-type:y mandatory}
*{box-sizing:border-box}body{margin:0;font:17px/1.45 -apple-system,system-ui,sans-serif;color:#1d1d1f;background:#f5f5f7;overflow-wrap:anywhere}
section{scroll-snap-align:start;min-height:100svh;box-sizing:border-box;padding:20px 16px 32px;max-width:720px;margin:0 auto;border-bottom:8px solid #d2d2d7;background:#fff}
h1{font-size:1.4em;margin:.2em 0}h2{font-size:1.25em;margin:.3em 0}h3{font-size:1.05em;margin:.8em 0 .2em}
.kids{color:#6e6e73;text-transform:uppercase;font-size:.8em;letter-spacing:.05em;margin-top:1.4em}
.child{border-left:3px solid #0071e3;padding-left:10px;margin:.8em 0}
.id{font-family:ui-monospace,monospace;color:#0071e3}.type{font-size:.8em;color:#6e6e73;text-transform:uppercase}
.size{display:inline-block;min-width:1.8em;text-align:center;font-weight:600;background:#e8f0fe;border-radius:4px}
.from{color:#6e6e73;font-size:.85em}.none{color:#6e6e73}.count{color:#6e6e73;font-size:.85em;margin:0}
.na{color:#b25000;font-size:.9em;margin-top:.2em}
p{margin:.3em 0}ul{margin:.2em 0;padding-left:1.2em}li{margin:.25em 0}
table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{text-align:left;vertical-align:top;padding:6px 4px;border-top:1px solid #e5e5ea}th{width:3em}
</style></head><body>
<section>
<h1>Calibration sheet</h1>
<p>${views.length} groups, picked with seed ${options.seed}. Swipe up for one group per screen. Agents score them in copies of <code>calibration-sheet.md</code>.</p>
<h3 class="kids">Scale</h3><table>${scale}</table>
<h3 class="kids">Questions</h3><table>${questions}</table>
</section>
${screens.join("\n")}
</body></html>
`;
  }

  /**
   * Read one scorer's scores back from a filled sheet. Empty cells are
   * skipped. A score of 2 or 3 needs a note with a quote, and N/A needs a
   * note with the reason. A group's confidence, when given, is set on each
   * of its scores. Sheets with and without the question column both read.
   */
  static parse(sheet: string): CalibrationScore[] {
    const out: CalibrationScore[] = [];
    const confidence = new Map<string, Confidence>();
    let group: string | undefined;
    for (const line of sheet.split("\n")) {
      const heading = /^## ([EFST]-\d+)\b/.exec(line);
      if (heading) {
        group = heading[1];
        continue;
      }
      const sure = /^\*\*Confidence[^*]*\*\*:?\s*(.*)$/.exec(line);
      if (sure && group) {
        const value = (sure[1] ?? "").trim().toLowerCase();
        if (!value) continue;
        if (!CONFIDENCE.includes(value as Confidence))
          throw new Error(
            `calibration sheet: ${group} confidence is "${value}"; use high, medium or low`,
          );
        confidence.set(group, value as Confidence);
        continue;
      }
      if (!group || !/^\|\s*B[1-8]\s*\|/.test(line)) continue;
      const cells = Calibration.cells(line);
      const criterion = cells[0] as Criterion;
      // A sheet with a question column has four cells; an older one has three.
      const [scoreCell, note] =
        cells.length >= 4 ? [cells[2], cells[3]] : [cells[1], cells[2]];
      const value = (scoreCell ?? "").toUpperCase();
      if (!value) continue;
      if (value === "N/A" || value === "NA") {
        if (!note)
          throw new Error(
            `calibration sheet: ${group} ${criterion} is N/A with no reason`,
          );
        out.push({ criterion, group, note, score: null });
        continue;
      }
      if (!/^[0-3]$/.test(value))
        throw new Error(
          `calibration sheet: ${group} ${criterion} score "${scoreCell}" is not 0, 1, 2, 3 or N/A`,
        );
      const score = Number(value);
      if (score >= 2 && !note)
        throw new Error(
          `calibration sheet: ${group} ${criterion} scores ${score} with no quote`,
        );
      out.push({ criterion, group, ...(note ? { note } : {}), score });
    }
    return out.map((s) =>
      confidence.has(s.group)
        ? { ...s, confidence: confidence.get(s.group) }
        : s,
    );
  }

  /** How many score rows a sheet leaves empty. */
  static blank(sheet: string): number {
    return sheet.split("\n").filter((line) => {
      if (!/^\|\s*B[1-8]\s*\|/.test(line)) return false;
      const cells = Calibration.cells(line);
      return !(cells.length >= 4 ? cells[2] : cells[1]);
    }).length;
  }

  /** The model named on the sheet, when it names one. */
  static model(sheet: string): string | undefined {
    const line = /^\*\*Scorer model:\*\*[ \t]*(.*)$/m.exec(sheet);
    return line?.[1]?.trim() || undefined;
  }

  /** Read one question's agreement as one of the three outcomes. */
  static reading(a: Agreement): Reading {
    if (a.pairs > 0 && a.sameSide / a.pairs >= AGREEMENT_TARGET)
      return "scorers";
    if (
      a.graderPairs > 0 &&
      a.graderSameSide / a.graderPairs >= AGREEMENT_TARGET
    )
      return "habit";
    return "none";
  }

  /**
   * Write the sheet for `count` groups picked by `random`, which `seed`
   * started. The scale and the questions come first. Each group then shows
   * what scoring it needs: the parent with the text of each source item it
   * covers and its own dependencies, and each child with its dependencies by
   * title and its leaves with their sizes and dependencies. A question that cannot apply is filled as N/A with the
   * reason. There are no grader scores. Groups that passed, failed or split
   * the graders can all be drawn, because a scorer reads no grades and no
   * shape view.
   */
  static sheet(groups: ParentGroup[], options: SheetOptions): string {
    const views = Calibration.pick(groups, options).map((g) =>
      Calibration.view(g, options),
    );
    // A backslash is escaped first, so one before a pipe cannot undo the pipe's escape.
    const cell = (s: string) =>
      s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ");
    const lines = [
      "# Calibration Sheet",
      "",
      `Score each group on B1 to B8. Do not read \`grades.jsonl\`, \`shape.md\`, \`report.md\` or another scorer's sheet. ${views.length} groups, picked at random with seed ${options.seed}, whether the graders passed them or not. The [shape rubric](${RUBRIC_URL}) and [Calibration for Agent Grading](${PRACTICE_URL}) say more.`,
      "",
      "Each group holds what scoring it needs: the parent with its own dependencies, the text of each source item it covers, and each child with its dependencies and its leaves with their sizes and dependencies. The parent's dependencies apply to each of its children. The graders read the same nodes, with the whole `tree.yaml` and `sources.yaml` beside this sheet.",
      "",
      "For each row, write the score and a note. A score of 2 or 3 needs a quote from the group in the note, word for word and in double quotes. Write N/A when the question does not apply, with the reason in the note; N/A is left out of agreement. Give each group a confidence: high, medium or low.",
      "",
      "Write your exact model id on the next line, such as `claude-sonnet-5-5`.",
      "",
      "**Scorer model:** ",
      "",
      "## Scale",
      "",
      "| Score | Meaning |",
      "| ----- | ------- |",
      ...SCALE.map(([k, v]) => `| ${k} | ${v} |`),
      "",
      "## How to Choose the Score",
      "",
      ...SCORE_RULES.map((r, i) => `${i + 1}. ${r}`),
      "",
      "## Questions",
      "",
      "| Id | Criterion | Question |",
      "| -- | --------- | -------- |",
      ...GROUP_CRITERIA.map(
        (c) => `| ${c} | ${QUESTIONS[c]?.name} | ${QUESTIONS[c]?.question} |`,
      ),
      "",
    ];
    // A line break in tree or source text would start a new sheet line, which could
    // read as a score row or a group heading, so every value stays on one line.
    const flat = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ");
    const nodeLine = (n: TreeNode) => flat(`${n.id} · ${n.type} · ${n.title}`);
    const bullets = (items: string[]) =>
      items.length ? items.map((i) => `  - ${flat(i)}`) : ["  - None"];
    for (const v of views) {
      lines.push(
        "---",
        "",
        `## ${v.parent.id} ${flat(v.parent.title)}`,
        "",
        "**Confidence (high, medium or low):** ",
        "",
        `### Parent: ${nodeLine(v.parent)}`,
        "",
        `- **Outcome:** ${flat(v.parent.outcome)}`,
        "- **Non-goals:**",
        ...bullets(v.parent.non_goals ?? []),
        "- **Covers:**",
        ...bullets(
          v.covers.map(
            (s) =>
              `${s.id}${s.from ? ` (${s.from})` : ""}: ${s.text ?? "not in sources.yaml"}`,
          ),
        ),
        "- **Depends on:**",
        ...bullets(v.dependsOn.map((d) => `${d.id} ${d.title}`)),
        "",
        "### Children",
        "",
      );
      for (const c of v.children) {
        lines.push(
          `#### ${nodeLine(c.node)}`,
          "",
          `- **Outcome:** ${flat(c.node.outcome)}`,
          "- **Non-goals:**",
          ...bullets(c.node.non_goals ?? []),
          "- **Depends on:**",
          ...bullets(c.dependsOn.map((d) => `${d.id} ${d.title}`)),
        );
        if (c.leaves.length === 1 && c.leaves[0]?.node.id === c.node.id)
          lines.push(`- **Size:** ${c.node.size ?? "none given"}`);
        else
          lines.push(
            "- **Leaves:**",
            ...bullets(
              c.leaves.map(
                (l) =>
                  `${l.node.size ?? "no size"} · ${nodeLine(l.node)}: ${l.node.outcome}${Calibration.needs(l.dependsOn)}`,
              ),
            ),
          );
        lines.push("");
      }
      lines.push(
        "### Scores",
        "",
        "| Id | Question | Score | Note |",
        "| -- | -------- | ----- | ---- |",
        ...GROUP_CRITERIA.map((c) => {
          const na = v.notApplicable[c];
          return `| ${c} | ${cell(`${QUESTIONS[c]?.name}. ${QUESTIONS[c]?.question}`)} | ${na ? "N/A" : ""} | ${na ? cell(na) : ""} |`;
        }),
        "",
      );
    }
    return lines.join("\n");
  }

  /**
   * The cells of a table row. A pipe ends a cell unless an odd number of
   * backslashes comes before it: \| is part of the cell, \\| ends it.
   */
  private static cells(line: string): string[] {
    const out: string[] = [];
    let cell = "";
    let slashes = 0;
    for (const ch of line) {
      if (ch === "|" && slashes % 2 === 0) {
        out.push(cell.trim());
        cell = "";
      } else cell += ch;
      slashes = ch === "\\" ? slashes + 1 : 0;
    }
    out.push(cell.trim());
    return out.slice(1, -1);
  }

  private static escape(s: string): string {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /** A leaf's dependencies as the end of its line, or nothing when it has none. */
  private static needs(dependsOn: DependencyView[]): string {
    return dependsOn.length
      ? ` (depends on ${dependsOn.map((d) => `${d.id} ${d.title}`).join("; ")})`
      : "";
  }

  /**
   * The groups the sheet shows, in id order. The draw is the same for the
   * same groups and seed, so a sheet can be written again.
   */
  private static pick(
    groups: ParentGroup[],
    options: SheetOptions,
  ): ParentGroup[] {
    const pool = [...groups];
    const picked: ParentGroup[] = [];
    while (picked.length < options.count && pool.length > 0) {
      const [g] = pool.splice(Math.floor(options.random() * pool.length), 1);
      if (g) picked.push(g);
    }
    return picked.sort((a, b) => PassRules.byGroupId(a.parent.id, b.parent.id));
  }

  /** What the sheet shows for one group, and which questions cannot apply to it. */
  private static view(g: ParentGroup, options: SheetOptions): GroupView {
    const tree = options.tree;
    const byId = tree
      ? Trees.index(tree)
      : new Map(g.children.map((c) => [c.id, c]));
    const sources = new Map(
      (options.sources?.sources ?? []).map((s) => [s.id, s]),
    );
    const dependsOn = (node: TreeNode): DependencyView[] =>
      (node.depends_on ?? []).map((id) => ({
        id,
        title: byId.get(id)?.title ?? "not in the tree",
      }));
    const children = g.children.map((node) => ({
      dependsOn: dependsOn(node),
      leaves: (tree ? Trees.leavesUnder(tree, node.id) : [node]).map(
        (leaf) => ({ dependsOn: dependsOn(leaf), node: leaf }),
      ),
      node,
    }));
    const notApplicable: Partial<Record<Criterion, string>> = {};
    if (!g.children.some((c) => c.type === "feature" || c.type === "story"))
      notApplicable.B5 =
        "No child is a feature or a story, and the question is about those.";
    if (!children.some((c) => c.leaves.some((l) => l.node.size)))
      notApplicable.B7 =
        "No leaf in this group has a size, so there is no size to judge.";
    return {
      children,
      covers: (g.parent.covers ?? []).map((id) => {
        const s = sources.get(id);
        return s ? { from: s.from, id, text: s.text } : { id };
      }),
      dependsOn: dependsOn(g.parent),
      notApplicable,
      parent: g.parent,
    };
  }
}
