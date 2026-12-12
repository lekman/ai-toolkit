/**
 * events-logic — the rules that turn a worker's hook call into one event,
 * and an event seen on the hub into a message for Commander. No model and
 * no I/O.
 *
 * A worker writes each event as the `commander.event` label on its own
 * Herdr terminal. Herdr carries labels to every machine that links to it,
 * so the event reaches the hub without a network call from the worker. On
 * the hub, `events.ts listen` follows Herdr's event stream and sends
 * Commander a message for the kinds that wake it.
 *
 * A question always wakes Commander. A stop wakes it only when the reply
 * ends with a To do list or names a handoff id. A stop with neither is
 * "idle", and a new prompt is "resumed": both are written, so a display can
 * clear a waiting state, and wake nobody. An alert from a script wakes
 * Commander once, then again only when its value moves by a set share or
 * after a set interval.
 */
import { createHash } from "node:crypto";

import { hasToDo } from "./closing.ts";

/** What an event says about the session. */
export type EventKind =
  "alert" | "blocked" | "done" | "idle" | "question" | "resumed" | "waiting";

/** Every kind, for checking a label read from Herdr. */
export const KINDS: readonly EventKind[] = [
  "alert",
  "blocked",
  "done",
  "idle",
  "question",
  "resumed",
  "waiting",
];

/** The kinds that wake Commander. */
export const WAKES: readonly EventKind[] = [
  "blocked",
  "done",
  "question",
  "waiting",
];

/** How much text an event carries: everything, or the kind only. */
export type PayloadMode = "full" | "kind";

/** One event, as a worker writes it. */
export interface WorkerEvent {
  at: string;
  handoffs: string[];
  /** Unique for each event, so a later one replaces an earlier one. */
  id: string;
  /** The number of To do items, for a waiting event. */
  items?: number;
  kind: EventKind;
  machine: string;
  /** The question with its options, or the To do list. Left out in "kind" mode and for a card-only client. */
  payload?: string;
  session: string;
  terminal: string;
  /** Herdr's turn count for the terminal, when known. */
  turn?: number;
  v: 1;
}

/** The parts of an event the rules decide. */
export interface Draft {
  handoffs: string[];
  items?: number;
  kind: EventKind;
  payload: string;
}

/** What the rules decided for one hook call. */
export interface Verdict {
  draft: Draft;
  /** The decision log's `event` field. */
  hookEvent: "alert" | "prompt" | "question" | "stop";
  /** The rule that decided, by name. */
  rule: string;
}

/** The per-machine settings in `events.json`. */
export interface EventsConfig {
  /** A share of change in an alert's value that counts as material. */
  alertChange?: number;
  /** Seconds after which an alert repeats even when its value holds. */
  alertIntervalSeconds?: number;
  /** The client id the tasks server files a message under. */
  clientId?: string;
  /** A regular expression for a handoff id. */
  handoffPattern?: string;
  /** The machine's name as Herdr and Commander know it. */
  machine?: string;
  /** "full" (default) or "kind". */
  payload?: PayloadMode;
  /** Commander's address on the tasks server. */
  to?: string;
}

/** The defaults the rules use when `events.json` leaves a value out. */
export const DEFAULTS = {
  alertChange: 0.2,
  alertIntervalSeconds: 6 * 60 * 60,
  handoffPattern: "\\bH-\\d{4}-\\d+\\b",
  payload: "full" as PayloadMode,
  to: "commander",
};

/** The Herdr label that holds a terminal's latest event. */
export const LABEL = "commander.event";

/** The most characters a label value holds. */
export const LABEL_LIMIT = 3500;

/** The first line of every message to Commander, so a script can tell an event from prose. */
export const HEADER = "[commander-event]";

/** The handoff ids a text names, in order, each once. */
export function handoffIds(text: string, pattern: string): string[] {
  let re: RegExp;
  try {
    re = new RegExp(pattern, "g");
  } catch {
    re = new RegExp(DEFAULTS.handoffPattern, "g");
  }
  return [...new Set(text.match(re) ?? [])];
}

