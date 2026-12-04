/**
 * Everything /commander:brief and /commander:wrap read and write: the task
 * database through the `tasks` command, the calendars through planner's
 * ics-today.ts, the config, the capacity log, each day's JSON file, the
 * tailnet share and the browser on another machine.
 *
 * State lives in ~/.claude/commander (COMMANDER_HOME moves it, for tests):
 *   day.json            the config: time zone, hours and each client's rule
 *   capacity.jsonl      one row per day a wrap closed
 *   days/<date>.json    the brief, the wrap and the stand-up of one day
 *   days/<date>/        the rendered pages
 */
import { spawnSync } from "node:child_process";
import {
  accessSync,
  appendFileSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";

import type {
  CapacityRow,
  DayConfig,
  Item,
  Load,
  Meeting,
  Planned,
  Standup,
  Usual,
} from "./model.ts";
import type { PrData } from "./prs.ts";
import type { Ask, Cluster, Decided } from "./waiting.ts";
import type { Trip, TripWeather } from "./weather.ts";

export const home = () =>
  process.env.COMMANDER_HOME ?? join(homedir(), ".claude", "commander");

/** What the config file may hold besides the rules in DayConfig. */
export interface Config extends DayConfig {
  /** The name writes to the task database are made under. */
  by: string;
  /** Clients whose tasks the wrap and the brief leave alone, by id or name. */
  skipClients?: string[];
  /** The operator's name, as tasks that wait on them are marked. Without it the waiting list is off. */
  operator?: string;
  /** A client id for a repository ("owner/name") or an owner. An entry here wins over the gh-events config. */
  repoClients?: Record<string, string>;
  /** The client the operator's own work belongs to. */
  homeClientId?: string;
  /** The Herdr machine whose browser opens the page, for --open. */
  openOn?: string;
  /** Admin's finance pack for a day; "{date}" is replaced by the day. A .md note of the same name with a json block is read when the .json is missing. */
  adminPack?: string;
  /** The name in the page's header. */
  brand?: string;
  /** A PNG logo for the page's header, shown inverted on the dark band. */
  logo?: string;
  /** Trips, kept current by the skill from calendars and flight emails. */
  trips?: Trip[];
  /** The folder that keeps every page. Default: archive in the commander's folder. */
  archive?: string;
  /** The local port the archive's site listens on. */
  archivePort?: number;
  /** How long a dry run's shared page stays, such as "7d". */
  shareTtl?: string;
}

const DEFAULTS: Config = {
  timezone: "Europe/London",
  workdayHours: 8,
  clients: {},
  by: "Commander",
};

/** The config file over the defaults, or the defaults when there is none. */
export function readConfig(path = join(home(), "day.json")): Config {
  if (!existsSync(path)) return DEFAULTS;
  return { ...DEFAULTS, ...JSON.parse(readFileSync(path, "utf8")) };
}

/** A script of another ai-toolkit plugin: beside this one in the repo, or the newest in the plugin cache. */
export function pluginScript(plugin: string, relative: string): string | null {
  const inRepo = join(import.meta.dir, "..", "..", "..", plugin, relative);
  if (existsSync(inRepo)) return inRepo;
  // Installed: <cache>/<marketplace>/<plugin>/<version>/, and this file is three folders below its version.
  const marketplace = join(import.meta.dir, "..", "..", "..", "..");
  const versions = join(marketplace, plugin);
  if (!existsSync(versions)) return null;
  const found = readdirSync(versions)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((version) => join(versions, version, relative))
    .filter(existsSync);
  return found.at(-1) ?? null;
}

function run(
  command: string,
  args: string[],
  timeoutMs = 60_000,
): { ok: boolean; stdout: string; stderr: string } {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? "",
    stderr: (result.stderr ?? "") + (result.error ? String(result.error) : ""),
  };
}

