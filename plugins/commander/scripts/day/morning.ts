#!/usr/bin/env bun
/**
 * morning — the script behind /planner:morning: carry out the plan that the
 * morning brief proposes, before anyone is up.
 *
 * Usage:
 *   bun morning.ts [--dry-run] [--date YYYY-MM-DD]
 *
 * It plans the day with the brief's own rules: the order, the load against
 * each client's hours, and the day each task that does not fit should move
 * to. Then it schedules those tasks, and brings what fits today over from
 * earlier days. It changes only the day of a task. A task that is blocked,
 * claimed, research or due within two working days keeps the day it has.
 *
 * Every run is added to `Planner/Log — <date>.md` in the vault, with each
 * move and its reason. Without a vault it moves nothing. On a day that is
 * not a working day there is nothing to plan, so it moves and logs nothing.
 *
 * --dry-run reads everything, changes nothing and writes the log to a
 * temporary folder. --date is for a dry run of another day.
 *
 * It prints one JSON object. Exit codes: 0 done; 1 the plan could not be
 * made or a check failed; 2 usage.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { address, isCardOnly } from "../ask-logic.ts";
import { askConfig } from "../ask.system.ts";
import {
  checkedDay,
  type Config,
  DEFAULT_HOLIDAYS_FILE,
  flag,
  move,
  openItems,
  readCapacity,
  readConfig,
  tasks,
} from "./io.ts";
import { isWorkingDay, longDate, nextWorkingDay, today } from "./model.ts";
import {
  checkMoves,
  logHeader,
  type Move,
  movedOften,
  movesOf,
  runSection,
} from "./morning-rules.ts";
import { planDay, TO_DO } from "./plan-day.ts";

/** The name the moves are made under, so a task's history tells them from the commander's own. */
const BY = "morning-plan";
/** How many earlier logs say whether a task keeps being moved. */
const EARLIER_LOGS = 10;

const tilde = (path: string) => path.replace(/^~/, homedir());

/** The folder in the vault that holds the planner's logs, or null when no vault is set up. */
function logFolder(): string | null {
  try {
    const { vault } = JSON.parse(
      readFileSync(join(homedir(), ".claude", "obsidian.json"), "utf8"),
    ) as { vault?: unknown };
    if (typeof vault !== "string" || !existsSync(tilde(vault))) return null;
    return join(tilde(vault), "Planner");
  } catch {
    return null;
  }
}

const logName = (date: string) => `Log — ${date}.md`;

/** The newest logs from before a day. */
function earlierLogs(folder: string | null, date: string): string[] {
  if (!folder || !existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => /^Log — \d{4}-\d{2}-\d{2}\.md$/.test(name))
    .filter((name) => name < logName(date))
    .sort()
    .slice(-EARLIER_LOGS)
    .map((name) => readFileSync(join(folder, name), "utf8"));
}

/** Add a run to the day's log, and give the log's path. */
function addToLog(folder: string, date: string, section: string): string {
  mkdirSync(folder, { recursive: true });
  const path = join(folder, logName(date));
  if (!existsSync(path)) writeFileSync(path, logHeader(date, longDate(date)));
  appendFileSync(path, `\n${section}`);
  return path;
}

/** What a task looks like just before it is moved. */
interface Now {
  state: string;
  scheduledFor?: string | null;
  blocked?: boolean | null;
  claimedBy?: string | null;
  claim?: { by?: string } | null;
}

/** Why a task must not be moved any more, or null. A session may have taken it since the plan was made. */
function changed(item: Move): string | null {
  const now = tasks<Now>(["show", item.id]);
  if (!TO_DO.has(now.state)) return `it is ${now.state} now`;
  if (now.claimedBy || now.claim?.by) return "a session has claimed it";
  if (now.blocked) return "it is blocked now";
  if (now.scheduledFor !== item.from) return "it has another day now";
  return null;
}

