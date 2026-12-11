#!/usr/bin/env bun
/**
 * deliver — hooks that bring messages for this session from the tasks
 * server into the session: answers to its questions from Atlas, and
 * messages from other agents on any machine or Claude account.
 *
 * - `SessionStart` and `UserPromptSubmit` add new messages as context.
 * - `Stop` blocks the stop with new messages as its reason, so the agent
 *   reads them and goes on. It does nothing when the session is already
 *   continuing because of a stop hook (`stop_hook_active`).
 * - `deliver.ts watch`, run on `Stop` with `asyncRewake`, waits in the
 *   background while the session is idle. It polls the inbox every 30
 *   seconds and, when a message arrives, prints it to stderr and exits 2,
 *   which wakes the session. One watcher per session: a newer one takes
 *   over, and a watcher stops when its session's record is gone or its
 *   time is up.
 *
 * The same events deliver numbered instructions from a folder, when
 * `ask.json` names one for the session (see `instructions.system.ts`). This
 * needs no tasks server.
 *
 * Each message is shown once: its id goes into the session's shown list
 * before it is printed, and it is marked delivered on the tasks server, so
 * Atlas can move the question to delivered. Every path fails open: no tasks
 * server, or one that does not answer, means no messages this time.
 *
 * Environment: see `ask.system.ts`; ASK_WATCH=off turns the watcher off;
 * ASK_WATCH_SECONDS (default 3300) and ASK_WATCH_INTERVAL_SECONDS (default
 * 30), for tests.
 */
import {
  deliveryOutput,
  type InboxMessage,
  messagesText,
  unseen,
  watchGoesOn,
  watchOn,
} from "./ask-logic.ts";
import {
  addSeen,
  callTool,
  claimWatch,
  type Endpoint,
  hookInput,
  readInbox,
  readSeen,
  sessionAlive,
  sessionContext,
  tasksEndpoint,
  watchOwner,
} from "./ask.system.ts";
import { instructionsOf } from "./instructions.system.ts";

/** New messages for the session, recorded as shown and marked delivered. */
async function take(
  tasks: Endpoint,
  sessionId: string,
  addresses: string[],
): Promise<InboxMessage[]> {
  const fresh = unseen(await readInbox(tasks, addresses), readSeen(sessionId));
  if (!fresh.length) return [];
  const ids = fresh.map((message) => message.id);
  addSeen(sessionId, ids);
  try {
    await callTool(tasks, "message_delivered", { by: addresses[0], ids });
  } catch {
    // Shown is what matters to the session; Atlas sees delivery on a later mark.
  }
  return fresh;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** What `get` gives, or null when it fails: one source's failure never stops the other. */
async function orNull<T>(get: () => Promise<T> | T): Promise<null | T> {
  try {
    return await get();
  } catch {
    return null;
  }
}

if (import.meta.main) {
  const input = await hookInput();
  if (!input) process.exit(0);
  const sessionId = String(input.session_id ?? "");
  const event = String(input.hook_event_name ?? "");
  if (!sessionId) process.exit(0);
  const tasks = tasksEndpoint();
  const context = sessionContext(sessionId, String(input.cwd ?? process.cwd()));
  const { addresses } = context;
  const instructions = await orNull(() => instructionsOf(context));
  if (!tasks && !instructions) process.exit(0);

  /** New messages as the agent reads them, or null. */
  const messages = async (): Promise<null | string> => {
    const fresh = tasks ? await take(tasks, sessionId, addresses) : [];
    return fresh.length ? messagesText(fresh, addresses[0]!) : null;
  };
  /**
   * What both sources have to say, or an empty text. The folder is read
   * last, so its notice is recorded only when the text is about to be shown
   * and not before a slow tasks server has answered.
   */
  const gather = async (read: () => null | string | undefined) => {
    const inbox = await orNull(messages);
    return [await orNull(read), inbox].filter(Boolean).join("\n\n");
  };

  if (process.argv[2] === "watch") {
    if (!watchOn(process.env, context.config)) process.exit(0);
    claimWatch(sessionId, process.pid);
    const seconds = Number(process.env.ASK_WATCH_SECONDS) || 3300;
    const interval = Number(process.env.ASK_WATCH_INTERVAL_SECONDS) || 30;
    const deadline = Date.now() + seconds * 1000;
    await orNull(() => instructions?.watching(deadline));
    for (;;) {
      await sleep(interval * 1000);
      const goesOn = watchGoesOn({
        deadline,
        myPid: process.pid,
        now: Date.now(),
        ownerPid: watchOwner(sessionId),
        sessionAlive: sessionAlive(sessionId),
      });
      if (!goesOn) process.exit(0);
      const text = await gather(() => instructions?.onPoll());
      if (text) {
        console.error(text);
        process.exit(2);
      }
    }
  }

  if (!["SessionStart", "Stop", "UserPromptSubmit"].includes(event))
    process.exit(0);
  if (event === "Stop" && input.stop_hook_active === true) process.exit(0);
  const text = await gather(() => instructions?.onEvent(event));
  if (!text) process.exit(0);
  const output = deliveryOutput(event, text);
  if (output) console.log(JSON.stringify(output));
}
