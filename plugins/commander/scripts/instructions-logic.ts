/**
 * The rules for delivering numbered instructions from a folder: what is
 * unread, when a stop is blocked, when an idle session is woken, and the
 * words the agent sees. Pure; the files are in `instructions.system.ts`.
 *
 * Delivery is decided from the files as they are: an entry is unread while
 * its number is above the agent's read-to number. The notice (which top
 * entry the session was last told about) only paces the reminders, so a lost
 * one is always followed by another.
 */
import { address, type AskConfig } from "./ask-logic.ts";

/** What a session was last told, for pacing. */
export interface Notice {
  /** When, in milliseconds. */
  at: number;
  /** The top entry a stop was last blocked for, or 0. */
  blocked: number;
  /** How many wakes repeated what the session was already told about that entry. */
  repeats: number;
  /** The highest entry it was told about. */
  top: number;
  /** How many times the watcher has woken it for that entry. */
  wakes: number;
}

/** What the two files say. */
export interface Standing {
  /** What is wrong with the files, in words, or null. */
  error: null | string;
  readTo: number;
  /** The highest entry number, or 0 when there is none. */
  top: number;
  /** Unread entry numbers, lowest first. */
  unread: number[];
}

/** The gap before the first repeated wake. Each later gap doubles. */
export const FIRST_GAP_MS = 5 * 60_000;
/** The longest gap between wakes. */
export const LONGEST_GAP_MS = 60 * 60_000;
/** Wakes for one top entry before the watcher stops trying. */
export const MOST_WAKES = 8;

/** The instructions folder for a session with these addresses, or null. */
export function folderFor(
  config: Pick<AskConfig, "instructions">,
  addresses: readonly string[],
): null | string {
  if (!Array.isArray(config.instructions)) return null;
  for (const entry of config.instructions as unknown[]) {
    const { folder, session } = (entry ?? {}) as Record<string, unknown>;
    if (typeof folder !== "string" || typeof session !== "string") continue;
    const named = address(session);
    if (named && addresses.includes(named)) return folder;
  }
  return null;
}

/** What is unread, from the text of `instructions.jsonl` and `agent.json` (null when missing). */
export function standing(
  instructions: null | string,
  agent: null | string,
): Standing {
  const errors: string[] = [];
  const numbers = new Set<number>();
  if (instructions === null) errors.push("instructions.jsonl is missing");
  else
    for (const [index, line] of instructions.split("\n").entries()) {
      if (!line.trim()) continue;
      const n = field(line, "n");
      if (isEntry(n)) numbers.add(n);
      else errors.push(`instructions.jsonl line ${index + 1} has no number`);
    }
  let readTo = 0;
  if (agent !== null) {
    const value = field(agent, "read_to");
    if (value === 0 || isEntry(value)) readTo = value;
    else errors.push("agent.json has no read_to number");
  }
  const sorted = [...numbers].sort((a, b) => a - b);
  return {
    error: errors.length ? errors.join("; ") : null,
    readTo,
    top: sorted.at(-1) ?? 0,
    unread: sorted.filter((n) => n > readTo),
  };
}

/** Whether a stop is blocked: something is unread, and no stop was blocked for its top entry yet. */
export function blocksStop(now: Standing, notice: Notice | null): boolean {
  return now.unread.length > 0 && now.top > (notice?.blocked ?? 0);
}

/** Whether an idle session is woken: for a new top entry at once, else again after a growing gap. */
export function wakeDue(
  now: Standing,
  notice: Notice | null,
  time: number,
): boolean {
  if (!now.unread.length) return false;
  if (!notice || now.top > notice.top) return true;
  if (notice.wakes >= MOST_WAKES) return false;
  const gap = Math.min(FIRST_GAP_MS * 2 ** notice.repeats, LONGEST_GAP_MS);
  return time - notice.at >= gap;
}

/** The notice after the session is told about `top`. */
export function told(
  notice: Notice | null,
  top: number,
  time: number,
  how: "block" | "context" | "wake",
): Notice {
  const same = notice?.top === top ? notice : null;
  const wake = how === "wake" ? 1 : 0;
  return {
    at: time,
    blocked: how === "block" ? top : (notice?.blocked ?? 0),
    repeats: same ? same.repeats + wake : 0,
    top,
    wakes: (same?.wakes ?? 0) + wake,
  };
}

/** The notice as the agent reads it: entry numbers and where they are, never their text. */
export function instructionsText(now: Standing, folder: string): string {
  const { unread } = now;
  const which =
    unread.length === 1
      ? `Entry ${unread[0]} is`
      : unread.length <= 10
        ? `Entries ${unread.join(", ")} are`
        : `${unread.length} entries, ${unread[0]} to ${now.top}, are`;
  return `${which} unread in ${folder}/instructions.jsonl, found by the commander plugin's hook. Read them there. Set "read_to" to ${now.top} in ${folder}/agent.json as soon as you have read them, before you start the work, and keep its other fields. The hook reminds you until you do.`;
}

/** A field of a JSON object in text, or undefined. */
function field(text: string, name: string): unknown {
  try {
    const value = JSON.parse(text) as null | Record<string, unknown>;
    return value?.[name];
  } catch {
    return undefined;
  }
}

function isEntry(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}
