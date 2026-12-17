import type {
  Criterion,
  CriterionResult,
  Difference,
  GradeRecord,
  Ruling,
  ScorerSheet,
} from "./types";

import { PRACTICE_URL, QUESTIONS } from "./calibration";
import { PassRules } from "./pass-rule";

/** A score at or above this passes a criterion. */
export const PASS_LINE = 2;

/**
 * The real differences between the scorer agents and the graders: the cells
 * where one side says a criterion passes and another says it fails. Two
 * scores on the same side, such as 2 and 3, lead to the same action, so
 * they are left out.
 */
export class Differences {
  /** The real differences, in group and criterion order. */
  static find(sheets: ScorerSheet[], grades: GradeRecord[]): Difference[] {
    const graded = new Map<string, CriterionResult>();
    for (const g of PassRules.judge(grades))
      for (const c of g.criteria)
        if (c.records.length > 0) graded.set(`${g.group} ${c.criterion}`, c);
    const cells = new Map<string, { criterion: Criterion; group: string }>();
    for (const sheet of sheets)
      for (const { criterion, group } of sheet.scores)
        cells.set(`${group} ${criterion}`, { criterion, group });
    const out: Difference[] = [];
    for (const [key, { criterion, group }] of cells) {
      const scorers = sheets.flatMap((sheet) =>
        sheet.scores
          .filter((s) => s.group === group && s.criterion === criterion)
          .flatMap((s) =>
            s.score === null
              ? []
              : [{ name: sheet.name, note: s.note, score: s.score }],
          ),
      );
      const graders = graded.get(key);
      const sides = new Set(scorers.map((s) => s.score >= PASS_LINE));
      if (graders && scorers.length > 0)
        sides.add(!graders.failed.some((rule) => rule !== 3));
      const split = graders !== undefined && graders.failed.includes(3);
      if (sides.size > 1 || (split && scorers.length > 0))
        out.push({ criterion, graders, group, scorers });
    }
    return out.sort(
      (a, b) =>
        PassRules.byGroupId(a.group, b.group) ||
        a.criterion.localeCompare(b.criterion),
    );
  }

  /** `calibration-differences.md`: one section per difference, with an empty ruling for the referee. */
  static render(differences: Difference[], compared: number): string {
    // A line break in a note could start a heading or a ruling, so every value stays on one line.
    const flat = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ");
    const lines = [
      "# Calibration Differences",
      "",
      `${differences.length} real differences in ${compared} compared scores. A difference is real when one side scores below ${PASS_LINE} and another does not, or when the graders are two or more points apart. [Calibration for Agent Grading](${PRACTICE_URL}) says who settles them.`,
      "",
      "The referee fills each ruling. Pass or fail needs evidence from the tree or the sources. A difference they cannot settle gets the ruling operator, with the question to decide as its evidence.",
      "",
    ];
    for (const d of differences) {
      const q = QUESTIONS[d.criterion];
      lines.push(
        `### ${d.group} ${d.criterion}`,
        "",
        `${q?.name}. ${q?.question}`,
        "",
        ...d.scorers.map(
          (s) =>
            `- **${flat(s.name)}** gave ${s.score}${s.note ? `: ${flat(s.note)}` : ""}`,
        ),
        ...(d.graders?.records ?? []).map(
          (g) =>
            `- **Grader ${flat(g.grader)}** gave ${g.score} on ${g.node}: "${flat(g.quote)}" ${flat(g.reason)}`,
        ),
        "",
        "**Ruling (pass, fail or operator):** ",
        "",
        "**Evidence:** ",
        "",
      );
    }
    return lines.join("\n");
  }

  /** Read the rulings back. An empty ruling is open; any other needs evidence. */
  static rulings(text: string): Ruling[] {
    const out: Ruling[] = [];
    for (const line of text.split("\n")) {
      const heading = /^### ([EFST]-\d+) (B[1-8])\s*$/.exec(line);
      if (heading) {
        out.push({
          criterion: heading[2] as Criterion,
          evidence: "",
          group: heading[1] as string,
          ruling: "open",
        });
        continue;
      }
      const last = out.at(-1);
      if (!last) continue;
      const ruling = /^\*\*Ruling[^*]*\*\*\s*(.*)$/.exec(line);
      if (ruling) {
        const value = (ruling[1] ?? "").trim().toLowerCase();
        if (!value) continue;
        if (value !== "pass" && value !== "fail" && value !== "operator")
          throw new Error(
            `calibration differences: ${last.group} ${last.criterion} ruling is "${value}"; use pass, fail or operator`,
          );
        last.ruling = value;
        continue;
      }
      const evidence = /^\*\*Evidence:\*\*\s*(.*)$/.exec(line);
      if (evidence) last.evidence = (evidence[1] ?? "").trim();
    }
    for (const r of out)
      if (r.ruling !== "open" && !r.evidence)
        throw new Error(
          `calibration differences: ${r.group} ${r.criterion} is ruled ${r.ruling} with no evidence`,
        );
    return out;
  }
}