/** The full path of a program on PATH, or null. No shell is asked. */
export function onPath(
  name: string,
  path = process.env.PATH ?? "",
): string | null {
  if (!/^[\w.-]+$/.test(name)) return null;
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

/** A program named by the environment: an absolute path to a file that can be run, with links resolved. */
export function checkedProgram(path: string): string {
  if (!isAbsolute(path))
    throw new Error(`TASKS_BIN must be an absolute path; got "${path}".`);
  const real = realpathSync(path);
  accessSync(real, constants.X_OK);
  if (!statSync(real).isFile())
    throw new Error(`TASKS_BIN is not a file: "${path}".`);
  return real;
}

/** The `tasks` command: TASKS_BIN, the one on PATH, or the tasks plugin's script. */
function tasksCommand(): [string, string[]] {
  if (process.env.TASKS_BIN) return [checkedProgram(process.env.TASKS_BIN), []];
  const installed = onPath("tasks");
  if (installed) return [installed, []];
  const script = pluginScript("tasks", join("scripts", "tasks"));
  const python = onPath("python3");
  if (!script || !python)
    throw new Error(
      "The tasks command was not found. Install the tasks plugin.",
    );
  return [python, [script]];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A day from the command line or a file, or an error when it is not YYYY-MM-DD. */
export function checkedDay(value: string): string {
  if (!DAY.test(value) || Number.isNaN(Date.parse(`${value}T12:00:00Z`)))
    throw new Error(`A day is written YYYY-MM-DD; got "${value}".`);
  return value;
}

/** Run `tasks --json …` and parse its answer. Throws with the command's own words when it fails. */
export function tasks<T>(args: string[]): T {
  const [command, prefix] = tasksCommand();
  const result = run(command, [...prefix, "--json", ...args]);
  if (!result.ok)
    throw new Error(
      `tasks ${args.join(" ")} failed: ${result.stderr.trim() || result.stdout.trim()}`,
    );
  return JSON.parse(result.stdout) as T;
}

/** The server gives at most this many items to one search. */
const SEARCH_LIMIT = 200;

/** Open items scheduled up to a day, over every client. */
export function openItems(until: string): { items: Item[]; cut: boolean } {
  const found = tasks<{ items: Item[]; count: number }>([
    "search",
    "--until",
    checkedDay(until),
    "--limit",
    String(SEARCH_LIMIT),
  ]);
  return { items: found.items, cut: found.count > found.items.length };
}

interface ReportTask {
  id: string;
  title: string;
  state: string;
  pullRequests?: string[];
  stateChanges: { on: string; from: string; to: string; by: string }[];
  log: { on: string; note: string; by: string }[];
}
export interface Report {
  clients: { id: string; name: string; tasks: ReportTask[] }[];
  /** Searches the server cut short. When it has entries, the report misses tasks. */
  incomplete?: unknown[];
}

/** Whether a report misses tasks because a search behind it was cut short. */
export const cutShort = (found: Report) => !!found.incomplete?.length;

/** The warnings planner prints with a day's calendar, such as a feed that failed. */
export const calendarWarnings = (text: string | null) =>
  (text ?? "")
    .split("\n")
    .filter((line) => line.trim().startsWith("⚠"))
    .map((line) => `Calendar: ${line.trim().replace(/^⚠\s*/, "")}`);

/**
 * The clients the commander leaves alone: `out_of_scope_clients` in the
 * roster and `skipClients` in the config, in lower case. An entry is a
 * client's id or its name.
 */
export function outOfScope(config: Config): Set<string> {
  const out = new Set((config.skipClients ?? []).map((c) => c.toLowerCase()));
  try {
    const roster = JSON.parse(
      readFileSync(
        process.env.COMMANDER_ROSTER ??
          join(homedir(), ".claude", "commander.json"),
        "utf8",
      ),
    ) as { out_of_scope_clients?: unknown };
    if (Array.isArray(roster.out_of_scope_clients))
      for (const c of roster.out_of_scope_clients)
        if (typeof c === "string") out.add(c.toLowerCase());
  } catch {
    // No roster: only the config's list applies.
  }
  return out;
}

export const report = (from: string, to = from) =>
  tasks<Report>([
    "report",
    "--from",
    checkedDay(from),
    "--to",
    checkedDay(to),
    "--format",
    "json",
  ]);

/** A task that the report shows was set to done on a day. */
export interface Done {
  id: string;
  title: string;
  clientId: string;
  clientName: string;
  on: string;
}

/** The tasks set to done on each day of a report. A task done twice counts on its last day. */
export function doneIn(found: Report): Done[] {
  const out: Done[] = [];
  for (const client of found.clients)
    for (const task of client.tasks) {
      const last = task.stateChanges.filter((c) => c.to === "done").at(-1);
      if (last && task.state === "done")
        out.push({
          id: task.id,
          title: task.title,
          clientId: client.id,
          clientName: client.name,
          on: last.on,
        });
    }
  return out;
}

/** One task in full, for the value and effort the report leaves out. */
export const show = (id: string) =>
  tasks<
    Pick<Item, "id" | "businessValue" | "effort"> & {
      due?: string | null;
      summary?: string | null;
      blockedOn?: { waitingFor?: string } | null;
    }
  >(["show", id]);

/** Move an open item to a day, under the commander's name. */
export function move(id: string, day: string, by: string): void {
  const [command, prefix] = tasksCommand();
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(id))
    throw new Error(`Not a task id: "${id}".`);
  const result = run(command, [
    ...prefix,
    "--by",
    by,
    "move",
    id,
    checkedDay(day),
  ]);
  if (!result.ok)
    throw new Error(
      `tasks move ${id} failed: ${result.stderr.trim() || result.stdout.trim()}`,
    );
}

/** The day's calendar text from planner's ics-today.ts, or null when no calendar is set up. */
export function calendarText(date: string): string | null {
  if (process.env.COMMANDER_CALENDAR_TEXT !== undefined)
    return process.env.COMMANDER_CALENDAR_TEXT || null;
  if (!existsSync(join(homedir(), ".claude", "calendars.json"))) return null;
  const script = pluginScript("planner", join("scripts", "ics-today.ts"));
  if (!script) return null;
  const result = run(process.execPath, [script, "--date", date], 90_000);
  return result.ok ? result.stdout : null;
}

// The capacity log.

export const capacityPath = () => join(home(), "capacity.jsonl");

/** The log's rows, one per day, oldest first. */
export function readCapacity(path = capacityPath()): CapacityRow[] {
  if (!existsSync(path)) return [];
  const byDate = new Map<string, CapacityRow>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as CapacityRow;
      // A later row for a day replaces an earlier one, so a second wrap corrects the first.
      if (row.date) byDate.set(row.date, row);
    } catch {
      // A broken line is skipped; the rest of the log still counts.
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Add one day's row to the log. */
export function appendCapacity(row: CapacityRow, path = capacityPath()): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(row) + "\n");
}

