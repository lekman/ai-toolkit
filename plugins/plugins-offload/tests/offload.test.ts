import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  buildReport,
  defaultPaths,
  enabledPlugins,
  frontMatter,
  hiddenBySettings,
  installedAt,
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

/** Turn on one more plugin in the fixture, installed at `folder`. */
function enable(id: string, folder: string): void {
  const settings = JSON.parse(readFileSync(paths.settings, "utf8"));
  settings.enabledPlugins[id] = true;
  writeFileSync(paths.settings, JSON.stringify(settings));
  const installed = JSON.parse(readFileSync(paths.installed, "utf8"));
  installed.plugins[id] = [{ scope: "user", installPath: folder }];
  writeFileSync(paths.installed, JSON.stringify(installed));
}

function recordUse(id: string, lastUsedAt: number): void {
  const state = JSON.parse(readFileSync(paths.state, "utf8"));
  state.skillUsage[id] = { usageCount: 1, lastUsedAt };
  writeFileSync(paths.state, JSON.stringify(state));
}

function manifest(folder: string, value: Record<string, unknown>): void {
  write(join(folder, ".claude-plugin", "plugin.json"), JSON.stringify(value));
}

test("an own skill behind a folder link is found, and a broken link is skipped", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  skill(join(dir, "elsewhere", "linked"), "linked");
  symlinkSync(join(dir, "elsewhere", "linked"), join(dir, "skills", "linked"));
  symlinkSync(join(dir, "nowhere"), join(dir, "skills", "broken"));

  const names = buildReport(paths, now, 30).own.map((s) => s.name);
  expect(names).toEqual(["fresh", "linked", "mine"]);
});

test("a use recorded under the manifest's name counts for a plugin the settings name differently", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const folder = join(dir, "cache", "alias", "1.0.0");
  manifest(folder, { name: "canonical" });
  skill(join(folder, "skills", "build"), "build");
  enable("alias@market", folder);
  recordUse("canonical:build", now - DAY);

  const plugin = buildReport(paths, now, 30).plugins.find(
    (p) => p.id === "alias@market",
  );
  expect(plugin?.skills[0]?.id).toBe("canonical:build");
  expect(plugin?.skills[0]?.idleDays).toBe(1);
  expect(plugin?.unused).toBe(false);
});

test("skills in folders the manifest names count toward the plugin's use", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const folder = join(dir, "cache", "extra", "1.0.0");
  manifest(folder, { name: "extra", skills: ["./more", ".", "../outside"] });
  skill(join(folder, "skills", "old"), "old");
  skill(join(folder, "more", "new"), "new");
  skill(folder, "rooted");
  skill(join(dir, "cache", "extra", "outside", "escaped"), "escaped");
  enable("extra@market", folder);
  recordUse("extra:old", now - 90 * DAY);
  recordUse("extra:new", now - DAY);

  const plugin = buildReport(paths, now, 30).plugins.find(
    (p) => p.id === "extra@market",
  );
  expect(plugin?.skills.map((s) => s.id)).toEqual([
    "extra:new",
    "extra:old",
    "extra:rooted",
  ]);
  expect(plugin?.idleDays).toBe(1);
  expect(plugin?.unused).toBe(false);
});

test("a commands key in the manifest replaces the commands folder", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const mapped = join(dir, "cache", "mapped", "1.0.0");
  manifest(mapped, {
    name: "mapped",
    commands: {
      deploy: { source: "./custom/deploy.md" },
      inline: { content: "Do the thing" },
    },
  });
  write(join(mapped, "commands", "legacy.md"), "# Legacy\n");
  write(
    join(mapped, "custom", "deploy.md"),
    "---\ndisable-model-invocation: true\n---\n# Deploy\n",
  );
  enable("mapped@market", mapped);

  const listed = join(dir, "cache", "listed", "1.0.0");
  manifest(listed, { name: "listed", commands: ["./one.md", "./many"] });
  write(join(listed, "commands", "legacy.md"), "# Legacy\n");
  write(join(listed, "one.md"), "# One\n");
  write(join(listed, "many", "two.md"), "# Two\n");
  enable("listed@market", listed);

  const report = buildReport(paths, now, 30);
  const byId = (id: string) => report.plugins.find((p) => p.id === id);
  expect(byId("mapped@market")?.skills.map((s) => [s.name, s.listed])).toEqual([
    ["deploy", false],
    ["inline", true],
  ]);
  expect(byId("listed@market")?.skills.map((s) => s.name)).toEqual([
    "one",
    "two",
  ]);
});

