import type { GradeRecord, ScorerSheet } from "./types";

/** Checks on filled sheets that decide how far their scores can be trusted. */
export class ScorerChecks {
  /**
   * One key for every way to write a model, such as "Sonnet 5.5",
   * "claude-sonnet-5-5" and "eu.anthropic.claude-sonnet-5-5-v1:0". Scorers
   * type the name by hand, so it rarely matches the graders' model id.
   */
  static modelKey(model: string): string {
    return model
      .toLowerCase()
      .replace(/^.*\//, "")
      .replace(/\(.*?\)|\[.*?\]/g, "")
      .replace(/^.*anthropic\./, "")
      .replace(/-v\d+(:\d+)?\s*$/, "")
      .replace(/[-@]20\d{6}\s*$/, "")
      .replace(/claude/g, "")
      .replace(/[^a-z0-9]/g, "");
  }

  /** What is wrong with the sheets, one sentence each. Empty when nothing is. */
  static problems(sheets: ScorerSheet[], grades: GradeRecord[]): string[] {
    const out: string[] = [];
    const scored = new Map<string, string>();
    for (const s of sheets) {
      if (s.blank) out.push(`${s.name} has ${s.blank} rows with no score`);
      const unquoted = s.scores.filter(
        (x) => (x.score ?? 0) >= 2 && !/["“][^"”]+["”]/.test(x.note ?? ""),
      );
      if (unquoted.length > 0)
        out.push(
          `${s.name} has ${unquoted.length} passing scores with no quote: ${unquoted.map((x) => `${x.group} ${x.criterion}`).join(", ")}`,
        );
      if (!s.model) {
        out.push(`${s.name} names no scorer model`);
        continue;
      }
      if (ScorerChecks.graded(s.model, grades))
        out.push(`${s.name} was scored by ${s.model}, which also graded`);
      const key = ScorerChecks.modelKey(s.model);
      const other = scored.get(key);
      if (other) out.push(`${s.name} and ${other} were scored by one model`);
      else scored.set(key, s.name);
    }
    return out;
  }

  private static graded(model: string, grades: GradeRecord[]): boolean {
    const key = ScorerChecks.modelKey(model);
    return grades.some((g) => ScorerChecks.modelKey(g.model) === key);
  }
}
