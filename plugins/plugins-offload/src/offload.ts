#!/usr/bin/env node
/**
 * offload — list the skills that have not been used for a number of days.
 *
 * Claude Code keeps a use count and the time of the last use for each skill,
 * under `skillUsage` in its state file. This script joins that record with
 * the plugins enabled in the user settings and with the skills in the user's
 * own skills folder. It reads files and prints a report. It changes nothing.
 *
 *   node offload.mjs [--days <n>] [--json]
 *                    [--state <file>] [--settings <file>]
 *                    [--installed <file>] [--skills-dir <dir>]
 *
 * `--days` defaults to 30. A skill counts as unused when the record has no
 * entry for it, or when its last use is that many days ago or more.
 *
 * This file is the source. `bun run build` in the plugin folder bundles it
 * to `scripts/offload.mjs`, which runs under Node with no dependencies.
 */

import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DAY = 86_400_000;

export type Usage = { usageCount: number; lastUsedAt: number };
export type UsageRecord = Record<string, Usage>;

export type SkillRow = {
  /** The name the usage record holds, such as `planner:goal`. */
  id: string;
  name: string;
  /** False when the skill's front matter keeps it out of the model's list. */
  listed: boolean;
  uses: number;
  lastUsedAt: number | null;
  /** Whole days since the last use. Null when the record has no entry. */
  idleDays: number | null;
  unused: boolean;
};

export type PluginRow = {
  /** `name@marketplace`, as the settings file writes it. */
  id: string;
  /** False when no install folder was found, so its skills are unknown. */
  found: boolean;
  skills: SkillRow[];
  agents: number;
  hooks: boolean;
  mcp: boolean;
  /** Days since the most recent use of any of its skills. */
  idleDays: number | null;
  /** True when it has skills and none was used inside the window. */
  unused: boolean;
};

export type Report = {
  days: number;
  now: number;
  statePath: string;
  plugins: PluginRow[];
  own: SkillRow[];
};

export type Paths = {
  state: string;
  settings: string;
  installed: string;
  skillsDir: string;
};

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(
      `Cannot read ${path} as JSON (${(error as Error).message})`,
      { cause: error },
    );
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The `skillUsage` record. A missing file or a missing record is an error,
 * because an empty record would report every skill as never used.
 */
export function readUsage(statePath: string): UsageRecord {
  if (!existsSync(statePath)) {
    throw new Error(`No Claude Code state file at ${statePath}`);
  }
  const state = readJson(statePath);
  const record = isObject(state) ? state.skillUsage : undefined;
  if (!isObject(record)) {
    throw new Error(
      `${statePath} holds no skillUsage record, so use cannot be reported`,
    );
  }
  const usage: UsageRecord = {};
  for (const [id, entry] of Object.entries(record)) {
    if (!isObject(entry) || typeof entry.lastUsedAt !== "number") continue;
    usage[id] = {
      usageCount: typeof entry.usageCount === "number" ? entry.usageCount : 0,
      lastUsedAt: entry.lastUsedAt,
    };
  }
  return usage;
}

/** Plugin ids that the user settings turn on. */
export function enabledPlugins(settingsPath: string): string[] {
  if (!existsSync(settingsPath)) return [];
  const settings = readJson(settingsPath);
  const enabled = isObject(settings) ? settings.enabledPlugins : undefined;
  if (!isObject(enabled)) return [];
  return Object.entries(enabled)
    .filter(([, on]) => on === true)
    .map(([id]) => id)
    .sort();
}

/** The install folder of a plugin, with the user-scope install first. */
export function installFolder(
  installedPath: string,
  pluginId: string,
): string | null {
  if (!existsSync(installedPath)) return null;
  const installed = readJson(installedPath);
  const plugins = isObject(installed) ? installed.plugins : undefined;
  const entries = isObject(plugins) ? plugins[pluginId] : undefined;
  if (!Array.isArray(entries)) return null;
  const installs = entries.filter(isObject);
  const pick = installs.find((e) => e.scope === "user") ?? installs[0];
  const folder = pick?.installPath;
  return typeof folder === "string" && existsSync(folder) ? folder : null;
}

