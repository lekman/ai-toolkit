/**
 * What waits on the operator: the to-dos that sessions end their replies
 * with, kept as tasks in the task database, and the one test that says two
 * of them are the same ask. Sessions relay each other's asks, so the same
 * to-do arrives from several sessions in different words. The test is used
 * when a to-do is written, so it is not added twice, and again when the
 * wrap and the brief list them, so one ask is one row.
 */

/** The share of words two titles must have in common to be the same ask. */
export const SAME_ABOVE = 0.6;

const STOP_WORDS = new Set(
  "a an and are as at be by for from has have in is it its of on or that the this to was will with you your i me my we our please".split(
    " ",
  ),
);

/** The words of a title that carry its meaning: lower case, no punctuation, no stop words. */
export function words(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .split(" ")
      .filter((w) => w && !STOP_WORDS.has(w)),
  );
}

/** A title without its addresses and pull requests, which are matched as references. */
const prose = (title: string) =>
  title.replace(/https?:\/\/\S+/g, " ").replace(/[\w./-]*#\d+/g, " ");

/**
 * The names in a title: a product or a person. A word counts when it starts
 * with a capital and is not the first word. Short all-capital words such as
 * "PR" name nothing. A repository is not a name here: asks about one
 * repository are usually different asks, and a pull request in it is
 * matched as a reference.
 */
export function names(title: string): Set<string> {
  return new Set(
    prose(title)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(
        (t, i) => i > 0 && /^\p{Lu}\p{L}/u.test(t) && !/^\p{Lu}{1,4}$/u.test(t),
      )
      .map((t) => t.toLowerCase())
      .filter((t) => !STOP_WORDS.has(t)),
  );
}

/** What a text names that identifies one piece of work. */
export interface Refs {
  /** Pull requests, as "owner/repo#12", "repo#12", or "#12" when no repository is named. */
  prs: Set<string>;
  /** Tracker keys, such as "PROJ-12". */
  keys: Set<string>;
  urls: Set<string>;
}

const NOT_A_REPO = new Set(["pr", "prs", "issue", "pull", "ticket"]);

/** Names of standards that look like ticket keys, such as UTF-8 and SHA-256. */
const NOT_A_KEY = new Set([
  "AES",
  "GPT",
  "HTTP",
  "ISO",
  "MD",
  "SHA",
  "SSL",
  "TLS",
  "UTC",
  "UTF",
]);

/** The pull requests, ticket keys and addresses a text names. */
export function refs(text: string): Refs {
  const prs = new Set<string>();
  const urls = new Set<string>();
  for (const [url] of text.matchAll(/https?:\/\/[^\s)>\]]+/g)) {
    const clean = url.replace(/[.,;:]+$/, "").replace(/\/$/, "");
    const pull = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(clean);
    if (pull) prs.add(`${pull[1]!.toLowerCase()}#${pull[2]}`);
    else urls.add(clean.toLowerCase());
  }
  const rest = text.replace(/https?:\/\/\S+/g, " ");
  for (const m of rest.matchAll(/((?:[\w.-]+\/)?[\w.-]+)?#(\d+)\b/g)) {
    const named = (m[1] ?? "").toLowerCase();
    // "PR#12" names a pull request and no repository.
    prs.add(`${NOT_A_REPO.has(named) ? "" : named}#${m[2]}`);
  }
  for (const m of rest.matchAll(/\b(?:PR|pull request)\s+(\d+)\b/gi))
    prs.add(`#${m[1]}`);
  const keys = new Set(
    [...rest.matchAll(/\b([A-Z][A-Z0-9]+)-\d+\b/g)]
      .filter((m) => !NOT_A_KEY.has(m[1]!))
      .map((m) => m[0]),
  );
  return { prs, keys, urls };
}

const number = (pr: string) => pr.slice(pr.indexOf("#"));
const repo = (pr: string) => pr.slice(0, pr.indexOf("#"));

/**
 * Whether two repository names can be one repository. Many texts leave the
 * owner out, so owners are compared only when both names have one.
 */
const sameRepo = (a: string, b: string) =>
  a.includes("/") && b.includes("/")
    ? a === b
    : a.split("/").at(-1) === b.split("/").at(-1);

/** Two pull request names are one when the numbers match and the repositories do not differ. */
const samePr = (a: string, b: string) =>
  number(a) === number(b) &&
  (!repo(a) || !repo(b) || sameRepo(repo(a), repo(b)));

const overlap = (a: Set<string>, b: Set<string>) =>
  [...a].some((x) => b.has(x));

