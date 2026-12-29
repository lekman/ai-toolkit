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
 * A reply that does end with a To do list is sent back once when one of its
 * items does not say what stopped the agent. SOUL.md allows three reasons,
 * written in brackets in the item: `(identity)`, `(money)` or `(judgement)`.
 * An item with none of them is work the agent can still do itself.
 *
 * In the roster's commander session, a reply that ends with a To do list
 * is also sent back when no AskUserQuestion was shown since the operator's
 * last message, so the operator can click each answer and never has to
 * type one. Other sessions are not checked for this.
 *
 * It runs only in a Herdr terminal (`HC_TERMINAL_ID` set), and never when
 * the session already goes on because of a stop hook (`stop_hook_active`),
 * so it asks at most once per stop. When a reply has more than one problem,
 * the one send-back names them all. `CLOSING_CHECK=off` turns it off. Every
 * failure lets the stop through: no transcript, or one it cannot read.
 */
import { spawn } from "node:child_process";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { rosterNames, sessionName } from "./roster.ts";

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
  /\b(you need to|you must|you'll need to|you will need to|needs? your (?:approval|go|review|decision|input|answer)|waiting (?:on|for) (?:you\b|your (?:sign-?off|approval|review|go|ok|okay|decision|input|answer|confirmation)\b)|your (?:go|approval|decision|call|answer)\b)/i;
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

/** A line that opens a list entry, and how far it is indented. */
const MARKER = /^(\s*)(?:\d+[.)]|[-*•])\s+\S/;
/** What stopped the agent, in brackets, with or without a few words after it. */
const WHY = /\((?:identity|money|judge?ment)\b[^)]*\)/i;

/**
 * The items of the To do list a message ends with, each with the lines
 * indented under it. An item starts at a list marker that is indented no
 * further than the first one, so a whole list may be indented and a bullet
 * under an item stays part of that item. The Decide table after the list
 * is not part of it.
 */
export function toDoItems(text: string): string[] {
  if (!hasToDo(text)) return [];
  const lines = text.trimEnd().split("\n");
  const heading = toDoHeading(lines);
  const items: string[] = [];
  // "To do: 1. merge it" has its first item on the heading's line.
  const inline = plain(lines[heading]!).replace(/^to do\s*:?\s*/i, "");
  if (inline) items.push(inline);
  let indent = inline ? 0 : -1;
  for (const line of lines.slice(heading + 1)) {
    if (DECIDE.test(plain(line))) break;
    if (!line.trim()) continue;
    const marker = MARKER.exec(line);
    if (marker && indent < 0) indent = marker[1]!.length;
    if ((marker && marker[1]!.length <= indent) || !items.length)
      items.push(line.trim());
    else items[items.length - 1] += `\n${line.trim()}`;
  }
  return items;
}

/** The items of the closing To do list that name none of the three reasons. */
export const itemsWithoutReason = (text: string) =>
  toDoItems(text).filter((item) => !WHY.test(item));

/** The reason that sends the agent back to add its To do list. */
export const REASON = [
  "Your reply reads as if it hands the user something, but it does not end with a To do list, and Atlas shows the user only that list.",
  "If something waits on the user, end with a **To do** heading and a numbered list of the actions only the user can take (each one something to start now: the command, file, setting or link). A question the user must answer is an item too.",
  "Add only that list. Do not repeat the reply.",
  "If nothing waits on the user, add no closing line and stop.",
].join(" ");

/** The reason that sends the agent back to say what stopped it, for the items that do not. */
export const whyReason = (items: readonly string[]) =>
  [
    `${items.length === 1 ? "One To do item does" : `${items.length} To do items do`} not say what stopped you: ${items
      .map((item) => `"${item.split("\n")[0]!.slice(0, 80)}"`)
      .join(", ")}.`,
    "An item is the user's only when it needs their identity (their account, sign-in or signature), their money, or their judgement on a choice that stays theirs.",
    "End each such item with (identity), (money) or (judgement), and a few words after it if that helps, such as (identity: only a code owner can approve).",
    '"Not checked" and "not sure" are not reasons: do that work now and drop the item.',
    "Print the corrected To do list only. If no item is left, add no closing line and stop.",
  ].join(" ");

