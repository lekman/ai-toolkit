import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Diagnostic {
  category?: string;
  location?: { path?: string; start?: { line?: number } };
  message?: string;
}

const packageDir = join(import.meta.dir, "..");
const fixtures = join(import.meta.dir, "fixtures");
const biome = join(packageDir, "node_modules", ".bin", "biome");

/**
 * A consumer project in a temporary folder: the package's published files in
 * node_modules, a biome.json that extends the config, and the fixtures. This
 * is the layout `npm install` gives a consumer.
 */
function consumerProject(): string {
  const root = mkdtempSync(join(tmpdir(), "biome-config-"));
  const installed = join(root, "node_modules", "@lekman", "biome-config");
  const manifest = JSON.parse(
    readFileSync(join(packageDir, "package.json"), "utf8"),
  ) as { files: string[] };
  for (const entry of [...manifest.files, "package.json"]) {
    cpSync(join(packageDir, entry), join(installed, entry), {
      recursive: true,
    });
  }
  writeFileSync(
    join(root, "biome.json"),
    JSON.stringify({
      assist: { enabled: false },
      extends: ["@lekman/biome-config/configs/silent-failures"],
      formatter: { enabled: false },
      linter: { enabled: true, rules: { preset: "none" } },
      root: true,
    }),
  );
  for (const file of ["fails.ts", "passes.ts"]) {
    cpSync(join(fixtures, file), join(root, file));
  }
  return root;
}

/** Runs Biome in the project and returns its diagnostics for one file. */
function lint(root: string, file: string): Diagnostic[] {
  const run = Bun.spawnSync(
    [biome, "lint", "--reporter=json", "--max-diagnostics=none", file],
    { cwd: root },
  );
  const report = run.stdout.toString();
  const start = report.indexOf("{");
  if (start < 0) {
    throw new Error(`Biome printed no report: ${run.stderr.toString()}`);
  }
  const parsed = JSON.parse(report.slice(start)) as {
    diagnostics?: Diagnostic[];
  };
  return parsed.diagnostics ?? [];
}

/** The rule each diagnostic reports, as `line rule`, sorted. */
function found(diagnostics: Diagnostic[]): string[] {
  return diagnostics
    .map((d) => {
      const rule =
        d.category === "plugin"
          ? `plugin/${/silent-failures\/([a-z-]+)/.exec(d.message ?? "")?.[1]}`
          : d.category;
      return `${d.location?.start?.line} ${rule}`;
    })
    .sort();
}

/**
 * The rule each `expect:` comment in a fixture names, as `line rule`, sorted.
 * `expect-next-line:` names the rule for the line below the comment.
 */
function expected(file: string): string[] {
  return readFileSync(join(fixtures, file), "utf8")
    .split("\n")
    .flatMap((line, index) => {
      const marker = /\/\/ expect(-next-line)?: (\S+)/.exec(line);
      if (!marker) return [];
      const at = marker[1] ? index + 2 : index + 1;
      return [`${at} ${marker[2]}`];
    })
    .sort();
}

describe("silent-failures config", () => {
  const root = consumerProject();

  test("reports every marked line in fails.ts, and nothing else", () => {
    expect(found(lint(root, "fails.ts"))).toEqual(expected("fails.ts"));
  });

  test("reports nothing in passes.ts", () => {
    expect(found(lint(root, "passes.ts"))).toEqual([]);
  });

  test("each plugin message names its rule and links to its section", () => {
    const messages = lint(root, "fails.ts")
      .filter((d) => d.category === "plugin")
      .map((d) => d.message ?? "");
    const readme = readFileSync(join(packageDir, "README.md"), "utf8");
    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) {
      const rule = /silent-failures\/([a-z-]+): https:\/\/\S+#([a-z-]+)/.exec(
        message,
      );
      expect(rule?.[1]).toBe(rule?.[2]);
      expect(readme).toContain(`### \`${rule?.[1]}\``);
    }
  });
});
