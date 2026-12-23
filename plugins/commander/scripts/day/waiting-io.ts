/**
 * The tasks that wait on the operator, read from and written to the task
 * database. A task waits on someone when it is blocked and its blockedOn
 * names them, which is what `tasks add --waiting-on` writes.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  asWaitingItem,
  emptyList,
  isQuestionId,
  type QuestionList,
} from "../questions-logic.ts";
import { type Config, home, report, tasks } from "./io.ts";
import { isWorkingDay, type Item, nextWorkingDay } from "./model.ts";
import {
  type Ask,
  askOf,
  asks,
  blocks,
  type Cluster,
  cluster,
  commentOf,
  type Decided,
  type Held,
  hold,
  isDecision,
  sameSubject,
  sameText,
  sameWords,
  statusOf,
  titleOf,
  toDoItems,
  type Tracked,
  type Waiting,
} from "./waiting.ts";

/** One task in full, as far as the waiting list needs it. */
export interface Full {
  id: string;
  title: string;
  clientId: string;
  state: string;
  summary?: string | null;
  blocked?: boolean | null;
  blockedOn?: { since?: string; waitingFor?: string } | null;
  createdAt?: string;
  scheduledFor?: string | null;
  due?: string | null;
  claimedBy?: string | null;
  /** Linked pull requests, as "owner/repo#12". */
  pullRequests?: string[] | null;
  history?: { by?: string; at?: string }[];
  /** Notes on the task, oldest first. */
  log?: { by?: string; note?: string; at?: string }[];
}

const IN_FULL = / In full: ([\s\S]+)$/;
const ALSO = /^Also raised by (.+?)(?: \(|\.|$)/;
const HANDOFF = / Handoff: ([^.]+)\./;
const ALSO_HANDOFF = /^Also raised by .+? \(handoff ([^)]+)\)/;

