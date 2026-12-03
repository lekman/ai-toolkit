import type { Item } from "./model.ts";

/**
 * The tasks that wait on the operator, read from and written to the task
 * database. A task waits on someone when it is blocked and its blockedOn
 * names them, which is what `tasks add --waiting-on` writes.
 */
import { type Config, tasks } from "./io.ts";
import {
  askOf,
  blocks,
  type Cluster,
  cluster,
  sameAsk,
  titleOf,
  toDoItems,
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
  history?: { by?: string; at?: string }[];
  log?: { by?: string; note?: string }[];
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

/** A full task as a waiting item, or null when it does not wait on the operator. */
export function asWaiting(task: Full, operator: string): Waiting | null {
  if (!task.blocked || !sameName(task.blockedOn?.waitingFor, operator))
    return null;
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

/** What happened to one to-do of a reply. */
export interface Recorded {
  item: string;
  action: "added" | "also raised" | "already there";
  id?: string;
}

/**
 * Record the To do list a reply ends with as tasks that wait on the
 * operator. A to-do that is the same ask as an open one is not added: the
 * session's name goes on that task's log instead, once.
 */
export function recordToDos(
  input: { reply: string; session: string; clientId: string; operator: string },
  db: Database = database,
): Recorded[] {
  const items = toDoItems(input.reply);
  if (!items.length) return [];
  const open = readWaiting(input.operator, [input.clientId], db);
  return items.map((item) => {
    const match = open.find((w) => sameAsk(askOf(w), item));
    if (match) {
      if (match.raisedBy.includes(input.session))
        return { item, action: "already there", id: match.id };
      db.log(match.id, alsoRaisedBy(input.session), input.session);
      match.raisedBy.push(input.session);
      return { item, action: "also raised", id: match.id };
    }
    const title = titleOf(item);
    db.add({
      by: input.session,
      clientId: input.clientId,
      title,
      operator: input.operator,
      summary: `A to-do for ${input.operator}, raised by ${input.session} at the end of a reply.${title === item ? "" : ` In full: ${item}`}`,
    });
    // Kept in the list so a second, alike item of the same reply is not added again.
    open.push({
      id: "",
      title,
      ask: item,
      clientId: input.clientId,
      since: "",
      raisedBy: [input.session],
      blocking: blocks(item),
    });
    return { item, action: "added" };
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
