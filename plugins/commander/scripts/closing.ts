#!/usr/bin/env bun
/**
 * closing — a Stop hook that makes an agent in a Herdr terminal put what it
 * hands the operator under a **To do** list at the end of its reply.
 *
 * Herdr reports a finished turn as done whether or not it ended on
 * something for the operator. Atlas reads the last message to tell the two
 * apart, and reads only its To do list: a reply with no To do heading asks
 * nothing. So an ask left in the prose is an ask the operator never sees.
 * When a reply reads as an ask (it ends on a question, says something needs
 * the operator, or has a To do list that is not its ending) and does not
 * end with a To do list, the hook blocks the stop once, with a reason that
 * asks the agent to add the list. Every other reply stops with no closing
 * line at all. The hook reads only these signs, so an ask in plain prose
 * with none of them passes.
 *
 * It runs only in a Herdr terminal (`HC_TERMINAL_ID` set), and never when
 * the session already goes on because of a stop hook (`stop_hook_active`),
 * so it asks at most once per stop. `CLOSING_CHECK=off` turns it off. Every
 * failure lets the stop through: no transcript, or one it cannot read.
 */
import { spawn } from "node:child_process";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";

/** How much of the transcript's end is read to find the last message. */
const TAIL_BYTES = 512 * 1024;

