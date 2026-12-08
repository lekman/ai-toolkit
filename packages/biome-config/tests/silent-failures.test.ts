import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  consumerProject,
  expected,
  found,
  lint,
  packageDir,
  pluginMarker,
} from "./consumer";

const fails = "silent-failures/fails.ts";
const passes = "silent-failures/passes.ts";

describe("silent-failures config", () => {
  const root = consumerProject("silent-failures", ["silent-failures"]);

  test("reports every marked line in fails.ts, and nothing else", () => {
    expect(found(lint(root, fails))).toEqual(expected(fails));
  });

  test("reports nothing in passes.ts", () => {
    expect(found(lint(root, passes))).toEqual([]);
  });

  test("each plugin message names its rule and links to its section", () => {
    const messages = lint(root, fails)
      .filter((d) => d.category === "plugin")
      .map((d) => d.message ?? "");
    const readme = readFileSync(join(packageDir, "README.md"), "utf8");
    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) {
      const marker = pluginMarker.exec(message);
      expect(marker?.[1]).toBe("silent-failures");
      expect(marker?.[2]).toBe(marker?.[3]);
      expect(readme).toContain(`### \`${marker?.[2]}\``);
    }
  });
});
