#!/usr/bin/env node

// src/offload.ts
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
var DAY = 86400000;
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read ${path} as JSON (${error.message})`, { cause: error });
  }
}
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readUsage(statePath) {
  if (!existsSync(statePath)) {
    throw new Error(`No Claude Code state file at ${statePath}`);
  }
  const state = readJson(statePath);
  const record = isObject(state) ? state.skillUsage : undefined;
  if (!isObject(record)) {
    throw new Error(`${statePath} holds no skillUsage record, so use cannot be reported`);
  }
  const usage = {};
  for (const [id, entry] of Object.entries(record)) {
    if (!isObject(entry) || typeof entry.lastUsedAt !== "number")
      continue;
    usage[id] = {
      usageCount: typeof entry.usageCount === "number" ? entry.usageCount : 0,
      lastUsedAt: entry.lastUsedAt
    };
  }
  return usage;
}
function enabledPlugins(settingsPath) {
  if (!existsSync(settingsPath))
    return [];
  const settings = readJson(settingsPath);
  const enabled = isObject(settings) ? settings.enabledPlugins : undefined;
  if (!isObject(enabled))
    return [];
  return Object.entries(enabled).filter(([, on]) => on === true).map(([id]) => id).sort();
}
function installFolder(installedPath, pluginId) {
  const folder = installEntry(installedPath, pluginId)?.installPath;
  return typeof folder === "string" && existsSync(folder) ? folder : null;
}
function installedAt(installedPath, pluginId) {
  const value = installEntry(installedPath, pluginId)?.installedAt;
  const time = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
}
function installEntry(installedPath, pluginId) {
  if (!existsSync(installedPath))
    return;
  const installed = readJson(installedPath);
  const plugins = isObject(installed) ? installed.plugins : undefined;
  const entries = isObject(plugins) ? plugins[pluginId] : undefined;
  if (!Array.isArray(entries))
    return;
  const installs = entries.filter(isObject);
  return installs.find((e) => e.scope === "user") ?? installs[0];
}
function frontMatter(text) {
  const fields = {};
  if (!text.startsWith("---"))
    return fields;
  const end = text.indexOf(`
---`, 3);
  if (end < 0)
    return fields;
  for (const line of text.slice(3, end).split(`
