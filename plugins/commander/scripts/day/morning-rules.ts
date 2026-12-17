/**
 * The rules of /planner:morning, with no file or network access: which tasks
 * the day's plan moves, which it leaves and why, and how a run is logged.
 */
import { isHeld, isOffToday, type Item, type Planned } from "./model.ts";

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
  | "blocked"
  | "claimed"
  | "research"
  | "due"
  | "in review"
  | "day off"
  | "today";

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
 * keeps the day it has, even a past one. So does one that is due before its
 * client's next working day, when the client has today off.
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
    else if (isOffToday(item, date))
      kept.push({ ...base, scheduledFor: from, left: "day off" });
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

/** The first field of a task that is no longer what it was when the day was planned, or null. */
export const changedField = (was: Partial<Item>, now: Partial<Item>) =>
  FIXED.find((field) => (was[field] ?? null) !== (now[field] ?? null)) ?? null;

/** What is wrong with a task after its move: another day than the move says, or another field changed. */
export function checkMove(
  move: Move,
  was: Partial<Item>,
  now: Partial<Item>,
): string[] {
  const field = changedField(was, now);
  return [
    ...(now.scheduledFor === move.to
      ? []
      : [
          `Task ${move.id} is on ${now.scheduledFor ?? "no day"}, not on ${move.to}.`,
        ]),
    ...(field ? [`Task ${move.id} has another ${field} than before.`] : []),
  ];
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
  "day off": "due before the client's next working day, with today off",
  today: "already on today, and fits",
};

const section = (title: string, lines: readonly string[]) =>
  lines.length ? `\n### ${title}\n\n${lines.join("\n")}\n` : "";

/** The start of a run in the day's log, up to the list of moves. It is written before the first move. */
export const runStart = (run: { at: string; dryRun: boolean; load: string }) =>
  `\n## ${run.at}${run.dryRun ? " (dry run)" : ""}\n\n${run.load}\n\n### Moves\n\n`;

/** One move as a line of the log. movedIn() reads it back. */
export const moveLine = (move: Move, client: string) =>
  `- ${plain(move.title)} | ${plain(client)} | ${move.from} → ${move.to} | ${plain(move.why)} \`${move.id}\`\n`;

/** What one run did, for the end of its log. */
export interface RunEnd {
  moves: readonly Move[];
  /** Moves the database refused, or tasks that changed meanwhile. */
  notMoved: readonly { title: string; reason: string }[];
  kept: readonly Kept[];
  often: readonly (Move & { times: number })[];
  check: readonly string[];
  warnings: readonly string[];
  failed: boolean;
}

/** The rest of a run in the day's log, after the list of moves. */
export function runEnd(
  run: RunEnd,
  nameOf: (clientId: string) => string,
): string {
  const { kept, moves } = run;
  const count = `${moves.length} ${moves.length === 1 ? "move" : "moves"}`;
  return [
    moves.length ? "" : "None.\n",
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
      kept
        .filter((item) => item.left === "due")
        .map(
          (item) =>
            `- ${plain(item.title)} | ${plain(nameOf(item.clientId))} | on ${item.scheduledFor}`,
        ),
    ),
    section(
      "Kept on their day",
      (Object.keys(LEFT) as Left[]).flatMap((left) => {
        const n = kept.filter((item) => item.left === left).length;
        return n ? [`- ${n} ${LEFT[left]}`] : [];
      }),
    ),
    section(
      "Warnings",
      run.warnings.map((line) => `- ${plain(line)}`),
    ),
    section("Result", [
      run.failed ? `FAILED, ${count}.` : `${count}.`,
      ...run.check.map((line) => `- ${plain(line)}`),
    ]),
  ].join("");
}

/** The top of a new planner log. */
export const logHeader = (date: string, day: string) =>
  `---\ntype: log\ncreated: ${date}\ntags:\n  - planner\n---\n\n# Planner log: ${day}\n`;
