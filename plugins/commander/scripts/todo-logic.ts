/**
 * todo-logic — the pure rules that decide which client each item of a To do
 * list belongs to. No file, process or network access here; `todo-tasks.ts`
 * reads the configuration and the task database.
 *
 * An item's client is, by the first rule that gives one:
 * 1. A client the item names: a GitHub repository (`owner/repo` or a
 *    github.com address) whose repository or owner maps to a client, then a
 *    ticket key whose prefix maps to a client, then a client's id or name.
 * 2. The client of a roster agent the item names.
 * 3. The session's own client. For the roster's commander, which works for
 *    every client, it is the configured default client and never the
 *    client of the folder it runs in.
 */
import { homedir } from "node:os";

import { rosterMatch } from "./roster.ts";

/** A roster agent, as far as the client rules need it. */
export interface Agent {
  client?: string;
  cwd?: string;
  name?: string;
}

/** The roster, `~/.claude/commander.json`, as far as the client rules need it. */
export interface Roster {
  agents?: Agent[];
  commander?: string;
}

/** A client in the task database. */
export interface TaskClient {
  id: string;
  name: string;
}

/** Everything the rules match an item against. Every value is a client's id or name. */
export interface ClientMaps {
  /** The task database's clients. Every answer is one of their ids. */
  clients: readonly TaskClient[];
  /** Other names a client goes by, such as day.json's client names, to the client. */
  names?: Readonly<Record<string, string>>;
  /** A repository ("owner/name") or an owner, in lower case, to its client. */
  repos?: ReadonlyMap<string, string>;
  roster?: Roster;
  /** A ticket key's prefix, such as "PROJ" in "PROJ-12", to its client. */
  tickets?: Readonly<Record<string, string>>;
}

const normal = (text: string) => text.trim().toLowerCase();

/** The task database's id for a client's name or id. */
export function clientIdFor(
  clients: readonly TaskClient[],
  name: string,
): null | string {
  return (
    clients.find(
      (c) => normal(c.id) === normal(name) || normal(c.name) === normal(name),
    )?.id ?? null
  );
}

/** The client's name for a session, from the roster: by the session's name, then by its folder. */
export function clientNameFor(
  roster: Roster,
  session: string,
  cwd: string,
): null | string {
  const agents = (roster.agents ?? []).filter((a) => a.name && a.client);
  const named = rosterMatch(
    session,
    agents.map((a) => a.name!),
  );
  const byName = agents.find((a) => a.name === named);
  if (byName) return byName.client!;
  const inFolder = agents.find((a) => {
    const folder = a.cwd?.replace(/^~/, homedir()).replace(/\/$/, "");
    return folder && (cwd === folder || cwd.startsWith(`${folder}/`));
  });
  return inFolder?.client ?? null;
}

/** Whether a session is the roster's commander. */
export function isCommander(roster: Roster, session: string): boolean {
  return !!roster.commander && !!rosterMatch(session, [roster.commander]);
}

/**
 * The client an item falls back to when it names none. A worker's is its
 * own client, by its roster name and then its folder. The commander's is
 * `defaultClient`, because it runs in some client's folder but works for
 * all of them.
 */
export function sessionClient(
  roster: Roster,
  session: string,
  cwd: string,
  defaultClient: null | string | undefined,
): null | string {
  if (isCommander(roster, session)) return defaultClient ?? null;
  return clientNameFor(roster, session, cwd);
}

/** The repositories an item names, as "owner/name" in lower case, in the order they appear. */
export function reposIn(item: string): string[] {
  const found: [number, string][] = [];
  const clean = (repo: string) => repo.toLowerCase().replace(/[.]+$/, "");
  for (const m of item.matchAll(/github\.com\/([\w.-]+)\/([\w.-]+)/gi))
    found.push([m.index, clean(`${m[1]}/${m[2]}`)]);
  // Blanking each URL with spaces keeps every other match at its own position.
  const rest = item.replace(/https?:\/\/\S+/g, (url) => " ".repeat(url.length));
  // An owner starts a word: "a/b" inside a path such as "~/Repo/a/b" is not a repository.
  for (const m of rest.matchAll(/(?<![\w./~-])([\w.-]+)\/([\w.-]+)/g))
    found.push([m.index, clean(`${m[1]}/${m[2]}`)]);
  return found.sort((a, b) => a[0] - b[0]).map(([, repo]) => repo);
}