/** The share of words two titles have in common, 0 to 1. */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const both = [...a].filter((x) => b.has(x)).length;
  return both / (a.size + b.size - both);
}

/**
 * What a title quotes: text of two words or more in double quotes or
 * backticks, such as "wrap up", and slash commands with a plugin, such as
 * /commander:wrap. Lower case, with one space between words. One quoted
 * word, such as "OK", is in too many asks to tell them apart.
 */
export function quoted(title: string): Set<string> {
  const out = new Set<string>();
  for (const m of title.matchAll(/["“”`]([^"“”`]{3,60})["“”`]/g)) {
    const phrase = m[1]!
      .toLowerCase()
      .replace(/[^\p{L}\p{N}/:-]+/gu, " ")
      .trim();
    if (phrase.includes(" ")) out.add(phrase);
  }
  for (const m of title.matchAll(/(?<![\w/.])\/[a-z][\w-]*:[\w-]+/gi))
    out.add(m[0].toLowerCase());
  return out;
}

/**
 * Whether two to-dos are the same ask. A shared pull request, ticket key or
 * address makes them the same. Pull requests or ticket keys on both sides
 * with none in common keep them apart, however alike the words are.
 * Otherwise a phrase or command that both quote makes them the same, and
 * then the words decide: enough of them in common, or a shared name and one
 * more shared word outside it.
 */
export function sameAsk(a: string, b: string): boolean {
  const ra = refs(a);
  const rb = refs(b);
  const sharedPr = [...ra.prs].some((x) =>
    [...rb.prs].some((y) => samePr(x, y)),
  );
  if (sharedPr || overlap(ra.keys, rb.keys) || overlap(ra.urls, rb.urls))
    return true;
  if ((ra.prs.size && rb.prs.size) || (ra.keys.size && rb.keys.size))
    return false;
  if (overlap(quoted(a), quoted(b))) return true;
  const wa = words(a);
  const wb = words(b);
  if (jaccard(wa, wb) >= SAME_ABOVE) return true;
  // Two asks about the same named thing are one ask even in other words, when
  // they also share a word that is not part of the name.
  const nb = names(b);
  const sharedNames = new Set([...names(a)].filter((n) => nb.has(n)));
  if (!sharedNames.size) return false;
  const pb = words(prose(b));
  return [...words(prose(a))].some((w) => pb.has(w) && !sharedNames.has(w));
}

/**
 * A to-do's text as recording compares it: lower case, one space between
 * words, no emphasis marks, straight quotes, no "please" in front and no
 * full stop at the end.
 */