`)) {
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    const key = match?.[1];
    if (!key)
      continue;
    fields[key] = (match[2] ?? "").trim().replace(/^["']|["']$/g, "");
  }
  return fields;
}
function describe(file, fallback) {
  const fields = frontMatter(readFileSync(file, "utf8"));
  return {
    name: fields.name || fallback,
    folder: fallback,
    listed: fields["disable-model-invocation"] !== "true"
  };
}
function isFolder(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
function folders(dir) {
  if (!isFolder(dir))
    return [];
  return readdirSync(dir).filter((name) => isFolder(join(dir, name))).sort();
}
function markdownFiles(dir) {
  if (!isFolder(dir))
    return [];
  return readdirSync(dir).filter((name) => name.endsWith(".md") && isFile(join(dir, name))).sort();
}
function countMarkdown(dir, seen = new Set) {
  let real;
  try {
    real = realpathSync(dir);
  } catch {
    return 0;
  }
  if (seen.has(real))
    return 0;
  seen.add(real);
  return folders(dir).reduce((sum, name) => sum + countMarkdown(join(dir, name), seen), markdownFiles(dir).length);
}
function skillsIn(dir, ownName = basename(dir)) {
  const own = join(dir, "SKILL.md");
  if (isFile(own))
    return [describe(own, ownName)];
  return folders(dir).map((folder) => join(dir, folder, "SKILL.md")).filter(isFile).map((file) => describe(file, basename(dirname(file))));
}
function commandFiles(dir) {
  return markdownFiles(dir).map((file) => describe(join(dir, file), basename(file, ".md")));
}
function pathList(value) {
  if (typeof value === "string")
    return [value];
  if (!Array.isArray(value))
    return [];
  return value.filter((item) => typeof item === "string");
}
function within(root, path) {
  const full = resolve(root, path);
  return full === root || full.startsWith(root + sep) ? full : null;
}
function commandsOf(root, manifest) {
  const declared = manifest.commands;
  if (declared === undefined)
    return commandFiles(join(root, "commands"));
  if (isObject(declared)) {
    return Object.entries(declared).map(([name, entry]) => {
      const source = isObject(entry) && typeof entry.source === "string" ? within(root, entry.source) : null;
      const listed = source && isFile(source) ? describe(source, name).listed : true;
      return { name, folder: name, listed };
    });
  }
  return pathList(declared).flatMap((path) => {
    const full = within(root, path);
    if (!full)
      return [];
    return isFile(full) && full.endsWith(".md") ? [describe(full, basename(full, ".md"))] : commandFiles(full);
  });
}
function agentCount(root, manifest) {
  if (manifest.agents === undefined)
    return countMarkdown(join(root, "agents"));
  return pathList(manifest.agents).map((path) => within(root, path)).filter((full) => full !== null && full.endsWith(".md") && isFile(full)).length;
}
function row(id, found, usage, names, now, days) {
  const entry = names.map((name) => usage[name]).filter((item) => item !== undefined).sort((a, b) => b.lastUsedAt - a.lastUsedAt)[0];
  const idleDays = entry ? Math.max(0, Math.floor((now - entry.lastUsedAt) / DAY)) : null;
  return {
    id,
    name: found.name,
    listed: found.listed,
    uses: entry?.usageCount ?? 0,
    lastUsedAt: entry?.lastUsedAt ?? null,
    idleDays,
    unused: idleDays === null || idleDays >= days
  };
}
function pluginRow(id, folder, installed, usage, now, days) {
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
      unused: false
    };
  }
  const root = resolve(folder);
  const manifestPath = join(root, ".claude-plugin", "plugin.json");
  const loaded = isFile(manifestPath) ? readJson(manifestPath) : {};
  const manifest = isObject(loaded) ? loaded : {};
  const settingsName = id.split("@")[0] ?? id;
  const namespace = typeof manifest.name === "string" && manifest.name ? manifest.name : settingsName;
  const prefixes = [...new Set([namespace, settingsName])];
  const found = [
    ...skillsIn(join(root, "skills")),
    ...pathList(manifest.skills).flatMap((path) => {
      const full = within(root, path);
      if (!full)
        return [];
      return skillsIn(full, full === root ? namespace : basename(full));
    }),
    ...commandsOf(root, manifest)
  ];
  const rootSkill = join(root, "SKILL.md");
  if (isFile(rootSkill))
    found.push(describe(rootSkill, namespace));
  const skills = [
    ...new Map(found.map((skill) => [skill.name, skill])).values()
  ].map((skill) => row(`${namespace}:${skill.name}`, skill, usage, prefixes.flatMap((prefix) => [
    `${prefix}:${skill.name}`,
    `${prefix}:${skill.folder}`
  ]), now, days)).sort((a, b) => a.id.localeCompare(b.id));
  const idle = skills.map((skill) => skill.idleDays).filter((value) => value !== null);
  return {
    id,
    found: true,
    skills,
    agents: agentCount(root, manifest),
    hooks: isFile(join(root, "hooks", "hooks.json")) || "hooks" in manifest,
    mcp: isFile(join(root, ".mcp.json")) || "mcpServers" in manifest,
    idleDays: idle.length > 0 ? Math.min(...idle) : null,
    recent,
    unused: !recent && skills.some((skill) => skill.listed) && skills.every((skill) => skill.unused)
  };
}
function hiddenBySettings(settingsPath) {
  if (!existsSync(settingsPath))
    return new Set;
  const settings = readJson(settingsPath);
  const overrides = isObject(settings) ? settings.skillOverrides : undefined;
  if (!isObject(overrides))
    return new Set;
  return new Set(Object.entries(overrides).filter(([, state]) => state === "off" || state === "user-invocable-only").map(([name]) => name));
}
function buildReport(paths, now, days) {
  const usage = readUsage(paths.state);
  const plugins = enabledPlugins(paths.settings).map((id) => pluginRow(id, installFolder(paths.installed, id), installedAt(paths.installed, id), usage, now, days));
  const hidden = hiddenBySettings(paths.settings);
  const own = skillsIn(paths.skillsDir).map((skill) => ({
    ...skill,
    listed: skill.listed && !hidden.has(skill.name) && !hidden.has(skill.folder)
  })).map((skill) => row(skill.name, skill, usage, [skill.name, skill.folder], now, days)).sort((a, b) => a.id.localeCompare(b.id));
  return { days, now, statePath: paths.state, plugins, own };
}
function idleText(idleDays) {
  if (idleDays === null)
    return "never";
  return idleDays === 1 ? "1 day" : `${idleDays} days`;
}
function stillRuns(plugin) {
  const parts = [];
  if (plugin.hooks)
    parts.push("hooks");
  if (plugin.agents > 0)
    parts.push(`agents (${plugin.agents})`);
  if (plugin.mcp)
    parts.push("MCP server");
  return parts.length > 0 ? `   also has: ${parts.join(", ")}` : "";
}
function render(report) {
  const lines = [
    `Skill use on this machine, from ${report.statePath}`,
    `Unused means no use in the last ${report.days} days.`,
    ""
  ];
  const found = report.plugins.filter((plugin) => plugin.found);
  const whole = found.filter((plugin) => plugin.unused);
  const width = Math.max(0, ...whole.map((plugin) => plugin.id.length));
  lines.push(`Plugins where no skill was used (${whole.length})`);
  for (const plugin of whole) {
    const count = `${plugin.skills.length} skill${plugin.skills.length === 1 ? "" : "s"}`;
    const last = plugin.idleDays === null ? "never used" : `last use ${idleText(plugin.idleDays)} ago`;
    lines.push(`  ${plugin.id.padEnd(width)}   ${count.padEnd(9)}   ${last}${stillRuns(plugin)}`);
  }
  const partial = found.filter((plugin) => !plugin.unused && !plugin.recent).map((plugin) => ({
    plugin,
    stale: plugin.skills.filter((skill) => skill.unused && skill.listed)
  })).filter(({ stale }) => stale.length > 0);
  lines.push("", `Plugins in use, with unused skills (${partial.length})`);
  for (const { plugin, stale } of partial) {
    const names = stale.map((skill) => `${skill.name} (${idleText(skill.idleDays)})`).join(", ");
    lines.push(`  ${plugin.id}   ${stale.length} of ${plugin.skills.length}: ${names}`);
  }
  const own = report.own.filter((skill) => skill.unused && skill.listed);
  lines.push("", `Your own skills, unused (${own.length})`);
  for (const skill of own) {
    lines.push(`  ${skill.name} (${idleText(skill.idleDays)})`);
  }
  const missing = report.plugins.filter((plugin) => !plugin.found);
  if (missing.length > 0) {
    lines.push("", `Enabled, with no install folder found (${missing.length})`, `  ${missing.map((plugin) => plugin.id).join(", ")}`);
  }
  lines.push("", "Turn a plugin off:   claude plugin disable <plugin>", "Turn it on again:    claude plugin enable <plugin>");
  return lines.join(`