/** A line without its heading marks and emphasis. */
const plain = (line: string) =>
  line
    .replace(/^\s*#{1,6}\s*/, "")
    .replace(/\*\*|__|[*_`]/g, "")
    .trim();

const TO_DO = /^to do\s*(?::.*)?$/i;
/** A list item, or a line indented under one. */
const LIST_LINE = /^\s*(?:\d+[.)]|[-*•])\s+\S|^\s{2,}\S/;

/** A Decide heading, and a row of the table under it. */
const DECIDE = /^(?:decide|decisions?)\s*:?$/i;
const TABLE_ROW = /^\s*\|.*\|\s*$/;

/** Sentences that hand the next step to the user. */
const NEEDS_YOU =
  /\b(you need to|you must|you'll need to|you will need to|needs? your (?:approval|go|review|decision|input|answer)|waiting (?:on|for) you|your (?:go|approval|decision|call|answer)\b)/i;
/** Words that turn a handover into its opposite: "no longer needs your approval". */
const NEGATION = /\b(?:no longer|not|never|no|without)\b|n't\b/i;
/** Where one clause of a sentence ends and the next begins. */
const CLAUSE = /[,;:]|\b(?:and|but)\b/i;

/** The line of the last To do heading, or -1. */
function toDoHeading(lines: readonly string[]): number {
  let heading = -1;
  lines.forEach((line, i) => {
    if (TO_DO.test(plain(line))) heading = i;
  });
  return heading;
}

/**
 * Whether a message ends with a To do list: a To do heading followed by
 * nothing but list items, and after them at most a Decide heading with its
 * table. A list earlier in the reply does not count.
 */
export function hasToDo(text: string): boolean {
  const lines = text.trimEnd().split("\n");
  const heading = toDoHeading(lines);
  if (heading < 0) return false;
  return lines
    .slice(heading + 1)
    .every(
      (line) =>
        !line.trim() ||
        LIST_LINE.test(line) ||
        TABLE_ROW.test(line) ||
        DECIDE.test(plain(line)),
    );
}

/**
 * Whether a message reads as handing the user something: it has a To do
 * heading, its last line is a question, or a sentence in its last two
 * paragraphs names the user's part, in a clause that does not deny it.
 */
export function handsOver(text: string): boolean {
  const lines = text.trimEnd().split("\n");
  if (toDoHeading(lines) >= 0) return true;
  if (plain(lines.at(-1) ?? "").endsWith("?")) return true;
  const paragraphs = text
    .split(/\n[ \t]*\n/)
    .filter((paragraph) => paragraph.trim());
  return paragraphs
    .slice(-2)
    .flatMap((paragraph) => paragraph.split(/(?<=[.!?])\s+/))
    .some((sentence) => {
      const found = NEEDS_YOU.exec(sentence);
      if (!found) return false;
      const before = sentence.slice(0, found.index).split(CLAUSE).at(-1) ?? "";
      return !NEGATION.test(before + found[0]);
    });
}

/** Whether the stop is sent back: the reply hands something over, and not in a closing To do list. */
export const needsToDo = (text: string) => handsOver(text) && !hasToDo(text);

/** The reason that sends the agent back to add its To do list. */
export const REASON = [
  "Your reply reads as if it hands the user something, but it does not end with a To do list, and Atlas shows the user only that list.",
  "If something waits on the user, end with a **To do** heading and a numbered list of the actions only the user can take (each one something to start now: the command, file, setting or link). A question the user must answer is an item too.",
  "Add only that list. Do not repeat the reply.",
  "If nothing waits on the user, add no closing line and stop.",
].join(" ");

/**
 * The text of the agent's last reply in transcript lines: its text blocks
 * after the last thing typed to it, joined. Tool results and meta records
 * are not typed text and do not end the reply.
 */
export function lastReply(lines: readonly string[]): string {
  const parts: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    let record: {
      type?: string;
      isMeta?: boolean;
      isSidechain?: boolean;
      message?: { content?: unknown };
    };
    try {
      record = JSON.parse(lines[i]!);
    } catch {
      continue;
    }
    if (record.isSidechain) continue;
    const content = record.message?.content;
    if (record.type === "user" && !record.isMeta) {
      const typed =
        typeof content === "string"
          ? content.trim() !== ""
          : Array.isArray(content) &&
            content.some((b) => b && (b as { type?: string }).type === "text");
      if (typed) break;
      continue;
    }
    if (record.type !== "assistant" || !Array.isArray(content)) continue;
    const text = content
      .filter(
        (b): b is { type: "text"; text: string } =>
          !!b &&
          (b as { type?: string }).type === "text" &&
          typeof (b as { text?: unknown }).text === "string",
      )
      .map((b) => b.text)
      .join("\n");
    if (text.trim()) parts.unshift(text);
  }
  return parts.join("\n\n");
}

/** The transcript's last lines, read from its end only. */
function tailLines(path: string): string[] {
  // One open file for both the size and the read, so they agree.
  const fd = openSync(path, "r");
  let buffer: Buffer;
  let from: number;
  try {
    const size = fstatSync(fd).size;
    from = Math.max(0, size - TAIL_BYTES);
    buffer = Buffer.alloc(size - from);
    readSync(fd, buffer, 0, buffer.length, from);
  } finally {
    closeSync(fd);
  }
  const lines = buffer.toString("utf8").split("\n");
  // A read that starts mid-file starts mid-line.
  return from > 0 ? lines.slice(1) : lines;
}

/** What the Stop hook is given: the transcript, and on newer Claude Code the reply itself. */
export interface StopInput {
  transcript_path?: string;
  stop_hook_active?: boolean;
  last_assistant_message?: string;
}

/** How often and how long to read the transcript again while the reply is still being written to it. */
export const RETRIES = { times: 8, waitMs: 250 };

/**
 * What the hook prints for one stop, or null to let it through. When the
 * input carries the reply itself, that is read. Otherwise the reply comes
 * from the transcript, and Claude Code can run the hook a moment before the
 * reply reaches it. So a reply that asks nothing passes only when two reads
 * in a row give the same text, and a reply that needs a To do list is read
 * again a few times before the stop is sent back.
 */
export async function verdict(
  input: StopInput,
  env: Record<string, string | undefined>,
  retries = RETRIES,
): Promise<{ decision: "block"; reason: string } | null> {
  if (!env.HC_TERMINAL_ID || env.CLOSING_CHECK === "off") return null;
  if (input.stop_hook_active) return null;
  if (typeof input.last_assistant_message === "string")
    return needsToDo(input.last_assistant_message)
      ? { decision: "block", reason: REASON }
      : null;
  if (!input.transcript_path) return null;
  let previous: string | undefined;
  for (let attempt = 0; attempt <= retries.times; attempt++) {
    let reply: string;
    try {
      reply = lastReply(tailLines(input.transcript_path));
    } catch {
      return null;
    }
    if (!needsToDo(reply) && reply === previous) return null;
    previous = reply;
    if (attempt < retries.times) await Bun.sleep(retries.waitMs);
  }
  if (previous === undefined || !needsToDo(previous)) return null;
  return { decision: "block", reason: REASON };
}

/** The reply a stop ends with, from the hook's input or the transcript. */
export function replyOf(input: StopInput): string {
  if (typeof input.last_assistant_message === "string")
    return input.last_assistant_message;
  if (!input.transcript_path) return "";
  try {
    return lastReply(tailLines(input.transcript_path));
  } catch {
    return "";
  }
}

/**
 * Hand a reply that ends with a To do list to todo-tasks.ts, which records
 * each item as a task that waits on the operator. It runs on its own, so
 * the stop does not wait for the task database.
 */
function recordToDos(input: StopInput & { session_id?: string; cwd?: string }) {
  if (process.env.TODO_TASKS === "off") return;
  const reply = replyOf(input);
  if (!hasToDo(reply)) return;
  try {
    const child = spawn(
      process.execPath,
      [join(import.meta.dir, "todo-tasks.ts")],
      { detached: true, stdio: ["pipe", "ignore", "ignore"] },
    );
    child.stdin?.end(
      JSON.stringify({
        reply,
        sessionId: input.session_id ?? process.env.CLAUDE_CODE_SESSION_ID,
        cwd: input.cwd ?? process.cwd(),
      }),
    );
    child.unref();
  } catch {
    // A to-do that is not recorded still stands in the reply.
  }
}

if (import.meta.main) {
  let input: StopInput = {};
  try {
    input = JSON.parse(await Bun.stdin.text());
  } catch {
    process.exit(0);
  }
  const out = await verdict(input, process.env);
  if (out) console.log(JSON.stringify(out));
  else recordToDos(input);
}
