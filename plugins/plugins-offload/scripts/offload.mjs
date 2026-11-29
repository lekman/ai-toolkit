#!/usr/bin/env node

// src/offload.ts
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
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
  if (!existsSync(installedPath))
    return null;
  const installed = readJson(installedPath);
  const plugins = isObject(installed) ? installed.plugins : undefined;
  const entries = isObject(plugins) ? plugins[pluginId] : undefined;
  if (!Array.isArray(entries))
    return null;
  const installs = entries.filter(isObject);
  const pick = installs.find((e) => e.scope === "user") ?? installs[0];
  const folder = pick?.installPath;
  return typeof folder === "string" && existsSync(folder) ? folder : null;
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
function folders(dir) {
  if (!existsSync(dir))
    return [];
  return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}
function markdownFiles(dir) {
  if (!existsSync(dir))
    return [];
  return readdirSync(dir).filter((name) => name.endsWith(".md")).sort();
}
function skillsIn(dir) {
  return folders(dir).map((folder) => join(dir, folder, "SKILL.md")).filter((file) => existsSync(file)).map((file) => describe(file, basename(dirname(file))));
}
function row(id, found, usage, otherId, now, days) {
  const entry = usage[id] ?? usage[otherId];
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
function pluginRow(id, folder, usage, now, days) {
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
      unused: false
    };
  }
  const found = [
    ...skillsIn(join(folder, "skills")),
    ...markdownFiles(join(folder, "commands")).map((file) => describe(join(folder, "commands", file), file.replace(/\.md$/, "")))
  ];
  const rootSkill = join(folder, "SKILL.md");
  if (existsSync(rootSkill))
    found.push(describe(rootSkill, name));
  const skills = found.map((skill) => row(`${name}:${skill.name}`, skill, usage, `${name}:${skill.folder}`, now, days)).sort((a, b) => a.id.localeCompare(b.id));
  const manifestPath = join(folder, ".claude-plugin", "plugin.json");
  const manifest = existsSync(manifestPath) ? readJson(manifestPath) : {};
  const declares = (key) => isObject(manifest) && (key in manifest);
  const idle = skills.map((skill) => skill.idleDays).filter((value) => value !== null);
  return {
    id,
    found: true,
    skills,
    agents: markdownFiles(join(folder, "agents")).length,
    hooks: existsSync(join(folder, "hooks", "hooks.json")) || declares("hooks"),
    mcp: existsSync(join(folder, ".mcp.json")) || declares("mcpServers"),
    idleDays: idle.length > 0 ? Math.min(...idle) : null,
    unused: skills.length > 0 && skills.every((skill) => skill.unused)
  };
}
function buildReport(paths, now, days) {
  const usage = readUsage(paths.state);
  const plugins = enabledPlugins(paths.settings).map((id) => pluginRow(id, installFolder(paths.installed, id), usage, now, days));
  const own = skillsIn(paths.skillsDir).map((skill) => row(skill.name, skill, usage, skill.folder, now, days)).sort((a, b) => a.id.localeCompare(b.id));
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
  const partial = found.filter((plugin) => !plugin.unused).map((plugin) => ({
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
  render,
  readUsage,
  main,
  installFolder,
  frontMatter,
  enabledPlugins,
  defaultPaths,
  buildReport
};