/** The ticket key prefixes an item names, such as "PROJ" for "PROJ-12", in the order they appear. */
export function ticketPrefixesIn(item: string): string[] {
  const rest = item.replace(/https?:\/\/\S+/g, " ");
  return [...rest.matchAll(/\b([A-Z][A-Z0-9]+)-\d+\b/g)].map((m) => m[1]!);
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where a name first stands as whole words in a text, any case, or -1. Spaces, hyphens and underscores in the name match each other. */
export function nameAt(text: string, name: string): number {
  const parts = name
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map(escape);
  if (!parts.length) return -1;
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])${parts.join("[\\s_-]+")}(?![\\p{L}\\p{N}])`,
    "iu",
  );
  return pattern.exec(text)?.index ?? -1;
}

/** The value of the name that stands first in the text; the longer name wins a tie. */
function firstNamed(
  text: string,
  names: readonly [name: string, value: string][],
): null | string {
  let best: null | { at: number; length: number; value: string } = null;
  for (const [name, value] of names) {
    const at = nameAt(text, name);
    if (at < 0) continue;
    if (!best || at < best.at || (at === best.at && name.length > best.length))
      best = { at, length: name.length, value };
  }
  return best?.value ?? null;
}

/** The client an item names itself, by repository, ticket key or name, as a task database id. */
export function namedClient(item: string, maps: ClientMaps): null | string {
  const id = (name: null | string | undefined) =>
    name ? clientIdFor(maps.clients, name) : null;
  for (const repo of reposIn(item)) {
    const owner = repo.split("/")[0]!;
    // An owner with no client set still belongs to the client that carries its name.
    const found =
      id(maps.repos?.get(repo)) ?? id(maps.repos?.get(owner)) ?? id(owner);
    if (found) return found;
  }
  const tickets = new Map(
    Object.entries(maps.tickets ?? {}).map(([k, v]) => [k.toUpperCase(), v]),
  );
  for (const prefix of ticketPrefixesIn(item)) {
    const found = id(tickets.get(prefix));
    if (found) return found;
  }
  const names: [string, string][] = [
    ...maps.clients.flatMap((c): [string, string][] => [
      [c.id, c.id],
      [c.name, c.id],
    ]),
    ...Object.entries(maps.names ?? {}),
  ];
  return id(firstNamed(item, names));
}

/** The client of a roster agent the item names, as a task database id. The commander has no client. */
export function agentClient(item: string, maps: ClientMaps): null | string {
  const agents = (maps.roster?.agents ?? []).filter((a) => a.name && a.client);
  const client = firstNamed(
    item,
    agents.map((a) => [a.name!, a.client!]),
  );
  return client ? clientIdFor(maps.clients, client) : null;
}

/**
 * Ticket key prefixes to clients: each client's Jira project from the
 * `planner` block of obsidian.json, then `ticketClients` from day.json,
 * which wins.
 */
export function ticketClients(
  planner: Readonly<
    Record<string, { jira?: null | { project?: string } }>
  > = {},
  own: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [client, entry] of Object.entries(planner)) {
    const project = entry?.jira?.project;
    if (typeof project === "string" && project.trim())
      out[project.trim().toUpperCase()] = client;
  }
  for (const [prefix, client] of Object.entries(own))
    if (typeof client === "string") out[prefix.toUpperCase()] = client;
  return out;
}

/** Each day.json client's id and name, to its id. */
export function dayClientNames(
  clients: Readonly<Record<string, { name?: string }>> = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, rule] of Object.entries(clients)) {
    out[id] = id;
    if (rule?.name) out[rule.name] = id;
  }
  return out;
}

/**
 * The client one To do item belongs to, as a task database id, or null
 * when no rule gives one. `fallback` is the session's client: see
 * `sessionClient`.
 */
export function itemClient(
  item: string,
  maps: ClientMaps,
  fallback: null | string,
): null | string {
  return (
    namedClient(item, maps) ??
    agentClient(item, maps) ??
    (fallback ? clientIdFor(maps.clients, fallback) : null)
  );
}