const plain = (line: string) =>
  line
    .replace(/^\s*#{1,6}\s*/, "")
    .replace(/\*\*|__|[*_`]/g, "")
    .trim();

/** The To do list a reply ends with: its heading and the lines under it. */
export function toDoList(reply: string): string {
  if (!hasToDo(reply)) return "";
  const lines = reply.trimEnd().split("\n");
  let start = -1;
  lines.forEach((line, i) => {
    if (/^to do\s*(?::.*)?$/i.test(plain(line))) start = i;
  });
  return start < 0 ? "" : lines.slice(start).join("\n").trim();
}

/** The number of items in a To do list: its numbered or bulleted lines. */
export function itemCount(list: string): number {
  return list.split("\n").filter((line) => /^(?:\d+[.)]|[-*•])\s+\S/.test(line))
    .length;
}

/** The question tool's input as plain text: each question with its options. */
export function questionText(toolInput: unknown): string {
  const questions = (toolInput as null | { questions?: unknown })?.questions;
  if (!Array.isArray(questions)) return "";
  return questions
    .map((q) => {
      const item = q as {
        options?: { description?: string; label?: string }[];
        question?: string;
      };
      const options = (item.options ?? [])
        .map(
          (o) =>
            `  - ${o.label ?? ""}${o.description ? `: ${o.description}` : ""}`,
        )
        .join("\n");
      return `${item.question ?? ""}${options ? `\n${options}` : ""}`;
    })
    .join("\n\n");
}

/** The verdict for a question: it always wakes Commander. */
export function questionVerdict(toolInput: unknown): Verdict {
  return {
    draft: { handoffs: [], kind: "question", payload: questionText(toolInput) },
    hookEvent: "question",
    rule: "question-always",
  };
}

/** The verdict for a new prompt: the session works again. */
export function promptVerdict(): Verdict {
  return {
    draft: { handoffs: [], kind: "resumed", payload: "" },
    hookEvent: "prompt",
    rule: "prompt-resumes",
  };
}

/** The last paragraph of a reply, at most 1000 characters. */
function tail(reply: string): string {
  const paragraphs = reply.trim().split(/\n[ \t]*\n/);
  return (paragraphs.at(-1) ?? "").slice(-1000);
}

/**
 * The verdict for a stop. A reply that names a handoff id and says BLOCKED
 * is blocked. A reply that ends with a To do list waits on the operator. A
 * reply that names a handoff id otherwise answers it. Anything else is idle.
 */
export function stopVerdict(reply: string, pattern: string): Verdict {
  const handoffs = handoffIds(reply, pattern);
  const toDo = toDoList(reply);
  const items = toDo ? itemCount(toDo) : undefined;
  if (handoffs.length > 0 && /\bBLOCKED\b/.test(reply))
    return {
      draft: { handoffs, items, kind: "blocked", payload: toDo || tail(reply) },
      hookEvent: "stop",
      rule: "handoff-blocked",
    };
  if (toDo)
    return {
      draft: { handoffs, items, kind: "waiting", payload: toDo },
      hookEvent: "stop",
      rule: "todo-waits",
    };
  if (handoffs.length > 0)
    return {
      draft: { handoffs, kind: "done", payload: tail(reply) },
      hookEvent: "stop",
      rule: "handoff-answered",
    };
  return {
    draft: { handoffs, kind: "idle", payload: "" },
    hookEvent: "stop",
    rule: "no-todo-no-handoff",
  };
}

/** The key that makes the same event count once, whatever its id and time. */
export function draftKey(draft: Draft, session: string): string {
  return createHash("sha256")
    .update(
      [draft.kind, session, draft.handoffs.join(","), draft.payload].join(
        "\u0000",
      ),
    )
    .digest("hex")
    .slice(0, 24);
}

/**
 * The event a worker writes. In "kind" mode, and for a client whose
 * questions leave as a card only, the event carries no text: a waiting
 * event still carries its item count.
 */
export function toEvent(
  draft: Draft,
  place: { machine: string; session: string; terminal: string; turn?: number },
  options: { cardOnly: boolean; mode: PayloadMode; now: Date },
): WorkerEvent {
  const withText = options.mode === "full" && !options.cardOnly;
  const event: WorkerEvent = {
    at: options.now.toISOString(),
    handoffs: draft.handoffs,
    id: `${options.now.getTime().toString(36)}-${draftKey(draft, place.session).slice(0, 8)}`,
    kind: draft.kind,
    machine: place.machine,
    session: place.session,
    terminal: place.terminal,
    v: 1,
  };
  if (place.turn !== undefined) event.turn = place.turn;
  if (draft.items !== undefined) event.items = draft.items;
  if (withText && draft.payload) event.payload = draft.payload;
  return event;
}

/** The label value for an event, cut so it fits. */
export function labelValue(event: WorkerEvent): string {
  const full = JSON.stringify(event);
  if (full.length <= LABEL_LIMIT) return full;
  const room = LABEL_LIMIT - (full.length - (event.payload ?? "").length) - 20;
  return JSON.stringify({
    ...event,
    payload: `${(event.payload ?? "").slice(0, Math.max(0, room))}…`,
  });
}

/** An event as the hub sees it: the worker's event plus where Herdr says it runs. */
export interface SeenEvent extends WorkerEvent {
  /** Herdr's address, such as `laptop/t2`. */
  address: string;
  space: string;
  tab: string;
  /** Herdr's name for the place, such as `Acme / 1`. */
  where: string;
}

/** Whether a parsed label value is an event this version can read. */
export function isWorkerEvent(value: unknown): value is WorkerEvent {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const event = value as Record<string, unknown>;
  return (
    event.v === 1 &&
    typeof event.id === "string" &&
    event.id !== "" &&
    typeof event.at === "string" &&
    typeof event.kind === "string" &&
    KINDS.includes(event.kind as EventKind) &&
    typeof event.machine === "string" &&
    typeof event.session === "string" &&
    typeof event.terminal === "string" &&
    Array.isArray(event.handoffs) &&
    event.handoffs.every((h) => typeof h === "string")
  );
}

/**
 * The event in one line of `hc events --json`, or null. A labels change
 * carries every label of the terminal, so the event and the terminal's
 * space and tab come together.
 */
export function seenEvent(line: string): null | SeenEvent {
  let message: {
    params?: {
      data?: { labels?: Record<string, string> };
      terminal?: string;
      type?: string;
    };
  };
  try {
    message = JSON.parse(line);
  } catch {
    return null;
  }
  const params = message.params;
  if (params?.type !== "labels" || !params.terminal) return null;
  const labels = params.data?.labels ?? {};
  const raw = labels[LABEL];
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isWorkerEvent(parsed)) return null;
  const event = parsed;
  return {
    ...event,
    address: params.terminal,
    space: labels["herdr.space"] ?? "",
    tab: labels["herdr.tab"] ?? "",
    where: labels.where ?? "",
  };
}

/** The message text for Commander: a header line with the event as JSON, a summary, and any text. */
export function messageText(event: SeenEvent | WorkerEvent): string {
  const { payload, ...head } = event;
  const where = `${event.session} on ${event.machine}${"address" in event ? ` (${event.address})` : ""}`;
  const summary: Record<EventKind, string> = {
    alert: `Alert from ${where}.`,
    blocked: `${where} is blocked${event.handoffs.length ? ` on ${event.handoffs.join(", ")}` : ""}.`,
    done: `${where} answered ${event.handoffs.join(", ")}.`,
    idle: `${where} ended a turn without asking.`,
    question: `${where} asks a question.`,
    resumed: `${where} took a new prompt.`,
    waiting: `${where} waits on the operator${event.items ? ` with ${event.items} To do item${event.items === 1 ? "" : "s"}` : ""}.`,
  };
  const text = `${HEADER} ${JSON.stringify(head)}\n${summary[event.kind]}`;
  return (payload ? `${text}\n\n${payload}` : text).slice(0, 3900);
}

/** What the alert state keeps for one alert. */
export interface AlertState {
  at: number;
  value: null | number;
}

/** The first number in a text, such as 10.5 in "holds 10.5 GB". */
export function firstNumber(text: string): null | number {
  const found = /-?\d+(?:\.\d+)?/.exec(text);
  return found ? Number(found[0]) : null;
}

/** An alert's key: its source, title and text with every number blanked. */
export function alertKey(
  source: string,
  title: string,
  message: string,
): string {
  return createHash("sha256")
    .update(
      [source, title, message.replace(/\d+(?:\.\d+)?/g, "#")].join("\u0000"),
    )
    .digest("hex")
    .slice(0, 16);
}

/**
 * Whether an alert goes to Commander: the first time, after the interval,
 * or when its value moved by at least the set share.
 */
export function alertGoes(
  previous: AlertState | undefined,
  value: null | number,
  nowSeconds: number,
  options: { change: number; intervalSeconds: number },
): { go: boolean; rule: string } {
  if (!previous) return { go: true, rule: "alert-first" };
  if (nowSeconds - previous.at >= options.intervalSeconds)
    return { go: true, rule: "alert-interval" };
  if (value !== null && previous.value !== null) {
    const base = Math.max(Math.abs(previous.value), Number.EPSILON);
    if (Math.abs(value - previous.value) / base >= options.change)
      return { go: true, rule: "alert-changed" };
  }
  return { go: false, rule: "alert-repeat" };
}

/** One line of the event log, in the decision log's shape. */
export interface EventRecord {
  at: string;
  class: null;
  decided_by: "hook";
  event: "alert" | "prompt" | "question" | "stop";
  id: string;
  input: {
    address?: string;
    handoffs: string[];
    items?: number;
    kind: EventKind;
    machine: string;
    terminal: string;
  };
  outcome: string;
  project: string;
  rule: string;
  session: string;
}

/** The record for one event and what came of it. It holds no question or reply text. */
export function eventRecord(
  event: SeenEvent | WorkerEvent,
  fields: {
    hookEvent: EventRecord["event"];
    outcome: string;
    project: string;
    rule: string;
  },
  now: Date,
): EventRecord {
  const input: EventRecord["input"] = {
    handoffs: event.handoffs,
    kind: event.kind,
    machine: event.machine,
    terminal: event.terminal,
  };
  if ("address" in event) input.address = event.address;
  if (event.items !== undefined) input.items = event.items;
  return {
    at: now.toISOString(),
    class: null,
    decided_by: "hook",
    event: fields.hookEvent,
    id: `e-${event.id}-${now.getTime().toString(36)}`,
    input,
    outcome: fields.outcome,
    project: fields.project,
    rule: fields.rule,
    session: event.session,
  };
}
