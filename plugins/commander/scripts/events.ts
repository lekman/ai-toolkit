#!/usr/bin/env bun
/**
 * events — tell Commander at once when a worker session asks a question or
 * ends a turn that waits on the operator, with no polling and no model.
 *
 * Usage:
 *   bun events.ts hook     PreToolUse on AskUserQuestion, UserPromptSubmit and Stop
 *   bun events.ts listen   on the hub: follow Herdr and message Commander
 *   bun events.ts alert --source S --title T --message M [--value N]
 *
 * hook    Starts a detached child with the hook's input and returns at once,
 *         so the session never waits. The input reaches the child through
 *         a file that is removed at once. The child applies the rules in
 *         events-logic.ts and writes the event as the `commander.event`
 *         label on the session's own Herdr terminal. Herdr carries the
 *         label to every machine that links to this one, so a machine that
 *         cannot reach the tasks server still reaches the hub. A session
 *         outside Herdr sends a waking event straight to the tasks server
 *         instead, when it can reach it.
 * listen  Runs on the hub, which links to every worker machine. It follows
 *         `hc events --json`, a stream, and for each new event of a kind
 *         that wakes Commander it sends one tasks-server message to
 *         Commander's address. Commander's inbox waiter wakes it. A waiting
 *         event with its To do text is also handed to todo-tasks.ts on the
 *         hub, which closes the session's earlier to-do tasks that the
 *         list no longer holds. It adds no task. When the
 *         stream ends, it starts again after a pause.
 * alert   For a script such as a watchdog. It sends the alert the first
 *         time, then again only when the first number in the message moves
 *         by the set share, or after the set interval. Prints what it did.
 *
 * Settings: <account folder>/commander/events.json, see EventsConfig. Set
 * "payload": "kind" on a machine whose question and reply text must stay on
 * it: its events then carry the kind, the session, the place, the handoff
 * ids and the item count only. A client listed as card-only in ask.json
 * gets the same treatment on every machine.
 *
 * Every event becomes one record in
 * <account folder>/commander/decisions/events.jsonl, in the decision log's
 * shape: the worker records what it wrote, and the hub records what it
 * sent. Records hold no question or reply text.
 *
 * Environment: COMMANDER_EVENTS=off turns it off. Exit code: always 0 for
 * hook and alert; every failure goes to a record's outcome.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";

import { address, isCardOnly } from "./ask-logic.ts";
import {
  callTool,
  configDir,
  readJson,
  sessionContext,
  sessionRecord,
  shortHost,
  tasksEndpoint,
} from "./ask.system.ts";
import { replyOf, type StopInput } from "./closing.ts";
import {
  alertGoes,
  alertKey,
  type AlertState,
  DEFAULTS,
  draftKey,
  eventRecord,
  type EventsConfig,
  firstNumber,
  LABEL,
  labelValue,
  messageText,
  promptVerdict,
  questionVerdict,
  type SeenEvent,
  seenEvent,
  stopVerdict,
  toEvent,
  type Verdict,
  WAKES,
  type WorkerEvent,
} from "./events-logic.ts";
import { rosterMatch, rosterNames } from "./roster.ts";

const home = () => join(configDir(), "commander");

/** An event older than this, seen when the stream starts, is recorded and not sent. */
export const MAX_AGE_MS = 60 * 60 * 1000;

/** This machine's settings, or none. */
export function readConfig(): EventsConfig {
  return readJson<EventsConfig>(join(home(), "events.json")) ?? {};
}

function readState<T>(name: string): Record<string, T> {
  return readJson<Record<string, T>>(join(home(), "events", name)) ?? {};
}

function writeState(name: string, value: Record<string, unknown>): void {
  const path = join(home(), "events", name);
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value));
  renameSync(temp, path);
}

/** Keep the newest entries only, so a state file stays small. */
function newest<T>(
  map: Record<string, T>,
  order: (value: T) => string,
  keep = 1000,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(map)
      .sort((a, b) => order(a[1]).localeCompare(order(b[1])))
      .slice(-keep),
  );
}

