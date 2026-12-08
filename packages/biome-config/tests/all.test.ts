import { describe, expect, test } from "bun:test";

import { consumerProject, expected, found, lint } from "./consumer";

// The combined config reports what each config reports on its own, and
// nothing more.
describe("all config", () => {
  const root = consumerProject("all", ["silent-failures", "architecture"]);

  test("reports the marked lines of both configs' failing fixtures", () => {
    const reported = [
      ...found(lint(root, "silent-failures/fails.ts")),
      ...found(lint(root, "architecture/fails")),
    ].sort();
    const marked = [
      ...expected("silent-failures/fails.ts"),
      ...expected("architecture/fails"),
    ].sort();
    expect(reported).toEqual(marked);
  });

  test("reports nothing in either config's passing fixtures", () => {
    expect(found(lint(root, "silent-failures/passes.ts"))).toEqual([]);
    expect(found(lint(root, "architecture/passes"))).toEqual([]);
  });
});
