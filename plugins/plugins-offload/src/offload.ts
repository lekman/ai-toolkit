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

import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const DAY = 86_400_000;

export type Usage = { usageCount: number; lastUsedAt: number };
export type UsageRecord = Record<string, Usage>;

export type SkillRow = {
  /** The name the usage record holds, such as `planner:goal`. */
  id: string;
  name: string;
  /**
   * False when the skill is kept out of the model's list, by its front matter
   * or, for one of the user's own skills, by `skillOverrides`.
   */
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
  /** True when it was installed inside the window, so it cannot be judged. */
  recent: boolean;
  /**
   * True when it is older than the window, has a skill in the model's list,
   * and none of its skills was used inside the window.
   */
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
  const folder = installEntry(installedPath, pluginId)?.installPath;
  return typeof folder === "string" && existsSync(folder) ? folder : null;
}

/**
 * When the plugin was first installed, in milliseconds, from the same entry
 * as its folder. Null when the record has no readable `installedAt`.
 */
export function installedAt(
  installedPath: string,
  pluginId: string,
): number | null {
  const value = installEntry(installedPath, pluginId)?.installedAt;
  const time = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
}

function installEntry(
  installedPath: string,
  pluginId: string,
): Record<string, unknown> | undefined {
  if (!existsSync(installedPath)) return undefined;
  const installed = readJson(installedPath);
  const plugins = isObject(installed) ? installed.plugins : undefined;
  const entries = isObject(plugins) ? plugins[pluginId] : undefined;
  if (!Array.isArray(entries)) return undefined;
  const installs = entries.filter(isObject);
  return installs.find((e) => e.scope === "user") ?? installs[0];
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

/** True for a folder and for a link to one. A broken link is not a folder. */
function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function folders(dir: string): string[] {
  if (!isFolder(dir)) return [];
  return readdirSync(dir)
    .filter((name) => isFolder(join(dir, name)))
    .sort();
}

function markdownFiles(dir: string): string[] {
  if (!isFolder(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md") && isFile(join(dir, name)))
    .sort();
}

/**
 * Markdown files in a folder and in every folder under it. A folder that a
 * link leads back to is counted once, so a loop of links ends.
 */
function countMarkdown(dir: string, seen: Set<string> = new Set()): number {
  let real: string;
  try {
    real = realpathSync(dir);
  } catch {
    return 0;
  }
  if (seen.has(real)) return 0;
  seen.add(real);
  return folders(dir).reduce(
    (sum, name) => sum + countMarkdown(join(dir, name), seen),
    markdownFiles(dir).length,
  );
}

/**
 * Skills in a folder. The folder holds one `SKILL.md` of its own, or one
 * folder for each skill.
 */
function skillsIn(dir: string, ownName: string = basename(dir)): Found[] {
  const own = join(dir, "SKILL.md");
  if (isFile(own)) return [describe(own, ownName)];
  return folders(dir)
    .map((folder) => join(dir, folder, "SKILL.md"))
    .filter(isFile)
    .map((file) => describe(file, basename(dirname(file))));
}

function commandFiles(dir: string): Found[] {
  return markdownFiles(dir).map((file) =>
    describe(join(dir, file), basename(file, ".md")),
  );
}

/** A manifest value that names paths: one string, or a list of strings. */
function pathList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

/** A manifest path made absolute. Null when it points outside the plugin. */
function within(root: string, path: string): string | null {
  const full = resolve(root, path);
  return full === root || full.startsWith(root + sep) ? full : null;
}

/**
 * The plugin's commands. A `commands` key in the manifest replaces the
 * `commands` folder. It holds paths, or a map from command name to an entry
 * that may name a source file.
 */
function commandsOf(root: string, manifest: Record<string, unknown>): Found[] {
  const declared = manifest.commands;
  if (declared === undefined) return commandFiles(join(root, "commands"));
  if (isObject(declared)) {
    return Object.entries(declared).map(([name, entry]) => {
      const source =
        isObject(entry) && typeof entry.source === "string"
          ? within(root, entry.source)
          : null;
      const listed =
        source && isFile(source) ? describe(source, name).listed : true;
      return { name, folder: name, listed };
    });
  }
  return pathList(declared).flatMap((path) => {
    const full = within(root, path);
    if (!full) return [];
    return isFile(full) && full.endsWith(".md")
      ? [describe(full, basename(full, ".md"))]
      : commandFiles(full);
  });
}

/**
 * How many agents the plugin has. An `agents` key in the manifest lists
 * agent files and replaces the `agents` folder.
 */
function agentCount(root: string, manifest: Record<string, unknown>): number {
  if (manifest.agents === undefined) return countMarkdown(join(root, "agents"));
  return pathList(manifest.agents)
    .map((path) => within(root, path))
    .filter((full) => full !== null && full.endsWith(".md") && isFile(full))
    .length;
}

/** One row. Of the names a skill may be recorded under, the latest use counts. */
function row(
  id: string,
  found: Found,
  usage: UsageRecord,
  names: string[],
  now: number,
  days: number,
): SkillRow {
  const entry = names
    .map((name) => usage[name])
    .filter((item): item is Usage => item !== undefined)
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt)[0];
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
  installed: number | null,
  usage: UsageRecord,
  now: number,
  days: number,
): PluginRow {
  const recent = installed !== null && now - installed < days * DAY;
  if (!folder) {
    return {
      id,
      found: false,
      skills: [],
      agents: 0,
      hooks: false,
      mcp: false,
      idleDays: null,
      recent,
      unused: false,
    };
  }
  const root = resolve(folder);
  const manifestPath = join(root, ".claude-plugin", "plugin.json");
  const loaded = isFile(manifestPath) ? readJson(manifestPath) : {};
  const manifest = isObject(loaded) ? loaded : {};

  // Claude Code names a plugin's skills after the manifest's `name`. The
  // settings key can differ from it, so a use is looked up under both.
  const settingsName = id.split("@")[0] ?? id;
  const namespace =
    typeof manifest.name === "string" && manifest.name
      ? manifest.name
      : settingsName;
  const prefixes = [...new Set([namespace, settingsName])];

  const found: Found[] = [
    ...skillsIn(join(root, "skills")),
    // A `skills` key in the manifest adds folders to the `skills` folder.
    ...pathList(manifest.skills).flatMap((path) => {
      const full = within(root, path);
      if (!full) return [];
      return skillsIn(full, full === root ? namespace : basename(full));
    }),
    ...commandsOf(root, manifest),
  ];
  const rootSkill = join(root, "SKILL.md");
  if (isFile(rootSkill)) found.push(describe(rootSkill, namespace));

  const skills = [
    ...new Map(found.map((skill) => [skill.name, skill])).values(),
  ]
    .map((skill) =>
      row(
        `${namespace}:${skill.name}`,
        skill,
        usage,
        prefixes.flatMap((prefix) => [
          `${prefix}:${skill.name}`,
          `${prefix}:${skill.folder}`,
        ]),
        now,
        days,
      ),
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  const idle = skills
    .map((skill) => skill.idleDays)
    .filter((value): value is number => value !== null);

  return {
    id,
    found: true,
    skills,
    agents: agentCount(root, manifest),
    hooks: isFile(join(root, "hooks", "hooks.json")) || "hooks" in manifest,
    mcp: isFile(join(root, ".mcp.json")) || "mcpServers" in manifest,
    idleDays: idle.length > 0 ? Math.min(...idle) : null,
    recent,
    unused:
      !recent &&
      skills.some((skill) => skill.listed) &&
      skills.every((skill) => skill.unused),
  };
}

/**
 * Names of the user's own skills that the settings keep out of the model's
 * list, through `skillOverrides`.
 */
export function hiddenBySettings(settingsPath: string): Set<string> {
  if (!existsSync(settingsPath)) return new Set();
  const settings = readJson(settingsPath);
  const overrides = isObject(settings) ? settings.skillOverrides : undefined;
  if (!isObject(overrides)) return new Set();
  return new Set(
    Object.entries(overrides)
      .filter(([, state]) => state === "off" || state === "user-invocable-only")
      .map(([name]) => name),
  );
}

/** Join the usage record with the enabled plugins and the user's own skills. */
export function buildReport(paths: Paths, now: number, days: number): Report {
  const usage = readUsage(paths.state);
  const plugins = enabledPlugins(paths.settings).map((id) =>
    pluginRow(
      id,
      installFolder(paths.installed, id),
      installedAt(paths.installed, id),
      usage,
      now,
      days,
    ),
  );
  const hidden = hiddenBySettings(paths.settings);
  const own = skillsIn(paths.skillsDir)
    .map((skill) => ({
      ...skill,
      listed:
        skill.listed && !hidden.has(skill.name) && !hidden.has(skill.folder),
    }))
    .map((skill) =>
      row(skill.name, skill, usage, [skill.name, skill.folder], now, days),
    )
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
    .filter((plugin) => !plugin.unused && !plugin.recent)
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