export function normalAsk(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\*\*|[*`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^please,?\s+/, "")
    .replace(/[.!\s]+$/, "");
}

/**
 * Whether two to-dos are the same text. Recording uses this and not
 * `sameAsk`, so a to-do is never filed on an ask that only looks like it.
 */
export const sameText = (a: string, b: string) => normalAsk(a) === normalAsk(b);

/**
 * Whether two to-dos name different work for certain: each names a pull
 * request with its repository, or a ticket key, and they have none in
 * common.
 */
export function conflicts(a: string, b: string): boolean {
  const ra = refs(a);
  const rb = refs(b);
  const qa = [...ra.prs].filter(repo);
  const qb = [...rb.prs].filter(repo);
  return (
    (qa.length > 0 &&
      qb.length > 0 &&
      !qa.some((x) => qb.some((y) => samePr(x, y)))) ||
    (ra.keys.size > 0 && rb.keys.size > 0 && !overlap(ra.keys, rb.keys))
  );
}

/** A leading client or product name, such as "Acme: ", which a session that passes an ask on puts in front. */
const NAMED = /^([\p{L}][\p{L}\p{N} .&-]{0,30}):\s+/u;
/** The reason in brackets at the end of a to-do, such as "(identity: ...)". */
const REASON = /\s*\((?:identity|money|judgement|judgment)\b[^()]*\)$/;

/** A to-do's leading name, lower case, or "" when it has none. */
const nameOf = (text: string) => NAMED.exec(normalAsk(text))?.[1] ?? "";

/** A to-do's text without a leading name and without the reason at the end. */
const core = (text: string) =>
  normalAsk(normalAsk(text).replace(NAMED, "").replace(REASON, ""));

/**
 * Whether two to-dos have the same words, but for a leading name that only
 * one of them has, or that both share, and the reason in brackets. A relay
 * that puts "Acme:" in front of a worker's ask has the same words, and
 * "Staging: run it" and "Production: run it" do not.
 */
export function sameWords(a: string, b: string): boolean {
  if (sameText(a, b)) return true;
  const na = nameOf(a);
  const nb = nameOf(b);
  if (na && nb && na !== nb) return false;
  const ca = core(a);
  return !!ca && ca === core(b);
}

/** The first word of what a to-do asks for, such as "approve" or "merge". */
const verbOf = (text: string) => [...words(core(text))][0] ?? "";

/**
 * Whether two to-dos are about the same thing, as recording and the sweep
 * match them. They are when they have the same words (see `sameWords`), or
 * when they name the same pull request with its repository, the same
 * ticket key or the same address, nothing tells them apart (see
 * `conflicts`), and they ask for it with the same first word, so "Approve
 * acme/app#9" and "Decide whether to revert acme/app#9" stay apart. Words
 * that only look alike never make them the same: that is `sameAsk`, which
 * only the pages use.
 */
export function sameSubject(a: string, b: string): boolean {
  if (sameWords(a, b)) return true;
  if (conflicts(a, b) || !sameRef(a, b)) return false;
  const va = verbOf(a);
  return !!va && va === verbOf(b);
}

/** The text of a waiting item that matching reads. */
export const askOf = (item: { title: string; ask?: string }) =>
  item.ask ?? item.title;

/** Whether two to-dos name the same pull request, ticket key or address. */
export function sameRef(a: string, b: string): boolean {
  const ra = refs(a);
  const rb = refs(b);
  return (
    [...ra.prs].some(
      (x) => repo(x) && [...rb.prs].some((y) => repo(y) && samePr(x, y)),
    ) ||
    overlap(ra.keys, rb.keys) ||
    overlap(ra.urls, rb.urls)
  );
}

const WRAP_ASK =
  /^(?:please\s+)?(?:say|type|reply|send)\s+["“`]?(?:wrap(?:\s|-)?up|\/commander:wrap|\/wrap:day)(?![\w-])/i;

/**
 * Whether a to-do only asks the operator to start the end-of-day wrap, such
 * as: Say "wrap up" when you are done. An ask that names a pull request, a
 * ticket or an address asks for more than that.
 */
export function isWrapAsk(text: string): boolean {
  const named = refs(text);
  return (
    !named.prs.size &&
    !named.keys.size &&
    !named.urls.size &&
    WRAP_ASK.test(text.trim())
  );
}

/** One open task that waits on the operator. */
export interface Waiting {
  id: string;
  title: string;
  /** The whole ask when the title is a shortened form of it. Matching reads this. */
  ask?: string;
  clientId: string;
  /** The day it started to wait, YYYY-MM-DD. */
  since: string;
  /** The sessions that raised it. */
  raisedBy: string[];
  /** True when a worker cannot go on until it is answered. */
  blocking: boolean;
  /** The day the task is planned for, when it has one. */
  scheduledFor?: string;
}

/** The asks of one client that a page leaves out, and the day they come back. */
export interface Held {
  clientId: string;
  /** The client's name, when the config has one. */
  clientName?: string;
  count: number;
  /** The first day one of them is due again, YYYY-MM-DD. */
  until: string;
}

/**
 * Split asks into those a page shows and those it holds back. An ask is
 * held when its client is off on `day`, until the day `backOn` gives, or
 * when it is planned for a day after `day`, until that day. `day` is the
 * day the answers are needed for: the brief's own day, and the next working
 * day for the wrap. `held` has one entry per client, in the clients' order.
 */
export function hold<T extends { clientId: string; scheduledFor?: string }>(
  items: readonly T[],
  day: string,
  backOn: (clientId: string) => null | string,
): { shown: T[]; held: Held[] } {
  const shown: T[] = [];
  const held = new Map<string, Held>();
  for (const item of items) {
    const until =
      backOn(item.clientId) ??
      (item.scheduledFor && item.scheduledFor > day ? item.scheduledFor : null);
    if (!until) {
      shown.push(item);
      continue;
    }
    const entry = held.get(item.clientId);
    if (entry) {
      entry.count += 1;
      if (until < entry.until) entry.until = until;
    } else
      held.set(item.clientId, { clientId: item.clientId, count: 1, until });
  }
  return { shown, held: [...held.values()] };
}

/** Asks that are the same, shown as one row. */
export interface Cluster {
  /** The oldest task's title. */
  title: string;
  clientIds: string[];
  since: string;
  raisedBy: string[];
  blocking: boolean;
  ids: string[];
}

/**
 * Group the same asks. Inside a client the full test applies. Across
 * clients only a shared pull request with its repository, ticket key or
 * address joins two asks, because alike words in two clients are usually
 * two pieces of work.
 */
export function cluster(items: readonly Waiting[]): Cluster[] {
  const groups: Waiting[][] = [];
  for (const item of [...items].sort((a, b) =>
    a.since.localeCompare(b.since),
  )) {
    // One match lets an item in, unless it names other work than a member does.
    const home = groups.find(
      (group) =>
        group.some((other) =>
          other.clientId === item.clientId
            ? sameAsk(askOf(other), askOf(item))
            : sameRef(askOf(other), askOf(item)),
        ) && !group.some((other) => conflicts(askOf(other), askOf(item))),
    );
    if (home) home.push(item);
    else groups.push([item]);
  }
  return groups
    .map((group) => ({
      title: group[0]!.title,
      clientIds: [...new Set(group.map((g) => g.clientId))],
      since: group[0]!.since,
      raisedBy: [...new Set(group.flatMap((g) => g.raisedBy))],
      blocking: group.some((g) => g.blocking),
      ids: group.map((g) => g.id),
    }))
    .sort(
      (a, b) =>
        Number(b.blocking) - Number(a.blocking) ||
        a.since.localeCompare(b.since) ||
        a.title.localeCompare(b.title),
    );
}

/** Where an ask stands: still open, or decided in one of four ways. */
export type AskStatus = "open" | "done" | "dropped" | "moved" | "unblocked";

/** One task that waits or waited on the operator, with where it stands. */
export interface Tracked extends Waiting {
  status: AskStatus;
  /** The day it was moved to, when the status is "moved". */
  movedTo?: string;
  /** What was decided, or the newest note on the task. */
  comment?: string;
}

/** Where a task of the day's order stands once it is done, dropped or moved. */
export interface Decided {
  status: Exclude<AskStatus, "open">;
  movedTo?: string;
  comment?: string;
}

/** One row of the Decide table: an ask, where it stands and what was said about it. */
export interface Ask extends Cluster {
  status: AskStatus;
  movedTo?: string;
  comment?: string;
  /** True when the ask was added after the brief ran. */
  added?: boolean;
}

/**
 * Where a task that waited on the operator stands on a day. The first rule
 * that fits decides: done, dropped, scheduled after the day, no longer
 * waiting on the operator, and otherwise open.
 */
export function statusOf(
  task: { state: string; scheduledFor?: string | null },
  day: string,
  waits: boolean,
): AskStatus {
  if (task.state === "done") return "done";
  if (task.state === "dropped") return "dropped";
  if (task.scheduledFor && task.scheduledFor > day) return "moved";
  return waits ? "open" : "unblocked";
}

const DECISION = /^Decision:\s*/i;

/** Whether a log note records a decision of the operator. */
export const isDecision = (note: string) => DECISION.test(note.trim());

/**
 * The comment for an ask, from its task's log, oldest note first. The newest
 * note that starts with "Decision:" is used, without those words. With none,
 * the newest note is used. Notes that only name another session that raised
 * the ask are passed over.
 */
export function commentOf(log: readonly { note?: string | null }[]): string {
  const notes = log
    .map((entry) => (entry.note ?? "").trim())
    .filter(
      (note) => note && !/^(?:Also raised by|Asked again by) /.test(note),
    );
  const decision = notes.findLast((note) => DECISION.test(note));
  return (decision ?? notes.at(-1) ?? "").replace(DECISION, "");
}

/** Which decided status a row shows when its tasks differ. */
const DECIDED: readonly AskStatus[] = ["done", "moved", "unblocked", "dropped"];

/** One row from the tasks that make it up. The oldest task gives the title. */
function rowOf(members: readonly Tracked[], added: boolean): Ask {
  const [row] = cluster(members);
  const status = members.some((m) => m.status === "open")
    ? "open"
    : DECIDED.find((s) => members.some((m) => m.status === s))!;
  const same = members.filter((m) => m.status === status);
  const movedTo = same
    .map((m) => m.movedTo ?? "")
    .sort()
    .at(-1);
  const comment =
    same.find((m) => m.comment)?.comment ??
    members.find((m) => m.comment)?.comment;
  return {
    ...row!,
    clientIds: [...new Set(members.map((m) => m.clientId))],
    raisedBy: [...new Set(members.flatMap((m) => m.raisedBy))],
    blocking: members.some((m) => m.blocking),
    ids: members.map((m) => m.id),
    status,
    ...(status === "moved" && movedTo ? { movedTo } : {}),
    ...(comment ? { comment } : {}),
    ...(added ? { added: true } : {}),
  };
}

/**
 * The rows of the Decide table. A row the brief started with keeps its
 * tasks, and so does a row added by an earlier refresh, so a decided ask
 * never takes in a new one that reads alike. Tasks in neither are new: the
 * same asks among them are one row. A row is open while one of its tasks
 * is. Open rows come first, then decided ones.
 */
export function asks(
  items: readonly Tracked[],
  atBrief: readonly (readonly string[])[],
  earlier: readonly (readonly string[])[] = [],
): Ask[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const used = new Set<string>();
  const take = (ids: readonly string[]) => {
    const members = ids
      .filter((id) => !used.has(id))
      .map((id) => byId.get(id))
      .filter((m): m is Tracked => !!m);
    for (const m of members) used.add(m.id);
    return members;
  };
  const rows: Ask[] = [];
  for (const ids of atBrief) {
    const members = take(ids);
    if (members.length) rows.push(rowOf(members, false));
  }
  for (const ids of earlier) {
    const members = take(ids);
    if (members.length) rows.push(rowOf(members, true));
  }
  for (const row of cluster(items.filter((item) => !used.has(item.id))))
    rows.push(rowOf(take(row.ids), true));
  return [
    ...rows.filter((r) => r.status === "open"),
    ...rows.filter((r) => r.status !== "open"),
  ];
}

const BLOCKS =
  /\b(block(?:s|ed|ing)?|cannot (?:go on|continue|proceed|merge|finish)|can't (?:go on|continue|proceed|merge|finish)|waiting on you|until you)\b/i;

/** Whether a to-do's words say a worker cannot go on without it. */
export const blocks = (text: string) => BLOCKS.test(text);

/** A line without its Markdown heading marks and emphasis, as the closing hook reads it. */
const bare = (line: string) =>
  line
    .replace(/^\s*#{1,6}\s*/, "")
    .replace(/\*\*|__|[*_`]/g, "")
    .trim();
const HEADING = /^to do\s*(?::.*)?$/i;
const ITEM = /^\s*(?:\d+[.)]|[-*•])\s+(.*\S)\s*$/;
const DECIDE = /^(?:\*\*|#+\s*)?(?:decide|decisions?)\b/i;

/**
 * The items of the To do list a reply ends with, each as one line of plain
 * text. Lines indented under an item belong to it. Nothing is returned for
 * a reply with no To do heading.
 */
export function toDoItems(reply: string): string[] {
  const lines = reply.trimEnd().split("\n");
  let heading = -1;
  lines.forEach((line, i) => {
    if (HEADING.test(bare(line))) heading = i;
  });
  if (heading < 0) return [];
  const items: string[] = [];
  for (const line of lines.slice(heading + 1)) {
    if (DECIDE.test(line.trim())) break;
    // An indented line belongs to the item above it, also when it is a list item itself.
    if (/^\s{2,}\S/.test(line) && items.length) {
      items[items.length - 1] +=
        ` ${line.trim().replace(/^(?:\d+[.)]|[-*•])\s+/, "")}`;
      continue;
    }
    const item = ITEM.exec(line);
    if (item) items.push(item[1]!);
  }
  return items
    .map((text) =>
      text
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1 $2")
        // Emphasis marks go; an underscore inside a name stays.
        .replace(/\*\*|[*`]|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

/** A title short enough for the task list, cut at a word. */
export function titleOf(item: string, max = 140): string {
  if (item.length <= max) return item;
  const cut = item.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30)).trimEnd()}…`;
}

/** An ask closed today, as the evening page lists it. */
export interface ClosedAsk {
  title: string;
  clientId: string;
}

/**
 * The waiting list for a page rendered again after the wrap ran. `current`
 * is the list read now. An ask that was on the stored list and is gone now
 * joins the asks done today when `isDone` says its task is done, so an ask
 * that an agent closed after the wrap shows as done, and one that was
 * dropped leaves the page.
 */
export function refreshWaiting(
  stored: { waiting?: Cluster[]; waitingDone?: ClosedAsk[] },
  current: Cluster[],
  isDone: (id: string) => boolean,
): { waiting: Cluster[]; waitingDone: ClosedAsk[] } {
  const open = new Set(current.flatMap((c) => c.ids));
  const waitingDone = [...(stored.waitingDone ?? [])];
  for (const was of stored.waiting ?? []) {
    if (was.ids.some((id) => open.has(id))) continue;
    const clientId = was.clientIds[0] ?? "";
    const listed = waitingDone.some(
      (d) => d.title === was.title && d.clientId === clientId,
    );
    if (!listed && was.ids.some(isDone))
      waitingDone.push({ title: was.title, clientId });
  }
  return { waiting: current, waitingDone };
}
