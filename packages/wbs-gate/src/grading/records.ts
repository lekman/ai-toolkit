import type { CheckFailure, Tree } from "../tree";
import type { DecisionRecord, GradeRecord } from "./types";

import { Trees } from "../tree";
import { TREE_GROUP } from "./types";

/** One line of `checks.jsonl`: a scripted check that failed in one run. */
export interface CheckRecord extends CheckFailure {
  run: string;
}

const CRITERION = /^B([1-9]|10)$/;

/** Reading and validating the JSON Lines record files. */
export class Records {
  /** Parse `checks.jsonl`. */
  static checks(text: string): CheckRecord[] {
    return Records.lines(text, "checks.jsonl").map(([n, v]) => {
      const r = v as Partial<CheckRecord>;
      if (
        typeof r.check !== "string" ||
        typeof r.node !== "string" ||
        typeof r.run !== "string"
      ) {
        throw new Error(`checks.jsonl line ${n}: needs run, check and node`);
      }
      return r as CheckRecord;
    });
  }

  /** Parse `decisions.jsonl`. */
  static decisions(text: string): DecisionRecord[] {
    return Records.lines(text, "decisions.jsonl").map(([n, v]) => {
      const r = v as Partial<DecisionRecord>;
      if (typeof r.group !== "string" || typeof r.differs !== "boolean") {
        throw new Error(`decisions.jsonl line ${n}: needs group and differs`);
      }
      return r as DecisionRecord;
    });
  }

  /** Parse `grades.jsonl`, refusing a score without its evidence. */
  static grades(text: string): GradeRecord[] {
    return Records.lines(text, "grades.jsonl").map(([n, v]) => {
      const r = v as Partial<GradeRecord>;
      const where = `grades.jsonl line ${n}`;
      for (const key of [
        "run",
        "group",
        "grader",
        "model",
        "node",
        "quote",
        "reason",
      ] as const) {
        if (typeof r[key] !== "string" || !(r[key] as string).trim())
          throw new Error(`${where}: ${key} is missing`);
      }
      if (typeof r.criterion !== "string" || !CRITERION.test(r.criterion))
        throw new Error(`${where}: criterion must be B1 to B10`);
      if (typeof r.round !== "number" || r.round < 1)
        throw new Error(`${where}: round must be 1 or more`);
      if (![0, 1, 2, 3].includes(r.score as number))
        throw new Error(`${where}: score must be 0 to 3`);
      if ((r.score as number) <= 1 && !(r.fix ?? "").trim())
        throw new Error(`${where}: a score of 0 or 1 needs a fix`);
      if (r.hash !== undefined && typeof r.hash !== "string")
        throw new Error(`${where}: hash must be text`);
      return r as GradeRecord;
    });
  }

  /**
   * Add the run, round, grader and model to one grader's raw output and
   * validate every line. The grader returns group, criterion, score, node,
   * quote, reason and fix; the coordinator knows the other four.
   */
  static stamp(
    text: string,
    by: { grader: string; model: string; round: number; run: string },
  ): GradeRecord[] {
    const stamped = Records.lines(text, "grader output").map(([, v]) => {
      const raw = { ...(v as Partial<GradeRecord>) };
      if (typeof raw.score === "number" && raw.score > 1) delete raw.fix;
      return { ...raw, ...by };
    });
    return Records.grades(Records.write(stamped));
  }

  /**
   * The grades for groups the tree still has, and for the whole tree. A
   * rewrite can remove a group, and its old grades must not be judged.
   */
  static current(grades: GradeRecord[], tree: Tree): GradeRecord[] {
    const groups = new Set(Trees.groups(tree).map((g) => g.parent.id));
    return grades.filter((g) => g.group === TREE_GROUP || groups.has(g.group));
  }

  /** Render records as JSON Lines, one record per line. */
  static write(records: object[]): string {
    return (
      records.map((r) => JSON.stringify(r)).join("\n") +
      (records.length > 0 ? "\n" : "")
    );
  }

  private static lines(text: string, file: string): [number, unknown][] {
    const out: [number, unknown][] = [];
    text.split("\n").forEach((line, i) => {
      if (!line.trim()) return;
      try {
        out.push([i + 1, JSON.parse(line)]);
      } catch {
        throw new Error(`${file} line ${i + 1}: not valid JSON`);
      }
    });
    return out;
  }
}