// One day's file.

/** One thing to act on in the accounts, such as an overdue invoice to chase. */
export interface AdminAction {
  what: string;
  action: string;
}

export interface BriefData {
  generatedAt: string;
  /** What waited on the operator when the day's first brief ran, one row per ask. */
  waiting?: Cluster[];
  /** The same asks and those added since, each open or decided, as last read. */
  asks?: Ask[];
  /** The tasks of the order that are done, dropped or moved, by id, as last read. */
  order?: Record<string, Decided>;
  /** When `asks` and `order` were last read, as "HH:MM UTC". */
  asksAt?: string;
  load: Load;
  usual: Usual | null;
  planned: Planned[];
  clients: {
    clientId: string;
    name: string;
    items: number;
    effort: number;
    hours: number | null;
  }[];
  meetings: Meeting[];
  meetingHours: number;
  /** A colour for each calendar name in the agenda. */
  calendarColours?: Record<string, string>;
  /** The operator's pull requests, as GitHub had them when the brief ran. */
  prs?: PrData;
  /** Trips in the next four weeks, with weather. */
  travel?: TripWeather[];
  /** What the operator must act on in the accounts, one line each. No figures beyond these. */
  adminActions?: AdminAction[];
  /** Past working days a catch-up wrap closed before this brief. */
  caughtUp: string[];
  /** What the scripts could not read, each in one line. */
  warnings: string[];
  /** Written by the model: one paragraph that sums up the day, for the top of the page. */
  summary?: string;
  /** Written by the model: what the numbers do not say. */
  notes: string[];
}

export interface WrapItem {
  id: string;
  title: string;
  clientId: string;
  clientName: string;
  value: number;
  effortSize: number;
}

export interface WrapData {
  generatedAt: string;
  /** What waits on the operator, one row per ask. */
  waiting?: Cluster[];
  /** Asks that waited on the operator and were done today. */
  waitingDone?: { title: string; clientId: string }[];
  done: WrapItem[];
  moved: (WrapItem & { from: string | null; to: string })[];
  /** Open items another session holds, which the wrap left alone. */
  held: (WrapItem & { claimedBy: string })[];
  row: CapacityRow;
  meetings: Meeting[];
  /** The next working day's meetings, shown beside today's. */
  nextDay?: { date: string; meetings: Meeting[] };
  /** A colour for each calendar name in the agenda. */
  calendarColours?: Record<string, string>;
  /** The operator's pull requests, as GitHub had them when the wrap ran. */
  prs?: PrData;
  promiseKept: Standup["promiseKept"] | null;
  /** Trips in the next four weeks, with weather. */
  travel?: TripWeather[];
  /** Admin's finance pack as it came, or null when none was found. */
  admin: Record<string, unknown> | null;
  warnings: string[];
  /** Written by the model: one paragraph that sums up the day, for the top of the page. */
  summary?: string;
  /** Written by the model. */
  notes: string[];
  /** Written by the model: what to prepare for the next working day. */
  tomorrow: string[];
}

