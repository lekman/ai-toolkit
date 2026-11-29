import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  buildReport,
  defaultPaths,
  enabledPlugins,
  frontMatter,
  installFolder,
  main,
  type Paths,
  readUsage,
  render,
} from "../src/offload.ts";

const DAY = 86_400_000;
const pluginRoot = join(import.meta.dir, "..");

let dir: string;
let paths: Paths;

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function skill(folder: string, name: string, extra = ""): void {
  write(
    join(folder, "SKILL.md"),
    `---\nname: ${name}\ndescription: A test skill\n${extra}---\n\n# ${name}\n`,
  );
}

/** A config folder with three enabled plugins, one disabled, and one own skill. */
function fixture(now: number): void {
  const cache = join(dir, "cache");
  const alpha = join(cache, "alpha", "2.0.0");
  const alphaOld = join(cache, "alpha", "1.0.0");
  const beta = join(cache, "beta", "1.0.0");

  skill(join(alpha, "skills", "build"), "build");
  skill(join(alpha, "skills", "old-folder"), "renamed");
  skill(
    join(alpha, "skills", "hidden"),
    "hidden",
    "disable-model-invocation: true\n",
  );
  write(join(alpha, "commands", "legacy.md"), "# Legacy\n");
  write(join(alpha, "hooks", "hooks.json"), "{}");
  write(join(alpha, "agents", "helper.md"), "# Helper\n");
  skill(join(alphaOld, "skills", "gone"), "gone");

  skill(join(beta, "skills", "one"), "one");
  skill(join(beta, "skills", "two"), "two");
  write(join(beta, ".mcp.json"), "{}");

  skill(join(dir, "skills", "mine"), "mine");
  skill(join(dir, "skills", "fresh"), "fresh");

  write(
    paths.settings,
    JSON.stringify({
      enabledPlugins: {
        "alpha@market": true,
        "beta@market": true,
        "gamma@market": false,
        "ghost@market": true,
      },
    }),
  );
  write(
    paths.installed,
    JSON.stringify({
      plugins: {
        "alpha@market": [
          { scope: "project", installPath: alphaOld },
          { scope: "user", installPath: alpha },
        ],
        "beta@market": [{ scope: "user", installPath: beta }],
        "ghost@market": [{ scope: "user", installPath: join(cache, "ghost") }],
      },
    }),
  );
  write(
    paths.state,
    JSON.stringify({
      skillUsage: {
        "alpha:build": { usageCount: 9, lastUsedAt: now - 2 * DAY },
        "alpha:old-folder": { usageCount: 1, lastUsedAt: now - 40 * DAY },
        "beta:one": { usageCount: 3, lastUsedAt: now - 100 * DAY },
        mine: { usageCount: 1, lastUsedAt: now - 30 * DAY },
        fresh: { usageCount: 4, lastUsedAt: now - 29 * DAY },
        broken: "not an entry",
      },
    }),
  );
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "plugins-offload-"));
  paths = {
    state: join(dir, "state.json"),
    settings: join(dir, "settings.json"),
    installed: join(dir, "plugins", "installed_plugins.json"),
    skillsDir: join(dir, "skills"),
  };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("a skill is unused with no entry, or with a last use at the limit or older", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const report = buildReport(paths, now, 30);
  const own = Object.fromEntries(report.own.map((s) => [s.name, s]));

  expect(own.mine?.idleDays).toBe(30);
  expect(own.mine?.unused).toBe(true);
  expect(own.fresh?.idleDays).toBe(29);
  expect(own.fresh?.unused).toBe(false);

  const alpha = report.plugins.find((p) => p.id === "alpha@market");
  const legacy = alpha?.skills.find((s) => s.name === "legacy");
  expect(legacy?.idleDays).toBeNull();
  expect(legacy?.unused).toBe(true);
  expect(legacy?.uses).toBe(0);
});

test("an entry recorded under the skill's folder name is found", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const alpha = buildReport(paths, now, 30).plugins.find(
    (p) => p.id === "alpha@market",
  );
  const renamed = alpha?.skills.find((s) => s.name === "renamed");
  expect(renamed?.id).toBe("alpha:renamed");
  expect(renamed?.idleDays).toBe(40);
});

test("a plugin is unused only when every one of its skills is", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const report = buildReport(paths, now, 30);
  const alpha = report.plugins.find((p) => p.id === "alpha@market");
  const beta = report.plugins.find((p) => p.id === "beta@market");

  expect(alpha?.unused).toBe(false);
  expect(alpha?.idleDays).toBe(2);
  expect(alpha?.hooks).toBe(true);
  expect(alpha?.agents).toBe(1);

  expect(beta?.unused).toBe(true);
  expect(beta?.idleDays).toBe(100);
  expect(beta?.mcp).toBe(true);
  expect(beta?.hooks).toBe(false);
});