/** The `key: value` lines of a file's front matter. */
export function frontMatter(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!text.startsWith("---")) return fields;
  const end = text.indexOf("\n---", 3);
  if (end < 0) return fields;
  for (const line of text.slice(3, end).split("\n")) {
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    const key = match?.[1];
    if (!key) continue;
    fields[key] = (match[2] ?? "").trim().replace(/^["']|["']$/g, "");
  }
  return fields;
}

type Found = { name: string; folder: string; listed: boolean };

function describe(file: string, fallback: string): Found {
  const fields = frontMatter(readFileSync(file, "utf8"));
  return {
    name: fields.name || fallback,
    folder: fallback,
    listed: fields["disable-model-invocation"] !== "true",
  };
}

function folders(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function markdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .sort();
}

/** Skills in a `skills` folder: one folder for each, with a `SKILL.md`. */
function skillsIn(dir: string): Found[] {
  return folders(dir)
    .map((folder) => join(dir, folder, "SKILL.md"))
    .filter((file) => existsSync(file))
    .map((file) => describe(file, basename(dirname(file))));
}

function row(
  id: string,
  found: Found,
  usage: UsageRecord,
  otherId: string,
  now: number,
  days: number,
): SkillRow {
  const entry = usage[id] ?? usage[otherId];
  const idleDays = entry
    ? Math.max(0, Math.floor((now - entry.lastUsedAt) / DAY))
    : null;
  return {
    id,
    name: found.name,
    listed: found.listed,
    uses: entry?.usageCount ?? 0,
    lastUsedAt: entry?.lastUsedAt ?? null,
    idleDays,
    unused: idleDays === null || idleDays >= days,
  };
}

function pluginRow(
  id: string,
  folder: string | null,
  usage: UsageRecord,
  now: number,
  days: number,
): PluginRow {
  const name = id.split("@")[0] ?? id;
  if (!folder) {
    return {
      id,
      found: false,
      skills: [],
      agents: 0,
      hooks: false,
      mcp: false,
      idleDays: null,
      unused: false,
    };
  }
  const found = [
    ...skillsIn(join(folder, "skills")),
    ...markdownFiles(join(folder, "commands")).map((file) =>
      describe(join(folder, "commands", file), file.replace(/\.md$/, "")),
    ),
  ];
  const rootSkill = join(folder, "SKILL.md");
  if (existsSync(rootSkill)) found.push(describe(rootSkill, name));

  const skills = found
    .map((skill) =>
      row(
        `${name}:${skill.name}`,
        skill,
        usage,
        `${name}:${skill.folder}`,
        now,
        days,
      ),
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  const manifestPath = join(folder, ".claude-plugin", "plugin.json");
  const manifest = existsSync(manifestPath) ? readJson(manifestPath) : {};
  const declares = (key: string) => isObject(manifest) && key in manifest;
  const idle = skills
    .map((skill) => skill.idleDays)
    .filter((value): value is number => value !== null);

  return {
    id,
    found: true,
    skills,
    agents: markdownFiles(join(folder, "agents")).length,
    hooks: existsSync(join(folder, "hooks", "hooks.json")) || declares("hooks"),
    mcp: existsSync(join(folder, ".mcp.json")) || declares("mcpServers"),
    idleDays: idle.length > 0 ? Math.min(...idle) : null,
    unused: skills.length > 0 && skills.every((skill) => skill.unused),
  };
}

/** Join the usage record with the enabled plugins and the user's own skills. */
export function buildReport(paths: Paths, now: number, days: number): Report {
  const usage = readUsage(paths.state);
  const plugins = enabledPlugins(paths.settings).map((id) =>
    pluginRow(id, installFolder(paths.installed, id), usage, now, days),
  );
  const own = skillsIn(paths.skillsDir)
    .map((skill) => row(skill.name, skill, usage, skill.folder, now, days))
    .sort((a, b) => a.id.localeCompare(b.id));
  return { days, now, statePath: paths.state, plugins, own };
}

function idleText(idleDays: number | null): string {
  if (idleDays === null) return "never";
  return idleDays === 1 ? "1 day" : `${idleDays} days`;
}

function stillRuns(plugin: PluginRow): string {
  const parts: string[] = [];
  if (plugin.hooks) parts.push("hooks");
  if (plugin.agents > 0) parts.push(`agents (${plugin.agents})`);
  if (plugin.mcp) parts.push("MCP server");
  return parts.length > 0 ? `   also has: ${parts.join(", ")}` : "";
}

/** The report as text, with only the rows that are worth acting on. */
export function render(report: Report): string {
  const lines: string[] = [
    `Skill use on this machine, from ${report.statePath}`,
    `Unused means no use in the last ${report.days} days.`,
    "",
  ];
  const found = report.plugins.filter((plugin) => plugin.found);
  const whole = found.filter((plugin) => plugin.unused);
  const width = Math.max(0, ...whole.map((plugin) => plugin.id.length));

  lines.push(`Plugins where no skill was used (${whole.length})`);
  for (const plugin of whole) {
    const count = `${plugin.skills.length} skill${plugin.skills.length === 1 ? "" : "s"}`;
    const last =
      plugin.idleDays === null
        ? "never used"
        : `last use ${idleText(plugin.idleDays)} ago`;
    lines.push(
      `  ${plugin.id.padEnd(width)}   ${count.padEnd(9)}   ${last}${stillRuns(plugin)}`,
    );
  }

  const partial = found
    .filter((plugin) => !plugin.unused)
    .map((plugin) => ({
      plugin,
      stale: plugin.skills.filter((skill) => skill.unused && skill.listed),
    }))
    .filter(({ stale }) => stale.length > 0);
  lines.push("", `Plugins in use, with unused skills (${partial.length})`);
  for (const { plugin, stale } of partial) {
    const names = stale
      .map((skill) => `${skill.name} (${idleText(skill.idleDays)})`)
      .join(", ");
    lines.push(
      `  ${plugin.id}   ${stale.length} of ${plugin.skills.length}: ${names}`,
    );
  }

  const own = report.own.filter((skill) => skill.unused && skill.listed);
  lines.push("", `Your own skills, unused (${own.length})`);
  for (const skill of own) {
    lines.push(`  ${skill.name} (${idleText(skill.idleDays)})`);
  }

  const missing = report.plugins.filter((plugin) => !plugin.found);
  if (missing.length > 0) {
    lines.push(
      "",
      `Enabled, with no install folder found (${missing.length})`,
      `  ${missing.map((plugin) => plugin.id).join(", ")}`,
    );
  }

  lines.push(
    "",
    "Turn a plugin off:   claude plugin disable <plugin>",
    "Turn it on again:    claude plugin enable <plugin>",
  );
  return lines.join("\n");
}

/** Where Claude Code keeps the files this script reads, for this user. */
export function defaultPaths(
  env: Record<string, string | undefined> = process.env,
  home: string = homedir(),
): Paths {
  const configDir = env.CLAUDE_CONFIG_DIR ?? join(home, ".claude");
  const inConfigDir = join(configDir, ".claude.json");
  return {
    state:
      env.CLAUDE_CONFIG_DIR && existsSync(inConfigDir)
        ? inConfigDir
        : join(home, ".claude.json"),
    settings: join(configDir, "settings.json"),
    installed: join(configDir, "plugins", "installed_plugins.json"),
    skillsDir: join(configDir, "skills"),
  };
}

const HELP = `Usage: offload [--days <n>] [--json]
               [--state <file>] [--settings <file>]
               [--installed <file>] [--skills-dir <dir>]

Lists the skills of enabled plugins, and your own skills, that have not been
used for <n> days (default 30). Reads files and changes nothing.`;

/** Parse the flags, print the report, and return the exit status. */
export function main(argv: string[], now: number = Date.now()): number {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--help" || arg === "-h") {
      console.log(HELP);
      return 0;
    }
    if (arg === "--json") flags.json = "1";
    else if (!arg.startsWith("--") || argv[i + 1] === undefined) {
      console.error(`Unexpected argument: ${arg}\n\n${HELP}`);
      return 1;
    } else flags[arg.slice(2)] = argv[++i] ?? "";
  }
  const days = Number(flags.days ?? "30");
  if (!Number.isInteger(days) || days < 1) {
    console.error("--days needs a whole number of 1 or more");
    return 1;
  }
  const defaults = defaultPaths();
  const paths: Paths = {
    state: flags.state ?? defaults.state,
    settings: flags.settings ?? defaults.settings,
    installed: flags.installed ?? defaults.installed,
    skillsDir: flags["skills-dir"] ?? defaults.skillsDir,
  };
  try {
    const report = buildReport(paths, now, days);
    console.log(flags.json ? JSON.stringify(report, null, 2) : render(report));
    return 0;
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
}

function startedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (startedDirectly()) process.exit(main(process.argv.slice(2)));