const idList = (text: string | undefined) =>
  (text ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

/** The note a dropped duplicate leaves on the task that stays, with the handoffs its reply named. */
export const alsoRaisedBy = (
  session: string,
  handoffs: readonly string[] = [],
) =>
  handoffs.length
    ? `Also raised by ${session} (handoff ${handoffs.join(", ")}).`
    : `Also raised by ${session}.`;

/** The summary of a to-do: who it is for, who raised it, the handoffs the reply named, and the whole ask when the title is cut. */
export const toDoSummary = (
  operator: string,
  session: string,
  handoffs: readonly string[] = [],
  full?: string,
) =>
  `A to-do for ${operator}, raised by ${session} at the end of a reply.${handoffs.length ? ` Handoff: ${handoffs.join(", ")}.` : ""}${full ? ` In full: ${full}` : ""}`;

/** The handoff ids a to-do carries: those in its summary, and those in each "Also raised by" note. */
export function handoffsOf(task: Pick<Full, "log" | "summary">): string[] {
  const summary = (task.summary ?? "").replace(IN_FULL, "");
  return [
    ...new Set([
      ...idList(HANDOFF.exec(summary)?.[1]),
      ...(task.log ?? []).flatMap((entry) =>
        idList(ALSO_HANDOFF.exec(entry.note ?? "")?.[1]),
      ),
    ]),
  ];
}

/** The sessions that raised a task: the one that added it, and each "Also raised by" note. */
export function raisedBy(task: Full): string[] {
  const first = task.history?.[0]?.by;
  const also = (task.log ?? [])
    .map((entry) => ALSO.exec(entry.note ?? "")?.[1])
    .filter((name): name is string => !!name);
  return [...new Set([...(first ? [first] : []), ...also])];
}

/** A session's name as the task database stores it: lower case, with hyphens. */
export const sessionKey = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

/** Whether two names are one session, however each is spelled. */
export const sameSession = (a: string, b: string) =>
  sessionKey(a) === sessionKey(b);

const sameName = (a: string | undefined | null, b: string) =>
  (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

/** Whether a task is a to-do that a session's reply left for the operator, and not work that waits on them. */
export const isToDo = (task: Pick<Full, "summary">, operator: string) =>
  (task.summary ?? "")
    .toLowerCase()
    .startsWith(`a to-do for ${operator.trim().toLowerCase()},`);

/** A full task as a waiting item, or null when it does not wait on the operator. */
export function asWaiting(task: Full, operator: string): Waiting | null {
  if (!task.blocked || !sameName(task.blockedOn?.waitingFor, operator))
    return null;
  return asItem(task);
}

/** A full task as a waiting item, whether or not it still waits. */
function asItem(task: Full): Waiting {
  const full = IN_FULL.exec(task.summary ?? "")?.[1];
  return {
    id: task.id,
    title: task.title,
    ...(full ? { ask: full } : {}),
    clientId: task.clientId,
    since: task.blockedOn?.since ?? task.createdAt?.slice(0, 10) ?? "",
    raisedBy: raisedBy(task),
    blocking: blocks(`${task.title} ${task.summary ?? ""}`),
    ...(task.scheduledFor ? { scheduledFor: task.scheduledFor } : {}),
  };
}

/** What the database is asked, so a test can stand in for it. */
export interface Database {
  /** The open items of a client, and whether the server gave only part of them. */
  search(clientId?: string): { items: Item[]; cut: boolean };
  show(id: string): Full;
  /** The tasks with a state change or a log note on a day, with that day's notes. */
  active?(day: string): { id: string; state: string; notes: string[] }[];
  add(input: {
    by: string;
    clientId: string;
    title: string;
    operator: string;
    summary: string;
  }): string | void;
  log(id: string, note: string, by: string): void;
  /** Drop a task, with the note that says why. */
  drop?(id: string, note: string, by: string): void;
  /** Mark a to-do done, with the note that says why. */
  done?(id: string, note: string, by: string): void;
}

export const database: Database = {
  search: (clientId) => {
    const found = tasks<{ items: Item[]; count?: number }>([
      "search",
      ...(clientId ? ["--client", clientId] : []),
      "--limit",
      "200",
    ]);
    return {
      items: found.items,
      cut: (found.count ?? 0) > found.items.length,
    };
  },
  show: (id) => tasks<Full>(["show", id]),
  active: (day) =>
    report(day).clients.flatMap((client) =>
      client.tasks.map((task) => ({
        id: task.id,
        state: task.state,
        notes: task.log.map((entry) => entry.note ?? ""),
      })),
    ),
  add: (input) =>
    tasks<{ id?: string }>([
      "--by",
      input.by,
      "add",
      "--client",
      input.clientId,
      "--title",
      input.title,
      "--waiting-on",
      input.operator,
      "--day",
      "today",
      "--summary",
      input.summary,
    ]).id,
  log: (id, note, by) => {
    tasks(["--by", by, "log", id, note]);
  },
  done: (id, note, by) => {
    tasks(["--by", by, "done", "--note", note, id]);
  },
  drop: (id, note, by) => {
    tasks(["--by", by, "state", "--note", note, id, "dropped"]);
  },
};

/** The open tasks that wait on the operator, for one client or for each client given. */
export function readWaiting(
  operator: string,
  clientIds: readonly (string | undefined)[],
  db: Database = database,
  warnings: string[] = [],
): Waiting[] {
  const out = new Map<string, Waiting>();
  for (const clientId of clientIds) {
    const found = db.search(clientId);
    if (found.cut)
      warnings.push(
        `More open items exist for ${clientId ?? "all clients"} than one search returns, so some that wait on ${operator} may be missing.`,
      );
    for (const item of found.items) {
      if (!item.blocked || out.has(item.id)) continue;
      const waiting = asWaiting(db.show(item.id), operator);
      if (waiting) out.set(item.id, waiting);
    }
  }
  return [...out.values()];
}

/**
 * The tasks behind the Decide table on a day: each open task that waits on
 * the operator, and each task in `known` whatever its state, so one that was
 * done, dropped or moved since is still read.
 *
 * An ask that was added and decided before any run saw it is in neither.
 * It is found among the tasks that changed on the day: one with a note that
 * starts with "Decision:", or one that is done or dropped and was written
 * as a to-do for the operator. A task in `order`, the day's order of work,
 * is left to that table.
 */
export function readTracked(
  operator: string,
  day: string,
  known: readonly string[],
  clientIds: readonly (string | undefined)[],
  db: Database = database,
  warnings: string[] = [],
  unread: string[] = [],
  order: ReadonlySet<string> = new Set(),
  held: (item: Waiting) => boolean = () => false,
): Tracked[] {
  const out = new Map<string, Tracked>();
  const read = (id: string, wanted: (task: Full) => boolean) => {
    if (out.has(id)) return;
    const task = db.show(id);
    const waits = asWaiting(task, operator) !== null;
    if (!waits && !wanted(task)) return;
    // An ask the page holds back is read only when the page already has it.
    if (!known.includes(id) && held(asItem(task))) return;
    const status = statusOf(task, day, waits);
    const comment = commentOf(task.log ?? []);
    out.set(id, {
      ...asItem(task),
      status,
      ...(status === "moved" ? { movedTo: task.scheduledFor! } : {}),
      ...(comment ? { comment } : {}),
    });
  };
  for (const id of known) {
    try {
      read(id, () => true);
    } catch (error) {
      unread.push(id);
      warnings.push(
        `An ask from earlier today could not be read, so its row is as it was: ${(error as Error).message}`,
      );
    }
  }
  for (const clientId of clientIds) {
    const found = db.search(clientId);
    if (found.cut)
      warnings.push(
        `More open items exist for ${clientId ?? "all clients"} than one search returns, so some that wait on ${operator} may be missing.`,
      );
    for (const item of found.items)
      if (item.blocked) read(item.id, () => false);
  }
  try {
    for (const task of db.active?.(day) ?? []) {
      if (order.has(task.id)) continue;
      const decided = task.notes.some(isDecision);
      if (!decided && task.state !== "done" && task.state !== "dropped")
        continue;
      read(task.id, (full) => decided || isToDo(full, operator));
    }
  } catch (error) {
    warnings.push(
      `Asks that were added and decided today may be missing: ${(error as Error).message}`,
    );
  }
  return [...out.values()];
}

/** What happened to one to-do of a reply. */
export interface Recorded {
  item: string;
  action:
    | "added"
    | "also raised"
    | "already there"
    | "closed today"
    | "no client"
    /** Added, then dropped: another run had added the same to-do first. */
    | "added twice";
  /** The client the item was filed under. */
  clientId?: string;
  id?: string;
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The handoffs of a reply that one of its to-dos names in its own text, as whole ids: H-1201-3 is not in H-1201-30. */
export const handoffsIn = (item: string, handoffs: readonly string[] = []) =>
  handoffs.filter((h) =>
    new RegExp(`(?<![\\w-])${escaped(h)}(?![\\w-])`, "i").test(item),
  );

/** The note that gives an open ask the new words a session used for it. */
export const askedAgain = (session: string, item: string) =>
  `Asked again by ${session}: ${item}`;
const ASKED_AGAIN = /^Asked again by [^:]+:\s*/;

/** The note on a to-do that was added twice, on the copy that is dropped. */
export const addedTwiceNote = (kept: string) =>
  `Decision: same ask as ${kept}, which stays open.`;

/**
 * Record the To do list a reply ends with as tasks that wait on the
 * operator. `clientFor` gives each item's client: see `itemClient` in
 * todo-logic.ts. An item with no client is not added.
 *
 * A to-do is matched to an open one of its client by what it is about
 * (see `sameSubject` in waiting.ts): the same text, the same text but for
 * a leading name or the reason, or the same pull request, ticket or
 * address. Words that only look alike never match. A matching to-do is not
 * added. It updates the task instead: when another session raised it, that
 * session's name goes on the task's log, once, and new words for it go on
 * the log once. A worker's ask and the commander's relay of it are so one
 * task. With `day`, a to-do with the same text as one of its client that
 * was closed on that day is not raised again, so an ask the operator has
 * answered is not raised again the same day. The closed task stays closed.
 * Only the same words count there (see `sameWords`), as a new ask about the
 * same pull request can follow an answer.
 *
 * The handoffs of the reply go on a new task. On a task that is already
 * there, only the handoffs the to-do names in its own text are noted, as a
 * reply's other handoffs need not be about that ask.
 *
 * Two runs can record the same reply at once, and then neither sees the
 * other's task. So after adding, the open asks are read again, and a task
 * this run added is dropped when an older open one has the same text.
 *
 * @deprecated No script calls it: a To do item is not saved as a task any
 * more. Tests use it to build the to-do tasks that earlier versions saved,
 * which sweepToDos still closes.
 */
export function recordToDos(
  input: {
    reply: string;
    session: string;
    clientFor: (item: string) => null | string;
    operator: string;
    /** Today, YYYY-MM-DD. */
    day?: string;
    /** The handoff ids the reply names. Each task it raises carries them. */
    handoffs?: readonly string[];
  },
  db: Database = database,
): Recorded[] {
  const items = toDoItems(input.reply);
  if (!items.length) return [];
  let closedToday: null | Waiting[] = null;
  const closedOf = (clientId: string) => {
    if (!closedToday) {
      closedToday = [];
      try {
        for (const task of (input.day && db.active?.(input.day)) || []) {
          if (task.state !== "done" && task.state !== "dropped") continue;
          // A to-do that left this session's list is raised again when the list holds it again.
          if (task.notes.includes(droppedNote(sessionKey(input.session))))
            continue;
          const full = db.show(task.id);
          if (isToDo(full, input.operator)) closedToday.push(asItem(full));
        }
      } catch {
        // Without the day's closed asks, only the open ones are compared.
      }
    }
    return closedToday.filter((w) => w.clientId === clientId);
  };
  const open = new Map<string, Waiting[]>();
  const openOf = (clientId: string) => {
    let found = open.get(clientId);
    if (!found) {
      found = readWaiting(input.operator, [clientId], db);
      open.set(clientId, found);
    }
    return found;
  };
  /** Write the handoffs a to-do names on a task of this session that does not carry them yet. */
  const noteNewHandoffs = (id: string, named: readonly string[]) => {
    if (!id || !named.length) return;
    try {
      const held = handoffsOf(db.show(id)).map((h) => h.toLowerCase());
      const fresh = named.filter((h) => !held.includes(h.toLowerCase()));
      if (fresh.length)
        db.log(id, alsoRaisedBy(input.session, fresh), input.session);
    } catch {
      // The task is found by its session's name without the note.
    }
  };
  /** Write new words for an ask on its task, once for each wording. */
  const noteNewWords = (match: Waiting, item: string) => {
    if (!match.id || sameText(askOf(match), item)) return;
    const note = askedAgain(input.session, item);
    try {
      const notes = (db.show(match.id).log ?? []).map((e) => e.note ?? "");
      if (
        notes.some(
          (n) =>
            n.startsWith("Asked again by ") &&
            sameText(n.replace(ASKED_AGAIN, ""), item),
        )
      )
        return;
      db.log(match.id, note, input.session);
    } catch {
      // The words are a help to the reader; the match stands without them.
    }
  };
  const recorded = items.map((item): Recorded => {
    const clientId = input.clientFor(item);
    if (!clientId) return { item, action: "no client" };
    const named = handoffsIn(item, input.handoffs);
    const waiting = openOf(clientId);
    const match =
      waiting.find((w) => sameText(askOf(w), item)) ??
      waiting.find((w) => sameSubject(askOf(w), item));
    if (match) {
      noteNewWords(match, item);
      if (match.raisedBy.some((by) => sameSession(by, input.session))) {
        noteNewHandoffs(match.id, named);
        return { item, action: "already there", clientId, id: match.id };
      }
      db.log(match.id, alsoRaisedBy(input.session, named), input.session);
      match.raisedBy.push(input.session);
      return { item, action: "also raised", clientId, id: match.id };
    }
    const closed = closedOf(clientId).find((w) => sameWords(askOf(w), item));
    if (closed) {
      if (!closed.raisedBy.some((by) => sameSession(by, input.session))) {
        db.log(closed.id, alsoRaisedBy(input.session, named), input.session);
        closed.raisedBy.push(input.session);
      }
      return { item, action: "closed today", clientId, id: closed.id };
    }
    const title = titleOf(item);
    const id = db.add({
      by: input.session,
      clientId,
      title,
      operator: input.operator,
      summary: toDoSummary(
        input.operator,
        input.session,
        input.handoffs,
        title === item ? undefined : item,
      ),
    });
    // Kept in the list so the same item twice in one reply is added once.
    waiting.push({
      id: id || "",
      title,
      ask: item,
      clientId,
      since: "",
      raisedBy: [input.session],
      blocking: blocks(item),
    });
    return { item, action: "added", clientId, ...(id ? { id } : {}) };
  });
  return dropAddedTwice(recorded, input, db);
}

/**
 * Drop each task this run added when an older open to-do of its client has
 * the same text, and say so in what was recorded. The run that added the
 * older one keeps it, so of two runs that add at once, one task stays.
 */
function dropAddedTwice(
  recorded: Recorded[],
  input: { session: string; operator: string },
  db: Database,
): Recorded[] {
  const added = recorded.filter((r) => r.action === "added");
  if (!added.length || !db.drop) return recorded;
  const again = new Map<string, Full[]>();
  const openOf = (clientId: string) => {
    let found = again.get(clientId);
    if (!found) {
      found = [];
      try {
        for (const item of db.search(clientId).items)
          if (item.blocked) {
            const task = db.show(item.id);
            if (asWaiting(task, input.operator) && isToDo(task, input.operator))
              found.push(task);
          }
      } catch {
        // Without a second read, the tasks stay as they were added.
      }
      again.set(clientId, found);
    }
    return found;
  };
  const older = (a: Full, b: Full) =>
    (a.createdAt ?? "") < (b.createdAt ?? "") ||
    ((a.createdAt ?? "") === (b.createdAt ?? "") && a.id < b.id);
  const taken = new Set(recorded.map((r) => r.id).filter(Boolean));
  return recorded.map((r) => {
    if (r.action !== "added" || !r.clientId) return r;
    const tasksNow = openOf(r.clientId);
    // The database can add a task and give no id back; this run's newest task with the to-do's text is then its own.
    const own = r.id
      ? tasksNow.find((t) => t.id === r.id)
      : (tasksNow
          .filter(
            (t) =>
              !taken.has(t.id) &&
              sameText(askOf(asItem(t)), r.item) &&
              sameSession(t.history?.[0]?.by ?? "", input.session),
          )
          .reduce<Full | null>((a, t) => (!a || older(a, t) ? t : a), null) ??
        undefined);
    if (!own) return r;
    taken.add(own.id);
    if (!r.id) r = { ...r, id: own.id };
    const first = tasksNow
      .filter((t) => t.id !== own.id && sameText(askOf(asItem(t)), r.item))
      .reduce<Full | null>((a, t) => (!a || older(t, a) ? t : a), null);
    if (!first || !older(first, own)) return r;
    try {
      db.drop!(own.id, addedTwiceNote(first.id), input.session);
      if (!raisedBy(first).some((by) => sameSession(by, input.session)))
        db.log(first.id, alsoRaisedBy(input.session), input.session);
    } catch {
      return r;
    }
    return { ...r, action: "added twice", id: first.id };
  });
}

/** The note on a to-do that its session's later To do list no longer holds. */
export const droppedNote = (session: string) =>
  `Closed: no longer on ${sessionKey(session)}'s To do list.`;

/** The note on an answered ask that the commander's later To do list no longer holds. */
export const answeredNote = (session: string) =>
  `Closed: answered, and no longer on ${sessionKey(session)}'s To do list.`;

/** One to-do the sweep closed. */
export interface Swept {
  id: string;
  title: string;
  clientId: string;
  session: string;
}

/**
 * Close the open to-dos of a session that its later To do list no longer
 * holds. `items` is that list, and the list is the evidence, so the note
 * names it. A to-do is left open when another session raised it too, when
 * it was added after the list was written (`listedAt`), or when an item of
 * the list is about the same thing (see `sameSubject` in waiting.ts), as
 * recording matches. A session in `relays`, such as the commander,
 * only passes asks on, so it does not count as another session that raised
 * one. An empty list closes nothing, because a reply with no To do list is
 * not read as one.
 *
 * With `answered`, the session is one that passes asks on, such as the
 * commander. Its list holds asks from every worker, so leaving one out is
 * not enough. A to-do that it alone raised is closed only when the list
 * leaves it out and `answered` finds an answer recorded on it. A to-do a
 * worker raised too is left to that worker's list.
 */
export function sweepToDos(
  input: {
    session: string;
    items: readonly string[];
    operator: string;
    clientIds: readonly (string | undefined)[];
    /** When the list was written, as an ISO time. */
    listedAt?: string;
    /** Sessions that pass other sessions' asks on. */
    relays?: readonly string[];
    /** Whether the list still holds an ask. Default: an item is about the same thing by `sameSubject`. */
    stillHeld?: (ask: Waiting, items: readonly string[]) => boolean;
    /** For a session that passes asks on: whether an answer is recorded on a task. */
    answered?: (task: Full) => boolean;
  },
  db: Database = database,
  warnings: string[] = [],
): Swept[] {
  if (!input.items.length || !db.done) return [];
  /** The task as an ask the list may close, or null when it stays open. */
  const dropped = (task: Full): null | Waiting => {
    if (["done", "dropped"].includes(task.state)) return null;
    const waiting = asWaiting(task, input.operator);
    if (!waiting || !isToDo(task, input.operator)) return null;
    if (input.answered) {
      if (
        !waiting.raisedBy.length ||
        !waiting.raisedBy.every((name) => sameSession(name, input.session)) ||
        !input.answered(task)
      )
        return null;
    } else {
      const by = waiting.raisedBy.filter(
        (name) => !(input.relays ?? []).some((r) => sameSession(r, name)),
      );
      if (!by.length || !by.every((name) => sameSession(name, input.session)))
        return null;
    }
    // A to-do with no time of its own is not known to be older than the list.
    if (
      input.listedAt &&
      !(Date.parse(task.createdAt ?? "") <= Date.parse(input.listedAt))
    )
      return null;
    const held =
      input.stillHeld ??
      ((ask: Waiting, items: readonly string[]) =>
        items.some((listed) => sameSubject(askOf(ask), listed)));
    return held(waiting, input.items) ? null : waiting;
  };
  const closed: Swept[] = [];
  const seen = new Set<string>();
  for (const clientId of input.clientIds) {
    const found = db.search(clientId);
    if (found.cut)
      warnings.push(
        `More open items exist for ${clientId ?? "all clients"} than one search returns, so a to-do that left ${input.session}'s list may still be open.`,
      );
    for (const item of found.items) {
      if (!item.blocked || seen.has(item.id)) continue;
      seen.add(item.id);
      if (!dropped(db.show(item.id))) continue;
      // Read once more just before the write, so a session that raised it in between keeps it open.
      const task = db.show(item.id);
      if (!dropped(task)) continue;
      db.done(
        task.id,
        input.answered
          ? answeredNote(input.session)
          : droppedNote(input.session),
        input.session,
      );
      closed.push({
        id: task.id,
        title: task.title,
        clientId: task.clientId,
        session: input.session,
      });
    }
  }
  return closed;
}

/**
 * For a day, the day a client that is off then is back at work, or null
 * when the client works that day. Read from the days off in day.json.
 */
export const backOn = (day: string) => (clientId: string) =>
  isWorkingDay(day, clientId) || !isWorkingDay(day)
    ? null
    : nextWorkingDay(day, clientId);

/** Held asks with each client's name from day.json, where it has one. */
export const named = (held: readonly Held[], config: Config): Held[] =>
  held.map((h) => {
    const name = config.clients[h.clientId]?.name;
    return name ? { ...h, clientName: name } : { ...h };
  });

/** The operator's name from the config, or null when the waiting list is off. */
export const operatorOf = (config: Config) => config.operator?.trim() || null;

/** The commander's question list, or an empty one when there is none. A file that cannot be read throws. */
export function questionList(
  path = join(home(), "questions.json"),
): QuestionList {
  if (!existsSync(path)) return emptyList();
  return { ...emptyList(), ...JSON.parse(readFileSync(path, "utf8")) };
}

/** A client id for a list entry's client: an id or a name, matched without case, else the name itself. */
function clientIdOf(clients: readonly { id: string; name?: string }[]) {
  return (client: string) => {
    const c = client.trim().toLowerCase();
    return (
      clients.find(
        (x) => x.id.toLowerCase() === c || x.name?.toLowerCase() === c,
      )?.id ?? client
    );
  };
}

/**
 * The Decide rows of the question list on a refresh: each row the brief
 * started with or added since, open while its entry is on the list and done
 * once it closed, and a new row for each entry that arrived since. When the
 * list cannot be read, the earlier rows stay as they were.
 */
function questionRows(
  atBrief: readonly Cluster[],
  earlier: readonly Ask[],
  clients: readonly string[],
  warnings: string[],
): Ask[] {
  const fromList = (row: Cluster) => row.ids.some(isQuestionId);
  const before: Ask[] = [
    ...atBrief.filter(fromList).map((row) => ({
      ...(earlier.find((e) => e.ids.join() === row.ids.join()) ?? row),
      status: "open" as const,
    })),
    ...earlier.filter((row) => row.added && fromList(row)),
  ];
  let list: QuestionList;
  try {
    list = questionList();
  } catch (error) {
    warnings.push(
      `The question list could not be read again, so its rows are as they were: ${(error as Error).message}`,
    );
    return before;
  }
  const open = new Set(list.open.map((e) => e.id));
  const rows: Ask[] = before.map((row) => ({
    ...row,
    status: row.ids.some((id) => open.has(id)) ? "open" : "done",
  }));
  const shown = new Set(rows.flatMap((row) => row.ids));
  const known = clients.map((id) => ({ id }));
  for (const entry of list.open) {
    if (shown.has(entry.id)) continue;
    const item = asWaitingItem(entry, clientIdOf(known));
    rows.push({
      title: item.title,
      clientIds: [item.clientId],
      since: item.since,
      raisedBy: item.raisedBy,
      blocking: item.blocking,
      ids: [item.id],
      status: "open",
      added: true,
    });
  }
  return rows;
}

/**
 * The asks a page shows and the ones it holds back, read now. `day` is the
 * day the answers are needed for, and `backOn` the day a client that is off
 * then is back. A failure becomes a warning.
 */
export function waitingOn(
  operator: string,
  day: string,
  backOn: (clientId: string) => null | string,
  warnings: string[],
  db: Database = database,
  clientIds?: readonly string[],
): { waiting: Cluster[]; held: Held[]; failed: boolean } {
  try {
    const known = clientIds
      ? clientIds.map((id) => ({ id }))
      : tasks<{ id: string; name?: string }[]>(["clients"]);
    const clients = known.map((c) => c.id);
    // The commander's question list, and the to-do tasks earlier versions
    // saved. They are grouped apart, so no row mixes a task and an entry.
    let listed: Waiting[] = [];
    try {
      listed = questionList().open.map((entry) =>
        asWaitingItem(entry, clientIdOf(known)),
      );
    } catch (error) {
      warnings.push(
        `The question list could not be read: ${(error as Error).message}`,
      );
    }
    const { shown, held } = hold(
      [...readWaiting(operator, clients, db, warnings), ...listed],
      day,
      backOn,
    );
    const fromList = (item: Waiting) => isQuestionId(item.id);
    return {
      waiting: [
        ...cluster(shown.filter((item) => !fromList(item))),
        ...cluster(shown.filter(fromList)),
      ],
      held,
      failed: false,
    };
  } catch (error) {
    warnings.push(
      `What waits on ${operator} could not be read: ${(error as Error).message}`,
    );
    return { waiting: [], held: [], failed: true };
  }
}

/**
 * The Decide table's rows on a day. `atBrief` is the list the day's brief
 * started with, and `earlier` the rows of the last refresh, so an ask added
 * and decided during the day stays on the page. A row with a task that
 * cannot be read stays as it was, so the next refresh reads it again. Gives
 * nothing, with a warning, when the database cannot be read.
 */
export function trackedAsks(
  operator: string,
  day: string,
  atBrief: readonly Cluster[],
  earlier: readonly Ask[],
  warnings: string[],
  db: Database = database,
  clientIds?: readonly string[],
  order: ReadonlySet<string> = new Set(),
  held: (item: Waiting) => boolean = () => false,
): Ask[] | undefined {
  try {
    const clients =
      clientIds ?? tasks<{ id: string }[]>(["clients"]).map((c) => c.id);
    const listRows = questionRows(atBrief, earlier, clients, warnings);
    // Rows from the question list are read from the list, not as tasks.
    const fromList = (row: Cluster) => row.ids.some(isQuestionId);
    const groups = atBrief
      .filter((row) => !fromList(row))
      .map((row) => row.ids);
    const added = earlier
      .filter((row) => row.added && !fromList(row))
      .map((row) => row.ids);
    const unread: string[] = [];
    let rows = asks(
      readTracked(
        operator,
        day,
        [...new Set([...groups, ...added].flat())],
        clients,
        db,
        warnings,
        unread,
        order,
        held,
      ),
      groups,
      added,
    );
    const before: Ask[] = [
      ...earlier,
      ...atBrief.map((row) => ({ ...row, status: "open" as const })),
    ];
    for (const id of unread) {
      if (rows.some((row) => row.ids.includes(id))) continue;
      const kept = before.find((row) => row.ids.includes(id));
      if (!kept) continue;
      rows = [
        ...rows.filter((row) => !row.ids.some((i) => kept.ids.includes(i))),
        kept,
      ];
    }
    rows = [...rows, ...listRows];
    return [
      ...rows.filter((row) => row.status === "open"),
      ...rows.filter((row) => row.status !== "open"),
    ];
  } catch (error) {
    warnings.push(
      `What waits on ${operator} could not be read again: ${(error as Error).message}`,
    );
    return undefined;
  }
}

/**
 * Where each task of the day's order stands, for those that are done,
 * dropped or moved to a later day. A task that cannot be read keeps what
 * `earlier` says about it.
 */
export function orderState(
  ids: readonly string[],
  day: string,
  earlier: Readonly<Record<string, Decided>> = {},
  warnings: string[] = [],
  db: Database = database,
): Record<string, Decided> {
  const out: Record<string, Decided> = {};
  let failed = 0;
  for (const id of ids) {
    try {
      const task = db.show(id);
      const status = statusOf(task, day, true);
      if (status === "open") continue;
      const comment = commentOf(task.log ?? []);
      out[id] = {
        status,
        ...(status === "moved" ? { movedTo: task.scheduledFor! } : {}),
        ...(comment ? { comment } : {}),
      };
    } catch {
      failed += 1;
      if (earlier[id]) out[id] = earlier[id];
    }
  }
  if (failed)
    warnings.push(
      `${failed} tasks of today's order could not be read again, so their rows are as they were.`,
    );
  return out;
}
