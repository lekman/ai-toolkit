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
  /** Pull requests, as "owner/repo#12" or "#12" when no repository is named. */
  prs: Set<string>;
  /** Tracker keys, such as "PROJ-12". */
  keys: Set<string>;
  urls: Set<string>;
}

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
  for (const m of rest.matchAll(/(?:([\w.-]+\/[\w.-]+))?#(\d+)\b/g))
    prs.add(`${(m[1] ?? "").toLowerCase()}#${m[2]}`);
  for (const m of rest.matchAll(/\b(?:PR|pull request)\s+(\d+)\b/gi))
    prs.add(`#${m[1]}`);
  const keys = new Set(
    [...rest.matchAll(/\b[A-Z][A-Z0-9]+-\d+\b/g)].map((m) => m[0]),
  );
  return { prs, keys, urls };
}

const number = (pr: string) => pr.slice(pr.indexOf("#"));
const repo = (pr: string) => pr.slice(0, pr.indexOf("#"));

/** Two pull request names are one when the numbers match and the repositories do not differ. */
const samePr = (a: string, b: string) =>
  number(a) === number(b) && (!repo(a) || !repo(b) || repo(a) === repo(b));

const overlap = (a: Set<string>, b: Set<string>) =>
  [...a].some((x) => b.has(x));

/** The share of words two titles have in common, 0 to 1. */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const both = [...a].filter((x) => b.has(x)).length;
  return both / (a.size + b.size - both);
}

/**
 * Whether two to-dos are the same ask. A shared pull request, ticket key or
 * address makes them the same. Pull requests or ticket keys on both sides
 * with none in common keep them apart, however alike the words are.
 * Otherwise the words decide: enough of them in common, or a shared name
 * and one more shared word outside it.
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
    (qa.length > 0 && qb.length > 0 && !qa.some((x) => qb.includes(x))) ||
    (ra.keys.size > 0 && rb.keys.size > 0 && !overlap(ra.keys, rb.keys))
  );
}

/** The text of a waiting item that matching reads. */
export const askOf = (item: { title: string; ask?: string }) =>
  item.ask ?? item.title;

/** Whether two to-dos name the same pull request, ticket key or address. */
export function sameRef(a: string, b: string): boolean {
  const ra = refs(a);
  const rb = refs(b);
  return (
    [...ra.prs].some((x) => repo(x) && [...rb.prs].some((y) => x === y)) ||
    overlap(ra.keys, rb.keys) ||
    overlap(ra.urls, rb.urls)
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
