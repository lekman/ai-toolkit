/**
 * The archive of day pages: one brief page and one wrap page for each day,
 * kept under one folder that nothing expires, each with its day's JSON
 * beside it. A page made again for the same day replaces the first, under
 * the same name. The index page lists only the newest brief and the newest
 * wrap. A small site serves the folder on 127.0.0.1 and the share plugin
 * puts it on the tailnet.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { type Config, home, pluginScript } from "./io.ts";

/** One archived page. */
export interface Entry {
  /** The page's folder in the archive, such as "2026-12-04-brief". */
  name: string;
  /** The day the page is about. */
  date: string;
  type: "brief" | "wrap";
  /** One line from the page's summary. */
  summary: string;
  /** When the page was last made, as "HH:MM" in the configured time zone. */
  updated?: string;
}

/** The folder of a day's page. It has no time in it, so the page keeps its address when it is made again. */
export const pageName = (date: string, type: Entry["type"]) =>
  `${date}-${type}`;

/** The pages the index lists: the brief and the wrap of the latest day that has one. */
export function currentPair(entries: readonly Entry[]): Entry[] {
  const newest = (type: Entry["type"]) =>
    entries
      .filter((e) => e.type === type)
      .sort(
        (a, b) => b.date.localeCompare(a.date) || b.name.localeCompare(a.name),
      )[0];
  return [newest("brief"), newest("wrap")].filter((e) => e !== undefined);
}

export const DEFAULT_PORT = 8790;

export const archiveDir = (config: Config) =>
  config.archive
    ? config.archive.replace(/^~/, homedir())
    : join(home(), "archive");

/** "2026-12-04-0715" for a moment in a time zone. */
export function stamp(now: Date, timezone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}-${parts.hour}${parts.minute}`;
}

/** The first sentence of a text, cut to a line. */
export function oneLine(text: string, max = 180): string {
  const first = (/^.*?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text).trim();
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}

/** The archive's entries, newest first. */
export function readEntries(dir: string): Entry[] {
  const path = join(dir, "index.json");
  if (!existsSync(path)) return [];
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Entry[];
  } catch {
    return [];
  }
}

/**
 * Copy a rendered page and its day's JSON into the archive, and add it to
 * the list. A page archived again replaces the first, and takes the place
 * of every older entry for the same day and kind. Their folders stay on
 * disk.
 */
export function addEntry(
  dir: string,
  entry: Entry,
  pageFolder: string,
  dayFile: string,
): Entry[] {
  const target = join(dir, entry.name);
  mkdirSync(target, { recursive: true });
  cpSync(pageFolder, target, { recursive: true });
  if (existsSync(dayFile)) cpSync(dayFile, join(target, "day.json"));
  const entries = [
    entry,
    ...readEntries(dir).filter(
      (e) =>
        e.name !== entry.name &&
        !(e.date === entry.date && e.type === entry.type),
    ),
  ].sort((a, b) => b.name.localeCompare(a.name));
  writeFileSync(
    join(dir, "index.json"),
    JSON.stringify(entries, null, 2) + "\n",
  );
  return entries;
}

const answers = (port: number) =>
  spawnSync("curl", [
    "-s",
    "-o",
    "/dev/null",
    "--max-time",
    "3",
    `http://127.0.0.1:${port}/`,
  ]).status === 0;

/**
 * Make sure the archive's site runs and is on the tailnet, and give its
 * address. The site is started when nothing answers on its port, and
 * `share.ts expose` is asked for the address each time, which changes
 * nothing when the port is already served.
 */
export function serveArchive(
  dir: string,
  port: number,
): { url: string | null; error: string | null } {
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    return { url: null, error: `Not a port for the archive site: ${port}.` };
  if (!answers(port)) {
    const child = spawn(
      process.execPath,
      [join(import.meta.dir, "serve.ts"), dir, String(port)],
      { detached: true, stdio: "ignore" },
    );
    child.unref();
    for (let i = 0; i < 20 && !answers(port); i++) spawnSync("sleep", ["0.25"]);
    if (!answers(port))
      return {
        url: null,
        error: `The archive site did not start on port ${port}.`,
      };
  }
  const script = pluginScript("share", join("scripts", "share.ts"));
  if (!script)
    return { url: null, error: "The share plugin is not installed." };
  const result = spawnSync(
    process.execPath,
    [
      script,
      "expose",
      String(port),
      "--name",
      "Day pages",
      "--description",
      "The newest morning brief and evening wrap",
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
  const url = /https?:\/\/\S+/.exec(result.stdout ?? "")?.[0] ?? null;
  return url
    ? { url: url.replace(/\/$/, ""), error: null }
    : {
        url: null,
        error: (
          result.stderr ||
          result.stdout ||
          "share.ts expose printed no address."
        ).trim(),
      };
}