export interface DayFile {
  date: string;
  brief?: BriefData;
  wrap?: WrapData;
  standup?: Standup;
  /** The share link of each page, by page name. */
  links?: Record<string, string>;
}

export const dayPath = (date: string, root = home()) =>
  join(root, "days", `${date}.json`);

/** A day's file, or an empty day when there is none. */
export function readDay(date: string, root = home()): DayFile {
  const path = dayPath(date, root);
  return existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as DayFile)
    : { date };
}

/** Write a day's file and give its path. */
export function writeDay(day: DayFile, root = home()): string {
  const path = dayPath(day.date, root);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(day, null, 2) + "\n");
  return path;
}

/**
 * Write a page as <root>/days/<date>/<name>/index.html and give its folder.
 * `images` are copied beside it as img/<name>, from the paths given.
 */
export function writePage(
  date: string,
  name: string,
  html: string,
  root = home(),
  images: Readonly<Record<string, string>> = {},
): string {
  const folder = join(root, "days", date, name);
  mkdirSync(join(folder, "img"), { recursive: true });
  writeFileSync(join(folder, "index.html"), html);
  for (const [file, from] of Object.entries(images))
    if (existsSync(from))
      copyFileSync(from, join(folder, "img", basename(file)));
  return folder;
}

const tilde = (path: string) => path.replace(/^~/, homedir());

/** The header's brand and logo from the config, and the logo's file to copy. */
export function look(config: Config): {
  brand: string;
  logo: boolean;
  images: Record<string, string>;
} {
  const logo = config.logo ? tilde(config.logo) : null;
  const has = !!logo && existsSync(logo);
  return {
    brand: config.brand ?? "Commander",
    logo: has,
    images: has ? { "logo.png": logo! } : {},
  };
}

/** Admin's finance pack for a day, when the config names one and the file is there. */
export function readAdminPack(
  config: Config,
  date: string,
): Record<string, unknown> | null {
  if (!config.adminPack) return null;
  const path = tilde(config.adminPack.replaceAll("{date}", date));
  // A vault that does not sync .json carries the same pack in a note beside it.
  for (const candidate of [path, path.replace(/\.json$/, ".md")]) {
    // A path that cannot be read, such as a folder, counts as no pack.
    try {
      if (!existsSync(candidate)) continue;
      const pack = parsePack(readFileSync(candidate, "utf8"));
      if (pack) return pack;
    } catch {
      continue;
    }
  }
  return null;
}

/** A pack from JSON text, or from the first ```json block of a Markdown note. */
export function parsePack(text: string): Record<string, unknown> | null {
  const block = /```json\s*\n([\s\S]*?)\n```/.exec(text)?.[1];
  for (const source of [text, block]) {
    if (!source) continue;
    try {
      const value: unknown = JSON.parse(source);
      if (value && typeof value === "object" && !Array.isArray(value))
        return value as Record<string, unknown>;
    } catch {
      // Not JSON as a whole; the block is tried next.
    }
  }
  return null;
}

/** Share a page's folder on the tailnet and give its address, or the reason it could not be shared. */
export function share(
  folder: string,
  title: string,
  ttl = "7d",
): { url: string | null; error: string | null } {
  const script = pluginScript("share", join("scripts", "share.ts"));
  if (!script)
    return { url: null, error: "The share plugin is not installed." };
  const result = run(process.execPath, [
    script,
    "add",
    folder,
    "--title",
    title,
    "--ttl",
    ttl,
    "--name",
    "Commander",
  ]);
  const url = /https?:\/\/\S+/.exec(result.stdout)?.[0] ?? null;
  return url
    ? { url, error: null }
    : {
        url: null,
        error:
          (result.stderr || result.stdout).trim() ||
          "share.ts printed no address.",
      };
}

/** Open an address in the browser of a Herdr machine. */
export function openOn(machine: string, url: string): string | null {
  if (!/^[A-Za-z0-9._-]+$/.test(machine))
    return `Not a machine name: "${machine}".`;
  if (!/^https?:\/\/[^\s]+$/.test(url)) return `Not a web address: "${url}".`;
  const hc = onPath("hc");
  if (!hc) return "hc is not on PATH.";
  const result = run(hc, ["exec", "--on", machine, "--", "open", url], 30_000);
  return result.ok ? null : result.stderr.trim() || "hc exec failed.";
}

/** The value of `--name` on the command line, or true for a bare flag. */
export function flag(
  name: string,
  argv = process.argv,
): string | true | undefined {
  const index = argv.indexOf(`--${name}`);
  if (index < 0) return undefined;
  const next = argv[index + 1];
  return next && !next.startsWith("--") ? next : true;
}