/** The reason that sends the commander back to ask its To do list with AskUserQuestion. */
export const ASK_REASON = [
  "The user answers a To do list by clicking, so ask every item with AskUserQuestion now.",
  "Put up to four items in one call, and make more calls for the rest.",
  "Give each question its options with the recommended one first, labelled (Recommended).",
  "For an act only the user can take, offer Done, Explain further and Not yet.",
  "Do not ask again an item the user answered in their last message or in an earlier AskUserQuestion.",
  "Keep the To do list in the reply.",
].join(" ");

/** What the check knows about the session besides the reply. */
export interface Turn {
  /** The session is the roster's commander. */
  commander?: boolean;
  /** How many questions AskUserQuestion showed since the user's last message. */
  asked?: number;
}

/** Why a reply is sent back, or null when it may stop. */
export function problem(text: string, turn: Turn = {}): string | null {
  const reasons: string[] = [];
  const listMissing = needsToDo(text);
  if (listMissing) reasons.push(REASON);
  else {
    const missing = itemsWithoutReason(text);
    if (missing.length) reasons.push(whyReason(missing));
  }
  // Fewer questions than items means some item was not asked. A list still
  // to be added has its items asked too.
  const items = toDoItems(text).length;
  if (turn.commander && (listMissing || (turn.asked ?? 0) < items))
    reasons.push(ASK_REASON);
  return reasons.length ? reasons.join(" ") : null;
}

type Record_ = {
  type?: string;
  isMeta?: boolean;
  isSidechain?: boolean;
  message?: { content?: unknown };
};

/** Whether a transcript record is something the user typed, which ends the reply. */
function isTyped(record: Record_): boolean {
  if (record.type !== "user" || record.isMeta) return false;
  const content = record.message?.content;
  return typeof content === "string"
    ? content.trim() !== ""
    : Array.isArray(content) &&
        content.some((b) => b && (b as { type?: string }).type === "text");
}

/** The main thread's records after the last thing typed to the agent, oldest first. */
function sinceTyped(lines: readonly string[]): Record_[] {
  const records: Record_[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    let record: Record_;
    try {
      record = JSON.parse(lines[i]!);
    } catch {
      continue;
    }
    if (record.isSidechain) continue;
    if (isTyped(record)) break;
    records.unshift(record);
  }
  return records;
}