test("agents are counted from the manifest's list, and from folders under agents", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const declared = join(dir, "cache", "declared", "1.0.0");
  manifest(declared, {
    name: "declared",
    agents: ["./custom-agents/helper.md", "./custom-agents/missing.md"],
  });
  write(join(declared, "custom-agents", "helper.md"), "# Helper\n");
  write(join(declared, "agents", "ignored.md"), "# Ignored\n");
  skill(join(declared, "skills", "one"), "one");
  enable("declared@market", declared);

  const nested = join(dir, "cache", "nested", "1.0.0");
  write(join(nested, "agents", "top.md"), "# Top\n");
  write(join(nested, "agents", "team", "member.md"), "# Member\n");
  write(join(nested, "agents", "a", "b", "c", "d", "deep.md"), "# Deep\n");
  symlinkSync(join(nested, "agents"), join(nested, "agents", "a", "loop"));
  skill(join(nested, "skills", "one"), "one");
  enable("nested@market", nested);

  const report = buildReport(paths, now, 30);
  expect(report.plugins.find((p) => p.id === "declared@market")?.agents).toBe(
    1,
  );
  expect(report.plugins.find((p) => p.id === "nested@market")?.agents).toBe(3);
  expect(render(report)).toContain("also has: agents (1)");
});

test("an own skill hidden through skillOverrides is not offered again", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const settings = JSON.parse(readFileSync(paths.settings, "utf8"));
  settings.skillOverrides = { mine: "off", fresh: "name-only" };
  writeFileSync(paths.settings, JSON.stringify(settings));

  expect([...hiddenBySettings(paths.settings)]).toEqual(["mine"]);
  const report = buildReport(paths, now, 30);
  expect(report.own.find((s) => s.name === "mine")?.listed).toBe(false);
  expect(report.own.find((s) => s.name === "fresh")?.listed).toBe(true);
  expect(render(report)).toContain("Your own skills, unused (0)");
});

/** Add an enabled plugin with the given install time to the fixture. */
function addPlugin(id: string, folder: string, installedAt: string): void {
  const settings = JSON.parse(readFileSync(paths.settings, "utf8"));
  settings.enabledPlugins[id] = true;
  write(paths.settings, JSON.stringify(settings));
  const installed = JSON.parse(readFileSync(paths.installed, "utf8"));
  installed.plugins[id] = [{ scope: "user", installPath: folder, installedAt }];
  write(paths.installed, JSON.stringify(installed));
}

test("a plugin installed inside the window is not judged", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const fresh = join(dir, "cache", "fresh", "1.0.0");
  skill(join(fresh, "skills", "new"), "new");
  addPlugin("fresh@market", fresh, new Date(now - 2 * DAY).toISOString());
  const old = join(dir, "cache", "old", "1.0.0");
  skill(join(old, "skills", "stale"), "stale");
  addPlugin("old@market", old, new Date(now - 30 * DAY).toISOString());

  const report = buildReport(paths, now, 30);
  const byId = (id: string) => report.plugins.find((p) => p.id === id);
  expect(byId("fresh@market")?.recent).toBe(true);
  expect(byId("fresh@market")?.unused).toBe(false);
  expect(byId("old@market")?.recent).toBe(false);
  expect(byId("old@market")?.unused).toBe(true);

  const text = render(report);
  expect(text).not.toContain("fresh@market");
  expect(text).toContain("old@market");
});

test("a plugin with no skill in the model's list is not offered", () => {
  const now = Date.UTC(2026, 0, 31);
  fixture(now);
  const quiet = join(dir, "cache", "quiet", "1.0.0");
  skill(
    join(quiet, "skills", "typed"),
    "typed",
    "disable-model-invocation: true\n",
  );
  addPlugin("quiet@market", quiet, new Date(now - 90 * DAY).toISOString());

  const report = buildReport(paths, now, 30);
  const quietRow = report.plugins.find((p) => p.id === "quiet@market");
  expect(quietRow?.skills.every((s) => s.unused)).toBe(true);
  expect(quietRow?.unused).toBe(false);
  expect(render(report)).not.toContain("quiet@market");
});

test("installedAt reads the time of the entry the folder comes from", () => {
  write(
    paths.installed,
    JSON.stringify({
      plugins: {
        "a@m": [
          { scope: "project", installedAt: "2026-01-01T00:00:00.000Z" },
          { scope: "user", installedAt: "2026-01-02T00:00:00.000Z" },
        ],
        "b@m": [{ scope: "user", installedAt: "not a date" }],
        "c@m": [{ scope: "user" }],
      },
    }),
  );
  expect(installedAt(paths.installed, "a@m")).toBe(Date.UTC(2026, 0, 2));
  expect(installedAt(paths.installed, "b@m")).toBeNull();
  expect(installedAt(paths.installed, "c@m")).toBeNull();
  expect(installedAt(paths.installed, "missing@m")).toBeNull();
});
