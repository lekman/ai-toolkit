import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The shape rubric's text, so tests can check the sheet words its questions the same way. */
export const rubricText = (): string =>
  readFileSync(
    join(import.meta.dir, "../../../practices/factory/wbs/shape-rubric.md"),
    "utf8",
  );

/** The grader prompt's text, for the same check on the scoring rules. */
export const graderPromptText = (): string =>
  readFileSync(
    join(import.meta.dir, "../../../practices/factory/wbs/prompts/grader.md"),
    "utf8",
  );
