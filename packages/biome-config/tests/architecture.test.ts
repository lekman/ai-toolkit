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

// The fixtures are two consumer repositories, one whose files break the
// rules and one whose files keep them. The paths matter, because the config
// scopes each rule to the files it names.
const fails = "architecture/fails";
const passes = "architecture/passes";

describe("architecture config", () => {
  const root = consumerProject("architecture", [fails, passes]);

  test("reports every marked line below fails/, and nothing else", () => {
    expect(found(lint(root, fails))).toEqual(expected(fails));
  });

  test("reports nothing below passes/", () => {
    expect(found(lint(root, passes))).toEqual([]);
  });

  test("the fixtures break every rule in the config", () => {
    const config = readFileSync(
      join(packageDir, "configs", "architecture.json"),
      "utf8",
    );
    const rules = [...config.matchAll(/@lekman\/biome-config\/([a-z-]+)/g)]
      .map((m) => `plugin/${m[1]}`)
      .sort();
    const broken = new Set(expected(fails).map((line) => line.split(" ")[2]));
    expect([...broken].sort()).toEqual(rules);
  });

  test("each plugin message names its rule and links to its section", () => {
    const messages = lint(root, fails)
      .filter((d) => d.category === "plugin")
      .map((d) => d.message ?? "");
    const readme = readFileSync(join(packageDir, "README.md"), "utf8");
    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) {
      const marker = pluginMarker.exec(message);
      expect(marker?.[1]).toBe("architecture");
      expect(marker?.[2]).toBe(marker?.[3]);
      expect(readme).toContain(`### \`${marker?.[2]}\``);
    }
  });
});
