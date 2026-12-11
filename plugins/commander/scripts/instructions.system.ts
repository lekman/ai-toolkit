/**
 * instructions.system — the files behind `instructions-logic.ts`.
 *
 * In the instructions folder, each file has one writer:
 * - `instructions.jsonl`: the supervisor. One entry a line, with its number in `n`.
 * - `agent.json`: the agent. Its highest entry read, in `read_to`.
 * - `delivery.json`: these hooks. What was last delivered, so that a
 *   supervisor who only sees the folder can tell that delivery works.
 *
 * The notice that paces reminders stays on this machine, in the inbox state
 * folder.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import type { AskContext } from "./ask-logic.ts";

import { readJson, readNotice, writeNotice } from "./ask.system.ts";
import {
  blocksStop,
  folderFor,
  instructionsText,
  standing,
  told,
  wakeDue,
} from "./instructions-logic.ts";

/** Delivery from one session's instructions folder. */
export interface Instructions {
  /** What a hook event shows, or null. */
  onEvent(event: string): null | string;
  /** What wakes the idle session, or null. */
  onPoll(): null | string;
  /** Records in the folder that the watcher runs until then. */
  watching(until: number): void;
}

/** The session's instructions folder, or null when its `ask.json` names none. */
export function instructionsOf(
  context: Pick<AskContext, "addresses" | "config" | "sessionId">,
): Instructions | null {
  const named = folderFor(context.config, context.addresses);
  if (!named) return null;
  const folder = named.replace(/^~(?=\/)/, homedir());
  const { sessionId } = context;
  const look = () =>
    standing(
      read(join(folder, "instructions.jsonl")),
      read(join(folder, "agent.json")),
    );
  const tell = (
    now: ReturnType<typeof look>,
    how: "block" | "context" | "wake",
  ) => {
    const notice = told(readNotice(sessionId), now.top, Date.now(), how);
    writeNotice(sessionId, notice);
    return instructionsText(now, folder);
  };
  const report = (event: string, watchingUntil?: number) => {
    const now = look();
    const path = join(folder, "delivery.json");
    const until = watchingUntil
      ? new Date(watchingUntil).toISOString()
      : (readJson<{ watching_until?: null | string }>(path)?.watching_until ??
        null);
    const text = JSON.stringify(
      {
        at: new Date().toISOString(),
        error: now.error,
        event,
        read_to: now.readTo,
        session: context.addresses[0],
        top: now.top,
        unread: now.unread,
        wakes: readNotice(sessionId)?.wakes ?? 0,
        watching_until: until,
      },
      null,
      2,
    );
    const temporary = `${path}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, `${text}\n`);
      renameSync(temporary, path);
    } catch {
      // No folder, or a read-only one: delivery still goes on.
    }
  };

  return {
    onEvent(event) {
      const now = look();
      const due =
        event === "Stop"
          ? blocksStop(now, readNotice(sessionId))
          : now.unread.length > 0;
      const text = due
        ? tell(now, event === "Stop" ? "block" : "context")
        : null;
      report(event);
      return text;
    },
    onPoll() {
      const now = look();
      if (!wakeDue(now, readNotice(sessionId), Date.now())) return null;
      const text = tell(now, "wake");
      report("wake");
      return text;
    },
    watching(until) {
      report("watch", until);
    },
  };
}

function read(path: string): null | string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
