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

// Biome's recommended rule noStaticOnlyClass warns on a class with only static
// members, which is the shape logic-static-classes asks for. The architecture
// config turns it off for the files that rule covers.
describe("architecture config with Biome's recommended rules", () => {
  const invoices = `${passes}/packages/acme/src/invoices.ts`;
  const staticOnly = (root: string) =>
    found(lint(root, passes)).filter((line) =>
      line.endsWith(" lint/complexity/noStaticOnlyClass"),
    );

  test("Biome's recommended rules warn on the static class", () => {
    const root = consumerProject("silent-failures", [passes], "recommended");
    expect(staticOnly(root).some((line) => line.startsWith(invoices))).toBe(
      true,
    );
  });

  for (const config of ["architecture", "all"]) {
    test(`${config} lets the static class pass`, () => {
      const root = consumerProject(config, [passes], "recommended");
      expect(staticOnly(root)).toEqual([]);
    });
  }
});