test("a plugin turned off in the settings is left out", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  expect(enabledPlugins(paths.settings)).toEqual([
    "alpha@market",
    "beta@market",
    "ghost@market",
  ]);
});

test("a plugin with no install folder is reported as not found, not as unused", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const report = buildReport(paths, now, 30);
  const ghost = report.plugins.find((p) => p.id === "ghost@market");
  expect(ghost?.found).toBe(false);
  expect(ghost?.unused).toBe(false);
  expect(render(report)).toContain(
    "Enabled, with no install folder found (1)\n  ghost@market",
  );
});

test("the user-scope install is the one that is read", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  expect(installFolder(paths.installed, "alpha@market")).toBe(
    join(dir, "cache", "alpha", "2.0.0"),
  );
  expect(installFolder(paths.installed, "unknown@market")).toBeNull();
});

test("the text names whole plugins, stale skills and own skills", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const text = render(buildReport(paths, now, 30));

  expect(text).toContain("Plugins where no skill was used (1)");
  expect(text).toContain(
    "beta@market   2 skills    last use 100 days ago   also has: MCP server",
  );
  expect(text).toContain("Plugins in use, with unused skills (1)");
  expect(text).toContain(
    "alpha@market   2 of 4: legacy (never), renamed (40 days)",
  );
  expect(text).toContain("Your own skills, unused (1)\n  mine (30 days)");
});

test("a skill kept out of the model's list is not offered for offloading", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const report = buildReport(paths, now, 30);
  const hidden = report.plugins
    .find((p) => p.id === "alpha@market")
    ?.skills.find((s) => s.name === "hidden");
  expect(hidden?.listed).toBe(false);
  expect(hidden?.unused).toBe(true);
  expect(render(report)).not.toContain("hidden");
});

test("a missing usage record is an error, not a list of never-used skills", () => {
  expect(() => readUsage(paths.state)).toThrow("No Claude Code state file");
  write(paths.state, JSON.stringify({ other: 1 }));
  expect(() => readUsage(paths.state)).toThrow("holds no skillUsage record");
});

test("an entry that is not a usage object is skipped", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  expect(Object.keys(readUsage(paths.state))).not.toContain("broken");
});

test("front matter is read up to its closing line", () => {
  expect(
    frontMatter(
      '---\nname: "quoted"\ndisable-model-invocation: true\n---\nname: body\n',
    ),
  ).toEqual({ name: "quoted", "disable-model-invocation": "true" });
  expect(frontMatter("# No front matter\n")).toEqual({});
});

test("the state file in CLAUDE_CONFIG_DIR is used only when it exists", () => {
  const home = join(dir, "home");
  const config = join(dir, "config");
  expect(defaultPaths({ CLAUDE_CONFIG_DIR: config }, home).state).toBe(
    join(home, ".claude.json"),
  );
  write(join(config, ".claude.json"), "{}");
  const found = defaultPaths({ CLAUDE_CONFIG_DIR: config }, home);
  expect(found.state).toBe(join(config, ".claude.json"));
  expect(found.settings).toBe(join(config, "settings.json"));
  expect(defaultPaths({}, home).skillsDir).toBe(
    join(home, ".claude", "skills"),
  );
});

test("main refuses a bad --days and a stray argument", () => {
  const error = console.error;
  console.error = () => {};
  try {
    expect(main(["--days", "0"])).toBe(1);
    expect(main(["--days", "soon"])).toBe(1);
    expect(main(["stray"])).toBe(1);
    expect(main(["--state", join(dir, "absent.json")])).toBe(1);
  } finally {
    console.error = error;
  }
});

test("the committed bundle matches the source", () => {
  const check = Bun.spawnSync(["bun", "build.ts", "--check"], {
    cwd: pluginRoot,
  });
  expect(check.stderr.toString()).toBe("");
  expect(check.exitCode).toBe(0);
});

test("the bundle runs under Node and prints the same report", () => {
  const now = Date.now();
  fixture(now);
  const run = Bun.spawnSync(
    [
      "node",
      join(pluginRoot, "scripts", "offload.mjs"),
      "--days",
      "30",
      "--state",
      paths.state,
      "--settings",
      paths.settings,
      "--installed",
      paths.installed,
      "--skills-dir",
      paths.skillsDir,
    ],
    { cwd: dir },
  );
  expect(run.stderr.toString()).toBe("");
  expect(run.exitCode).toBe(0);
  expect(run.stdout.toString().trimEnd()).toBe(
    render(buildReport(paths, now, 30)),
  );
});
