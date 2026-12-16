import type { Item } from "./model.ts";

/**
 * The tasks that wait on the operator, read from and written to the task
 * database. A task waits on someone when it is blocked and its blockedOn
 * names them, which is what `tasks add --waiting-on` writes.
 */
import { type Config, report, tasks } from "./io.ts";
import {
  type Ask,
  askOf,
  asks,
  blocks,
  type Cluster,
  cluster,
  commentOf,
  type Decided,
  isDecision,
  sameAsk,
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

/** The note a dropped duplicate leaves on the task that stays. */
export const alsoRaisedBy = (session: string) => `Also raised by ${session}.`;

/** The sessions that raised a task: the one that added it, and each "Also raised by" note. */
export function raisedBy(task: Full): string[] {
  const first = task.history?.[0]?.by;
  const also = (task.log ?? [])
    .map((entry) => ALSO.exec(entry.note ?? "")?.[1])
    .filter((name): name is string => !!name);
  return [...new Set([...(first ? [first] : []), ...also])];
}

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
  }): void;
  log(id: string, note: string, by: string): void;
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
  add: (input) => {
    tasks([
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
    ]);
  },
  log: (id, note, by) => {
    tasks(["--by", by, "log", id, note]);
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
): Tracked[] {
  const out = new Map<string, Tracked>();
  const read = (id: string, wanted: (task: Full) => boolean) => {
    if (out.has(id)) return;
    const task = db.show(id);
    const waits = asWaiting(task, operator) !== null;
    if (!waits && !wanted(task)) return;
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
  action: "added" | "also raised" | "already there" | "no client";
  /** The client the item was filed under. */
  clientId?: string;
  id?: string;
}

/**
 * Record the To do list a reply ends with as tasks that wait on the
 * operator. `clientFor` gives each item's client: see `itemClient` in
 * todo-logic.ts. An item with no client is not added. A to-do that is the
 * same ask as an open one of its client is not added: the session's name
 * goes on that task's log instead, once.
 */
export function recordToDos(
  input: {
    reply: string;
    session: string;
    clientFor: (item: string) => null | string;
    operator: string;
  },
  db: Database = database,
): Recorded[] {
  const items = toDoItems(input.reply);
  if (!items.length) return [];
  const open = new Map<string, Waiting[]>();
  const openOf = (clientId: string) => {
    let found = open.get(clientId);
    if (!found) {
      found = readWaiting(input.operator, [clientId], db);
      open.set(clientId, found);
    }
    return found;
  };
  return items.map((item): Recorded => {
    const clientId = input.clientFor(item);
    if (!clientId) return { item, action: "no client" };
    const waiting = openOf(clientId);
    const match = waiting.find((w) => sameAsk(askOf(w), item));
    if (match) {
      if (match.raisedBy.includes(input.session))
        return { item, action: "already there", clientId, id: match.id };
      db.log(match.id, alsoRaisedBy(input.session), input.session);
      match.raisedBy.push(input.session);
      return { item, action: "also raised", clientId, id: match.id };
    }
    const title = titleOf(item);
    db.add({
      by: input.session,
      clientId,
      title,
      operator: input.operator,
      summary: `A to-do for ${input.operator}, raised by ${input.session} at the end of a reply.${title === item ? "" : ` In full: ${item}`}`,
    });
    // Kept in the list so a second, alike item of the same reply is not added again.
    waiting.push({
      id: "",
      title,
      ask: item,
      clientId,
      since: "",
      raisedBy: [input.session],
      blocking: blocks(item),
    });
    return { item, action: "added", clientId };
  });
}

/** The operator's name from the config, or null when the waiting list is off. */
export const operatorOf = (config: Config) => config.operator?.trim() || null;

/** The asks that wait on the operator over every client, one row each. A failure becomes a warning. */
export function waitingClusters(
  operator: string,
  warnings: string[],
  db: Database = database,
): Cluster[] {
  try {
    const clients = tasks<{ id: string }[]>(["clients"]).map((c) => c.id);
    return cluster(readWaiting(operator, clients, db, warnings));
  } catch (error) {
    warnings.push(
      `What waits on ${operator} could not be read: ${(error as Error).message}`,
    );
    return [];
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
): Ask[] | undefined {
  try {
    const clients =
      clientIds ?? tasks<{ id: string }[]>(["clients"]).map((c) => c.id);
    const groups = atBrief.map((row) => row.ids);
    const added = earlier.filter((row) => row.added).map((row) => row.ids);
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