/** Plan the day and carry the plan out. */
export function morning(
  date: string,
  config: Config,
  options: { dryRun: boolean },
) {
  const { dryRun } = options;
  if (!isWorkingDay(date))
    return {
      date,
      dryRun,
      status: "no plan" as const,
      reason: `Not a working day. The next one is ${nextWorkingDay(date)}.`,
      moves: [],
    };
  const vault = logFolder();
  if (!vault && !dryRun)
    throw new Error(
      "No vault is set in ~/.claude/obsidian.json, so the moves could not be logged. Nothing was moved.",
    );

  const warnings: string[] = [];
  const holidays = config.holidaysFile ?? DEFAULT_HOLIDAYS_FILE;
  if (!existsSync(tilde(holidays)))
    warnings.push(
      `There is no days-off file (${holidays}), so a task can be moved to a day off. Set holidaysFile in day.json.`,
    );
  const { load, planned, inReview } = planDay(
    date,
    config,
    readCapacity(),
    warnings,
  );
  const { moves: wanted, kept } = movesOf(planned, inReview, date);

  const moves: Move[] = [];
  const notMoved: (Move & { reason: string })[] = [];
  let refused = 0;
  for (const item of wanted) {
    if (dryRun) {
      moves.push(item);
      continue;
    }
    try {
      const reason = changed(item);
      if (reason) {
        notMoved.push({ ...item, reason });
        continue;
      }
      move(item.id, item.to, BY);
      moves.push(item);
    } catch (error) {
      refused += 1;
      notMoved.push({ ...item, reason: (error as Error).message });
    }
  }

  let check: string[] = [];
  if (!dryRun && moves.length) {
    const last = moves.map((m) => m.to).reduce((a, b) => (a > b ? a : b));
    try {
      check = checkMoves(moves, planned, openItems(last).items);
    } catch (error) {
      check = [`The moves could not be checked: ${(error as Error).message}`];
    }
  }
  const failed = check.length > 0 || (refused > 0 && !moves.length);

  const nameOf = (id: string) => config.clients[id]?.name ?? id;
  const often = movedOften(moves, earlierLogs(vault, date));
  const log = addToLog(
    dryRun ? mkdtempSync(join(tmpdir(), "morning-plan-")) : vault!,
    date,
    runSection(
      {
        at: `${new Date().toISOString().slice(11, 16)} UTC`,
        dryRun,
        failed,
        load: load.reason,
        moves,
        notMoved,
        kept,
        often,
        check,
        warnings,
      },
      nameOf,
    ),
  );

  // What is printed lands in a model's session, so a card-only client's titles stay in the log.
  const ask = askConfig();
  const shown = <T extends { clientId: string; title: string }>({
    title,
    clientId,
    ...rest
  }: T) => ({
    ...rest,
    client: nameOf(clientId),
    ...(isCardOnly({ clientId: address(clientId), config: ask })
      ? {}
      : { title }),
  });
  const count: Record<string, number> = {};
  for (const item of kept) count[item.left] = (count[item.left] ?? 0) + 1;
  return {
    date,
    dryRun,
    status: failed ? ("failed" as const) : ("ok" as const),
    load: { verdict: load.verdict, reason: load.reason },
    moves: moves.map(shown),
    notMoved: notMoved.map(shown),
    decide: often.map(shown),
    kept: count,
    check,
    warnings,
    log,
  };
}

if (import.meta.main) {
  const config = readConfig();
  const now = today(config.timezone);
  const dryRun = flag("dry-run") === true;
  try {
    const date =
      typeof flag("date") === "string"
        ? checkedDay(flag("date") as string)
        : now;
    if (date !== now && !dryRun) {
      console.error("--date takes another day only with --dry-run.");
      process.exit(2);
    }
    const result = morning(date, config, { dryRun });
    console.log(JSON.stringify(result, null, 2));
    if (result.status === "failed") process.exit(1);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