function record(line: object): void {
  try {
    const file = join(home(), "decisions", "events.jsonl");
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(line)}\n`);
  } catch {
    // Nothing else reads this file.
  }
}

/** The hc command: on the path, or where its installer puts it. */
function hcBinary(): string {
  const local = join(homedir(), ".local", "bin", "hc");
  return existsSync(local) ? local : "hc";
}

/** Herdr's turn count for a terminal, or undefined. */
function herdrTurn(terminal: string): number | undefined {
  const out = spawnSync(hcBinary(), ["get", terminal, "--json"], {
    encoding: "utf8",
    timeout: 3000,
  });
  try {
    const turn = (JSON.parse(out.stdout) as { turn?: unknown }).turn;
    return typeof turn === "number" ? turn : undefined;
  } catch {
    return undefined;
  }
}

/** Write the event as the terminal's label. Returns the outcome in a few words. */
function writeLabel(
  terminal: string,
  event: WorkerEvent,
): { ok: boolean; outcome: string } {
  const out = spawnSync(
    hcBinary(),
    ["label", terminal, `${LABEL}=${labelValue(event)}`],
    { encoding: "utf8", timeout: 3000 },
  );
  return out.status === 0
    ? { ok: true, outcome: "written to the Herdr label" }
    : {
        ok: false,
        outcome: `label not written: ${(out.stderr || out.error?.message || "hc failed").slice(0, 120)}`,
      };
}

/** Send one message to Commander through the tasks server. */
async function send(
  text: string,
  by: string,
  clientId: null | string,
  config: EventsConfig,
): Promise<{ ok: boolean; outcome: string }> {
  const tasks = tasksEndpoint();
  if (!tasks) return { ok: false, outcome: "not sent: no tasks server" };
  if (!clientId) return { ok: false, outcome: "not sent: no client id" };
  try {
    await callTool(tasks, "message_send", {
      by,
      clientId,
      text,
      to: config.to ?? DEFAULTS.to,
    });
    return { ok: true, outcome: "sent to Commander" };
  } catch (error) {
    return {
      ok: false,
      outcome: `not sent: ${(error as Error).message.slice(0, 120)}`,
    };
  }
}

/** The reply a stop ends with, read again until two reads agree. */
async function stableReply(input: StopInput): Promise<string> {
  if (typeof input.last_assistant_message === "string")
    return input.last_assistant_message;
  let previous = replyOf(input);
  for (let i = 0; i < 8; i++) {
    await Bun.sleep(250);
    const next = replyOf(input);
    if (next === previous) return next;
    previous = next;
  }
  return previous;
}

/** Decide and write one hook call's event. */
export async function handle(input: Record<string, unknown>): Promise<void> {
  const config = readConfig();
  const sessionId =
    typeof input.session_id === "string" ? input.session_id : "";
  const cwd = typeof input.cwd === "string" ? input.cwd : process.cwd();
  let verdict: Verdict;
  if (
    input.hook_event_name === "PreToolUse" &&
    input.tool_name === "AskUserQuestion"
  )
    verdict = questionVerdict(input.tool_input);
  else if (input.hook_event_name === "UserPromptSubmit")
    verdict = promptVerdict();
  else if (input.hook_event_name === "Stop")
    verdict = stopVerdict(
      await stableReply(input as StopInput),
      config.handoffPattern ?? DEFAULTS.handoffPattern,
    );
  else return;

  const named = sessionRecord(sessionId);
  const context = sessionContext(sessionId, cwd, named);
  const session =
    named?.name && named.nameSource !== "auto"
      ? named.name
      : (context.addresses[0] ?? sessionId);
  const terminal = process.env.HC_TERMINAL_ID ?? "";
  const project = basename(cwd);
  const fields = { hookEvent: verdict.hookEvent, project, rule: verdict.rule };

  // The same event is written once: a stop sent back by another hook ends
  // again with the same reply.
  const slot = `${session}\u0000${terminal}`;
  const key = draftKey(verdict.draft, session);
  const last = readState<{ at: string; key: string }>("last.json");
  const event = toEvent(
    verdict.draft,
    {
      machine: config.machine ?? shortHost(),
      session,
      terminal,
      turn: terminal ? herdrTurn(terminal) : undefined,
    },
    {
      cardOnly: isCardOnly(context),
      mode: config.payload ?? DEFAULTS.payload,
      now: new Date(),
    },
  );
  if (last[slot]?.key === key) {
    record(
      eventRecord(
        event,
        { ...fields, outcome: "repeat, not written" },
        new Date(),
      ),
    );
    return;
  }

  const result = terminal
    ? writeLabel(terminal, event)
    : WAKES.includes(event.kind)
      ? await send(
          messageText(event),
          context.addresses[0] ?? "worker",
          config.clientId ?? context.clientId ?? null,
          config,
        )
      : { ok: true, outcome: "logged, wakes nobody" };
  // Only an event that went out counts, so a failed one is tried again at
  // the next hook call with the same content.
  if (result.ok)
    writeState(
      "last.json",
      newest({ ...last, [slot]: { at: event.at, key } }, (v) => v.at, 200),
    );
  record(
    eventRecord(event, { ...fields, outcome: result.outcome }, new Date()),
  );
}

/** Hand a waiting event's To do list to todo-tasks.ts on this machine. */
function recordToDos(event: SeenEvent): void {
  if (event.kind !== "waiting" || !event.payload) return;
  try {
    const child = spawn(
      process.execPath,
      [join(import.meta.dir, "todo-tasks.ts")],
      { detached: true, stdio: ["pipe", "ignore", "ignore"] },
    );
    child.stdin?.end(
      JSON.stringify({
        at: event.at,
        handoffs: event.handoffs,
        reply: event.payload,
        session: event.session,
      }),
    );
    child.unref();
  } catch {
    // The items still stand in the session's reply.
  }
}

/** An event the hub could not send yet, and when it last tried. */
interface Pending {
  event: SeenEvent;
  tried: string;
}

/** How long the hub waits before it tries a failed send again. */
export const RETRY_MS = 60 * 1000;

function markSeen(id: string, now: Date): void {
  writeState(
    "seen.json",
    newest(
      { ...readState<string>("seen.json"), [id]: now.toISOString() },
      (v) => v,
    ),
  );
}

/** Whether a session is the commander of this machine's roster. COMMANDER_ROSTER replaces ~/.claude/commander.json. */
function isRosterCommander(session: string): boolean {
  const { commander, names } = rosterNames(
    process.env.COMMANDER_ROSTER ??
      join(homedir(), ".claude", "commander.json"),
  );
  if (!commander) return false;
  // The longest roster name the session falls under: "Chief-api" is the
  // agent of that name, and "Chief-2" is a second session of the commander.
  const best = names
    .filter((name) => rosterMatch(session, [name]) !== null)
    .sort((a, b) => b.length - a.length)[0];
  return best === commander;
}

/** Hand a waiting event's To do list over once, whatever happens to the send. */
function recordToDosOnce(event: SeenEvent, now: Date): void {
  const handed = readState<string>("todo.json");
  if (handed[event.id] || event.kind !== "waiting" || !event.payload) return;
  writeState(
    "todo.json",
    newest({ ...handed, [event.id]: now.toISOString() }, (v) => v),
  );
  recordToDos(event);
}

/**
 * Act on one event the hub sees. Returns whether it was new. An event is
 * seen once it is sent, or once it is one that is never sent. A failed send
 * stays pending, and `retryPending` tries it again.
 */
export async function onSeen(
  event: SeenEvent,
  config: EventsConfig,
  now = new Date(),
): Promise<boolean> {
  if (readState<string>("seen.json")[event.id]) return false;
  const pending = readState<Pending>("pending.json");
  const fields = {
    hookEvent: (event.kind === "question"
      ? "question"
      : event.kind === "resumed"
        ? "prompt"
        : "stop") as "prompt" | "question" | "stop",
    project: event.where || event.address,
    rule: "hub-relay",
  };
  if (!WAKES.includes(event.kind)) {
    markSeen(event.id, now);
    record(
      eventRecord(event, { ...fields, outcome: "seen, wakes nobody" }, now),
    );
    return true;
  }
  // Herdr's opening snapshot repeats old labels; an old event is not news,
  // unless it is one the hub failed to send.
  if (!pending[event.id] && now.getTime() - Date.parse(event.at) > MAX_AGE_MS) {
    markSeen(event.id, now);
    record(
      eventRecord(event, { ...fields, outcome: "seen, too old to send" }, now),
    );
    return true;
  }
  recordToDosOnce(event, now);
  // The commander's own turns do not wake the commander. Its To do list is
  // still recorded above.
  if (
    address(event.session) === address(config.to ?? DEFAULTS.to) ||
    isRosterCommander(event.session)
  ) {
    markSeen(event.id, now);
    if (pending[event.id]) {
      delete pending[event.id];
      writeState("pending.json", pending);
    }
    record(
      eventRecord(
        event,
        { ...fields, outcome: "seen, from the commander itself" },
        now,
      ),
    );
    return true;
  }
  const result = await send(
    messageText(event),
    address(event.session) ?? "worker",
    config.clientId ?? null,
    config,
  );
  const left = readState<Pending>("pending.json");
  if (result.ok) {
    markSeen(event.id, now);
    delete left[event.id];
  } else left[event.id] = { event, tried: now.toISOString() };
  writeState("pending.json", left);
  record(eventRecord(event, { ...fields, outcome: result.outcome }, now));
  return true;
}

/**
 * Try the failed sends again, each at most once a minute. The listener
 * calls it after each line of Herdr's stream, so it adds no timer.
 */
export async function retryPending(
  config: EventsConfig,
  now = new Date(),
): Promise<void> {
  for (const item of Object.values(readState<Pending>("pending.json")))
    if (now.getTime() - Date.parse(item.tried) >= RETRY_MS)
      await onSeen(item.event, config, now);
}

/** Herdr's opening snapshot as labels events, one per terminal. */
export function snapshotLines(line: string): string[] {
  try {
    const snapshot = JSON.parse(line) as {
      terminals?: { address?: string; labels?: Record<string, string> }[];
    };
    return (snapshot.terminals ?? []).map((t) =>
      JSON.stringify({
        params: {
          data: { labels: t.labels ?? {} },
          terminal: t.address,
          type: "labels",
        },
      }),
    );
  } catch {
    return [];
  }
}

/** Follow Herdr's event stream until it ends. */
async function followOnce(config: EventsConfig): Promise<void> {
  const child = spawn(hcBinary(), ["events", "--json"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const lines = createInterface({ input: child.stdout });
  for await (const line of lines) {
    const candidates = line.includes('"terminals"')
      ? snapshotLines(line)
      : [line];
    for (const candidate of candidates) {
      const event = seenEvent(candidate);
      if (event) await onSeen(event, config);
    }
    await retryPending(config);
  }
}

function option(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** Send an alert unless it repeats. Returns what happened. */
export async function alert(
  source: string,
  title: string,
  message: string,
  value: null | number,
  now = new Date(),
): Promise<string> {
  const config = readConfig();
  const key = alertKey(source, title, message);
  const states = readState<AlertState>("alerts.json");
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const decision = alertGoes(states[key], value, nowSeconds, {
    change: config.alertChange ?? DEFAULTS.alertChange,
    intervalSeconds:
      config.alertIntervalSeconds ?? DEFAULTS.alertIntervalSeconds,
  });
  const event: WorkerEvent = {
    at: now.toISOString(),
    handoffs: [],
    id: `${now.getTime().toString(36)}-${key.slice(0, 8)}`,
    kind: "alert",
    machine: config.machine ?? shortHost(),
    payload:
      (config.payload ?? DEFAULTS.payload) === "kind"
        ? ""
        : `${title}: ${message}`,
    session: source,
    terminal: "",
    v: 1,
  };
  const fields = {
    hookEvent: "alert" as const,
    project: source,
    rule: decision.rule,
  };
  if (!decision.go) {
    record(eventRecord(event, { ...fields, outcome: "repeat, not sent" }, now));
    return "skipped: repeat";
  }
  const result = await send(
    messageText(event),
    address(source) ?? "alert",
    config.clientId ?? null,
    config,
  );
  if (result.ok)
    writeState("alerts.json", {
      ...readState<AlertState>("alerts.json"),
      [key]: { at: nowSeconds, value },
    });
  record(eventRecord(event, { ...fields, outcome: result.outcome }, now));
  return result.outcome;
}

/**
 * Start a detached child that runs `script run` with `input` on its
 * standard input, and return at once. The input goes through a file that
 * only this user can read, and the file is removed here: the child keeps
 * it open. A pipe would be closed when this process exits, before the
 * child has read it, and the child would then read nothing.
 */
export function handOver(input: string, script: string): void {
  const folder = mkdtempSync(join(tmpdir(), "commander-event-"));
  try {
    const file = join(folder, "input.json");
    writeFileSync(file, input, { mode: 0o600 });
    const descriptor = openSync(file, "r");
    try {
      spawn(process.execPath, [script, "run"], {
        detached: true,
        stdio: [descriptor, "ignore", "ignore"],
      }).unref();
    } finally {
      closeSync(descriptor);
    }
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}

if (import.meta.main) {
  const [command, ...argv] = process.argv.slice(2);
  if (process.env.COMMANDER_EVENTS === "off") process.exit(0);
  if (command === "hook") {
    try {
      handOver(await Bun.stdin.text(), import.meta.path);
    } catch {
      // An event that is not written never stops the session.
    }
    process.exit(0);
  }
  if (command === "run") {
    try {
      await handle(
        JSON.parse(await Bun.stdin.text()) as Record<string, unknown>,
      );
    } catch (error) {
      record({
        at: new Date().toISOString(),
        failed: (error as Error).message,
      });
    }
    process.exit(0);
  }
  if (command === "listen") {
    const config = readConfig();
    for (;;) {
      try {
        await followOnce(config);
      } catch (error) {
        record({
          at: new Date().toISOString(),
          failed: `listen: ${(error as Error).message}`,
        });
      }
      // The stream ended: Herdr restarted or a link dropped. Start again.
      await Bun.sleep(5000);
    }
  }
  if (command === "alert") {
    const message = option(argv, "--message") ?? "";
    const given = option(argv, "--value");
    const value =
      given !== undefined && given !== ""
        ? Number(given)
        : firstNumber(message);
    try {
      console.log(
        await alert(
          option(argv, "--source") ?? "alert",
          option(argv, "--title") ?? "",
          message,
          value !== null && Number.isFinite(value) ? value : null,
        ),
      );
    } catch (error) {
      console.log(`not sent: ${(error as Error).message}`);
    }
    process.exit(0);
  }
  console.error(
    "usage: bun events.ts hook | listen | alert --source S --title T --message M [--value N]",
  );
  process.exit(command ? 2 : 0);
}