`);
}
function defaultPaths(env = process.env, home = homedir()) {
  const configDir = env.CLAUDE_CONFIG_DIR ?? join(home, ".claude");
  const inConfigDir = join(configDir, ".claude.json");
  return {
    state: env.CLAUDE_CONFIG_DIR && existsSync(inConfigDir) ? inConfigDir : join(home, ".claude.json"),
    settings: join(configDir, "settings.json"),
    installed: join(configDir, "plugins", "installed_plugins.json"),
    skillsDir: join(configDir, "skills")
  };
}
var HELP = `Usage: offload [--days <n>] [--json]
               [--state <file>] [--settings <file>]
               [--installed <file>] [--skills-dir <dir>]

Lists the skills of enabled plugins, and your own skills, that have not been
used for <n> days (default 30). Reads files and changes nothing.`;
function main(argv, now = Date.now()) {
  const flags = {};
  for (let i = 0;i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--help" || arg === "-h") {
      console.log(HELP);
      return 0;
    }
    if (arg === "--json")
      flags.json = "1";
    else if (!arg.startsWith("--") || argv[i + 1] === undefined) {
      console.error(`Unexpected argument: ${arg}

${HELP}`);
      return 1;
    } else
      flags[arg.slice(2)] = argv[++i] ?? "";
  }
  const days = Number(flags.days ?? "30");
  if (!Number.isInteger(days) || days < 1) {
    console.error("--days needs a whole number of 1 or more");
    return 1;
  }
  const defaults = defaultPaths();
  const paths = {
    state: flags.state ?? defaults.state,
    settings: flags.settings ?? defaults.settings,
    installed: flags.installed ?? defaults.installed,
    skillsDir: flags["skills-dir"] ?? defaults.skillsDir
  };
  try {
    const report = buildReport(paths, now, days);
    console.log(flags.json ? JSON.stringify(report, null, 2) : render(report));
    return 0;
  } catch (error) {
    console.error(error.message);
    return 1;
  }
}
function startedDirectly() {
  const entry = process.argv[1];
  if (!entry)
    return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (startedDirectly())
  process.exit(main(process.argv.slice(2)));
export {
  buildReport,
  defaultPaths,
  enabledPlugins,
  frontMatter,
  hiddenBySettings,
  installFolder,
  installedAt,
  main,
  readUsage,
  render
};