/** A run of the ask script's `ask` command, which puts a question to the operator through Atlas. */
const ASK_SCRIPT = /ask\.ts["']?\s+ask\b/;

/**
 * How many questions were put to the operator since the last thing typed to
 * the agent: by AskUserQuestion, or by the ask script, which keeps a
 * card-only client's question in that client's tools. Infinity when the
 * lines hold nothing typed, because the turn began before them and its
 * questions cannot be counted.
 */
export function askedSinceTyped(lines: readonly string[]): number {
  const records = sinceTyped(lines);
  if (records.length === lines.filter((line) => line.trim()).length)
    return Infinity;
  let count = 0;
  for (const record of records) {
    const content = record.message?.content;
    if (record.type !== "assistant" || !Array.isArray(content)) continue;
    for (const b of content) {
      const block = b as {
        type?: string;
        name?: string;
        input?: { questions?: unknown; command?: unknown };
      };
      if (block?.type !== "tool_use") continue;
      const command = block.input?.command;
      if (
        block.name === "Bash" &&
        typeof command === "string" &&
        ASK_SCRIPT.test(command)
      ) {
        count += Math.max(1, command.match(/--question\b/g)?.length ?? 0);
        continue;
      }
      if (block.name !== "AskUserQuestion") continue;
      const questions = block.input?.questions;
      count += Array.isArray(questions) ? Math.max(1, questions.length) : 1;
    }
  }
  return count;
}

/**
 * The text of the agent's last reply in transcript lines: its text blocks
 * after the last thing typed to it, joined. Tool results and meta records
 * are not typed text and do not end the reply.
 */
export function lastReply(lines: readonly string[]): string {
  const parts: string[] = [];
  for (const record of sinceTyped(lines)) {
    const content = record.message?.content;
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
    if (text.trim()) parts.push(text);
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
  session_id?: string;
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
 * again a few times before the stop is sent back. The same holds for a To
 * do list with an item that names no reason.
 */
export async function verdict(
  input: StopInput,
  env: Record<string, string | undefined>,
  retries = RETRIES,
  commander = false,
): Promise<{ decision: "block"; reason: string } | null> {
  if (!env.HC_TERMINAL_ID || env.CLOSING_CHECK === "off") return null;
  if (input.stop_hook_active) return null;
  // An AskUserQuestion is written to the transcript before the reply's last text.
  const askedNow = () => {
    // Without a transcript the commander's list is not sent back for this.
    if (!commander || !input.transcript_path) return Infinity;
    try {
      return askedSinceTyped(tailLines(input.transcript_path));
    } catch {
      return Infinity;
    }
  };
  if (typeof input.last_assistant_message === "string") {
    const reason = problem(input.last_assistant_message, {
      commander,
      asked: askedNow(),
    });
    return reason ? { decision: "block", reason } : null;
  }
  if (!input.transcript_path) return null;
  let previous: string | undefined;
  let turn: Turn = {};
  for (let attempt = 0; attempt <= retries.times; attempt++) {
    let reply: string;
    try {
      const lines = tailLines(input.transcript_path);
      reply = lastReply(lines);
      turn = { commander, asked: askedSinceTyped(lines) };
    } catch {
      return null;
    }
    if (problem(reply, turn) === null && reply === previous) return null;
    previous = reply;
    if (attempt < retries.times) await Bun.sleep(retries.waitMs);
  }
  const reason = previous === undefined ? null : problem(previous, turn);
  return reason ? { decision: "block", reason } : null;
}

/**
 * Whether the session is the commander of this machine's roster, by its
 * name in the session records. COMMANDER_ROSTER replaces
 * ~/.claude/commander.json, and CLAUDE_SESSIONS_DIR the session records,
 * which are otherwise in the account's folder (CLAUDE_CONFIG_DIR or ~/.claude).
 */
export function isCommanderSession(
  sessionId: string | undefined,
  env: Record<string, string | undefined>,
): boolean {
  const { commander, names } = rosterNames(
    env.COMMANDER_ROSTER ?? join(homedir(), ".claude", "commander.json"),
  );
  if (!commander || !sessionId) return false;
  const account = env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), ".claude");
  const session = sessionName(
    env.CLAUDE_SESSIONS_DIR ?? join(account, "sessions"),
    sessionId,
  );
  if (!session) return false;
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "-");
  // "Chief" and a second session "Chief-2" are the commander; "Chief-api"
  // and an unlisted "Chief-review" are not.
  const name = norm(session);
  const own = norm(commander);
  if (names.some((n) => n !== commander && norm(n) === name)) return false;
  if (name === own) return true;
  return name.startsWith(`${own}-`) && /^\d+$/.test(name.slice(own.length + 1));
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
 * Hand a reply that ends with a To do list to todo-tasks.ts, which closes
 * the session's earlier to-do tasks that the list no longer holds. It adds
 * no task. It runs on its own, so the stop does not wait for the task
 * database.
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
        at: new Date().toISOString(),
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
  const out = await verdict(
    input,
    process.env,
    RETRIES,
    isCommanderSession(
      input.session_id ?? process.env.CLAUDE_CODE_SESSION_ID,
      process.env,
    ),
  );
  if (out) console.log(JSON.stringify(out));
  else recordToDos(input);
}
