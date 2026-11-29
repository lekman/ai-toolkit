#!/usr/bin/env bun
/**
 * closing — a Stop hook that makes an agent in a Herdr terminal end each
 * turn by saying what it hands the operator: a **To do** list, or the line
 * `Nothing for you.`
 *
 * Herdr reports a finished turn as done whether or not it ended on
 * something for the operator. Atlas reads the last message to tell the two
 * apart, and prose hides an ask too easily. So when the last message has
 * neither closing, the hook blocks the stop once, with a reason that asks
 * the agent to add one. The agent knows what it handed over; Atlas then
 * only reads the closing.
 *
 * It runs only in a Herdr terminal (`HC_TERMINAL_ID` set), and never when
 * the session already goes on because of a stop hook (`stop_hook_active`),
 * so it asks at most once per stop. `CLOSING_CHECK=off` turns it off. Every
 * failure lets the stop through: no transcript, or one it cannot read.
 */
import { closeSync, fstatSync, openSync, readSync } from "node:fs";

/** How much of the transcript's end is read to find the last message. */
const TAIL_BYTES = 512 * 1024;

/** A line without its heading marks and emphasis. */
const plain = (line: string) =>
  line
    .replace(/^\s*#{1,6}\s*/, "")
    .replace(/\*\*|__|[*_`]/g, "")
    .trim();

const TO_DO = /^to do\s*(?::.*)?$/i;
const NOTHING = /^nothing for you\.?$/i;
/** A list item, or a line indented under one. */
const LIST_LINE = /^\s*(?:\d+[.)]|[-*•])\s+\S|^\s{2,}\S/;

/**
 * Whether a message ends with what it hands the operator: its last line is
 * "Nothing for you.", or its last block is a To do heading followed by
 * nothing but list items. A closing earlier in the reply does not count.
 */
export function hasClosing(text: string): boolean {
  const lines = text.trimEnd().split("\n");
  if (NOTHING.test(plain(lines.at(-1) ?? ""))) return true;
  let heading = -1;
  lines.forEach((line, i) => {
    if (TO_DO.test(plain(line))) heading = i;
  });
  if (heading < 0) return false;
  return lines
    .slice(heading + 1)
    .every((line) => !line.trim() || LIST_LINE.test(line));
}

/** The reason that sends the agent back to add its closing. */
export const REASON = [
  "Before you stop, end your reply with what it hands the user, so Atlas can show it:",
  "a **To do** heading with a numbered list of the actions only the user can take (each one something to start now: the command, file, setting or link),",
  "or, when nothing waits on the user, the line `Nothing for you.`",
  "Add only that closing. Do not repeat the reply.",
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
 * What the hook prints for one stop, or null to let it through. Claude Code
 * can run the hook a moment before the reply reaches the transcript, so a
 * reply without a closing is read again a few times before the stop is sent
 * back. When the input carries the reply itself, that is read instead.
 */
export async function verdict(
  input: StopInput,
  env: Record<string, string | undefined>,
  retries = RETRIES,
): Promise<{ decision: "block"; reason: string } | null> {
  if (!env.HC_TERMINAL_ID || env.CLOSING_CHECK === "off") return null;
  if (input.stop_hook_active) return null;
  if (typeof input.last_assistant_message === "string")
    return hasClosing(input.last_assistant_message)
      ? null
      : { decision: "block", reason: REASON };
  if (!input.transcript_path) return null;
  for (let attempt = 0; attempt <= retries.times; attempt++) {
    let reply: string;
    try {
      reply = lastReply(tailLines(input.transcript_path));
    } catch {
      return null;
    }
    if (hasClosing(reply)) return null;
    if (attempt < retries.times) await Bun.sleep(retries.waitMs);
  }
  return { decision: "block", reason: REASON };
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
}
