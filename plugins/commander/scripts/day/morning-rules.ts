/**
 * The rules of /planner:morning, with no file or network access: which tasks
 * the day's plan moves, which it leaves and why, and how a run is logged.
 */
import { isHeld, type Item, type Planned } from "./model.ts";

/** One task to schedule on another day. */
export interface Move {
  id: string;
  title: string;
  clientId: string;
  from: string;
  to: string;
  why: string;
}

/** Why a task keeps the day it has. */
export type Left =
  "blocked" | "claimed" | "research" | "due" | "in review" | "today";

/** A task that keeps its day. */
export interface Kept {
  id: string;
  title: string;
  clientId: string;
  scheduledFor: string;
  left: Left;
}

const leftBecause = (item: Planned): Left | null =>
  item.blocked
    ? "blocked"
    : isHeld(item)
      ? "claimed"
      : item.kind === "research"
        ? "research"
        : item.urgency === "now"
          ? "due"
          : null;

/**
 * Turn a day's plan into moves. A task that does not fit goes to the day the
 * plan gave it. One that fits and is left from an earlier day comes to today.
 * A task that is blocked, claimed, research or due within two working days
 * keeps the day it has, even a past one.
 */
export function movesOf(
  planned: readonly Planned[],
  inReview: readonly Item[],
  date: string,
): { moves: Move[]; kept: Kept[] } {
  const moves: Move[] = [];
  const kept: Kept[] = [];
  for (const item of planned) {
    const { id, title, clientId } = item;
    const from = item.scheduledFor!;
    const base = { id, title, clientId };
    const left = leftBecause(item);
    if (left) kept.push({ ...base, scheduledFor: from, left });
    else if (item.moveTo)
      moves.push({ ...base, from, to: item.moveTo, why: item.why });
    else if (from < date)
      moves.push({
        ...base,
        from,
        to: date,
        why: "Left from an earlier day, and kept for today.",
      });
    else kept.push({ ...base, scheduledFor: from, left: "today" });
  }
  for (const { id, title, clientId, scheduledFor } of inReview)
    kept.push({
      id,
      title,
      clientId,
      scheduledFor: scheduledFor!,
      left: "in review",
    });
  return { moves, kept };
}

/** The fields that a run must leave as they were. */
const FIXED = [
  "title",
  "clientId",
  "state",
  "kind",
  "due",
  "businessValue",
  "effort",
] as const;

/**
 * What differs after the run from what it should be: a moved task on another
 * day than its move says, or with another field changed. A task that is no
 * longer open is named as well. Empty when only days changed.
 */
export function checkMoves(
  moved: readonly Move[],
  before: readonly Item[],
  after: readonly Item[],
): string[] {
  const was = new Map(before.map((item) => [item.id, item]));
  const is = new Map(after.map((item) => [item.id, item]));
  return moved.flatMap((move) => {
    const now = is.get(move.id);
    if (!now) return [`Task ${move.id} is no longer open.`];
    const old = was.get(move.id);
    return [
      ...(now.scheduledFor === move.to
        ? []
        : [
            `Task ${move.id} is on ${now.scheduledFor ?? "no day"}, not on ${move.to}.`,
          ]),
      ...FIXED.filter(
        (field) => (old?.[field] ?? null) !== (now[field] ?? null),
      ).map((field) => `Task ${move.id} has another ${field} than before.`),
    ];
  });
}

/** Moved on this many earlier runs, a task needs a decision more than another day. */
export const MOVED_OFTEN = 3;

const MOVE_LINE = /^- .*`([A-Za-z0-9][A-Za-z0-9-]*)`$/;

/** The tasks that a log's Moves sections name. */
export function movedIn(log: string): Set<string> {
  const ids = new Set<string>();
  let inMoves = false;
  for (const line of log.split("\n")) {
    if (line.startsWith("#")) inMoves = line === "### Moves";
    const id = inMoves ? MOVE_LINE.exec(line)?.[1] : undefined;
    if (id) ids.add(id);
  }
  return ids;
}

/** The moves of tasks that enough earlier logs moved as well, with how many did. */
export function movedOften(
  moves: readonly Move[],
  earlierLogs: readonly string[],
): (Move & { times: number })[] {
  const logs = earlierLogs.map(movedIn);
  return moves
    .map((move) => ({
      ...move,
      times: logs.filter((ids) => ids.has(move.id)).length,
    }))
    .filter((move) => move.times >= MOVED_OFTEN);
}

/** Text that Obsidian shows as it is: a title can hold `<name>`, `*` or a link. */
const plain = (text: string) =>
  text.replace(/\s+/g, " ").replace(/[\\`*_<>[\]|]/g, "\\$&");

const LEFT: Readonly<Record<Left, string>> = {
  blocked: "blocked",
  claimed: "claimed by a session",
  research: "research, on the day the owner gave it",
  due: "due within two working days",
  "in review": "waiting on a review, a merge or a release",
  today: "already on today, and fits",
};

/** What one run did, for the log. */
export interface RunLog {
  /** "04:06 UTC". */
  at: string;
  dryRun: boolean;
  failed: boolean;
  load: string;
  moves: readonly Move[];
  /** Moves the database refused, or a task that changed meanwhile. */
  notMoved: readonly { id: string; title: string; reason: string }[];
  kept: readonly Kept[];
  often: readonly (Move & { times: number })[];
  check: readonly string[];
  warnings: readonly string[];
}

const section = (title: string, lines: readonly string[]) =>
  lines.length ? `### ${title}\n\n${lines.join("\n")}\n` : "";

/** One run as a section of the day's planner log. */
export function runSection(
  run: RunLog,
  nameOf: (clientId: string) => string,
): string {
  const { moves, kept } = run;
  const word = run.dryRun ? " (dry run)" : run.failed ? " (FAILED)" : "";
  const due = kept.filter((item) => item.left === "due");
  return [
    `## ${run.at}: ${moves.length} ${moves.length === 1 ? "move" : "moves"}${word}\n`,
    `${run.load}\n`,
    section(
      "Moves",
      moves.length
        ? moves.map(
            (m) =>
              `- ${plain(m.title)} | ${plain(nameOf(m.clientId))} | ${m.from} → ${m.to} | ${plain(m.why)} \`${m.id}\``,
          )
        : ["None."],
    ),
    section(
      "Not moved",
      run.notMoved.map((m) => `- ${plain(m.title)}: ${plain(m.reason)}`),
    ),
    section(
      "Decide",
      run.often.map(
        (m) =>
          `- ${plain(m.title)} | ${plain(nameOf(m.clientId))} | moved on ${m.times} earlier runs`,
      ),
    ),
    section(
      "Due within two working days",
      due.map(
        (item) =>
          `- ${plain(item.title)} | ${plain(nameOf(item.clientId))} | on ${item.scheduledFor}`,
      ),
    ),
    section(
      "Kept on their day",
      (Object.keys(LEFT) as Left[])
        .map((left) => [left, kept.filter((i) => i.left === left).length])
        .filter(([, count]) => count)
        .map(([left, count]) => `- ${count} ${LEFT[left as Left]}`),
    ),
    section(
      "Check",
      run.check.map((line) => `- ${line}`),
    ),
    section(
      "Warnings",
      run.warnings.map((line) => `- ${plain(line)}`),
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

/** The top of a new planner log. */
export const logHeader = (date: string, day: string) =>
  `---\ntype: log\ncreated: ${date}\ntags:\n  - planner\n---\n\n# Planner log: ${day}\n`;
