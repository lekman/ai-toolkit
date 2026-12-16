/**
 * The rules behind /commander:brief respond, with no file or network access:
 * which asks the evidence has already answered, what each agent is asked in
 * the roll call, and in which order the rest go to the operator.
 */
import type { Landed } from "./prs-io.ts";

import { addDays } from "./model.ts";
import {
  alsoRaisedBy,
  asWaiting,
  type Full,
  isToDo,
  raisedBy,
} from "./waiting-io.ts";
import {
  type Ask,
  askOf,
  isDecision,
  refs,
  statusOf,
  type Waiting,
  words,
} from "./waiting.ts";

/** The longest note the task database takes. */
export const NOTE_MAX = 160;

/** A decision as a log note: it starts with "Decision:" and is cut to what the database takes. */
export function decisionNote(text: string, from?: string): string {
  const tail = from ? ` (says ${from})` : "";
  const note = `Decision: ${text.replace(/^Decision:\s*/i, "").trim()}`;
  return note.length + tail.length <= NOTE_MAX
    ? note + tail
    : `${note.slice(0, NOTE_MAX - tail.length - 1).trimEnd()}…${tail}`;
}

/** How an ask leaves the list. Work that waited goes on, so only its block is taken off. */
export type Closing = "done" | "dropped" | "unblock";

/** One ask that the evidence answers, and what to write. */
export interface Closed {
  id: string;
  title: string;
  clientId: string;
  action: Closing;
  note: string;
  /** For a duplicate: the notes that go on the task that stays. */
  keep?: { id: string; notes: string[] };
}

/** How an answered ask is closed: a to-do is done, and work only stops waiting. */
export const closingOf = (task: Full, operator: string): Closing =>
  isToDo(task, operator) ? "done" : "unblock";

/** A decision that only puts the ask off. It does not answer it. */
const PUT_OFF =
  /\b(?:mov(?:e|ed)|postponed?|defer(?:red)?|later|wait(?:s|ing)?|on hold|hold|park(?:ed)?|keep|kept|not yet|tomorrow|next week|ask again)\b/i;

const LATER_STEP =
  "deploy|release|roll (?:back|out)|revert|publish|verify|confirm|decide|choose|pick|rotate|pay|sign|tell|send|switch|turn|grant";

/**
 * An ask for a step that a merge does not settle: a sentence or a clause
 * opens with that step, such as "merge #41; deploy it", or a word such as
 * "then" says that more follows.
 */
const AFTER_MERGE = new RegExp(
  `(?:^\\W*|[;,.:!?(–—\\n]\\s*)(?:please )?(?:${LATER_STEP})\\b|\\b(?:after|once|then)\\b|\\band (?:${LATER_STEP})\\b`,
  "i",
);

/** The GitHub pull requests and issues a task links or names, as "owner/repo#12" where the owner is known. `repos` are repositories that a name without its owner can mean. */
export function githubRefs(
  task: Full,
  repos: readonly string[] = [],
): string[] {
  const named = refs(`${task.title} ${task.summary ?? ""}`);
  const issues = [...named.urls]
    .map((url) =>
      /^https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)/.exec(url),
    )
    .filter((m) => m !== null)
    .map((m) => `${m[1]}#${m[2]}`);
  const all = [
    ...new Set(
      [...(task.pullRequests ?? []), ...named.prs, ...issues].map((r) =>
        withOwner(r.toLowerCase(), repos),
      ),
    ),
  ];
  const full = all.filter((r) => /^[^/#]+\/[^/#]+#/.test(r));
  // "#41" beside "acme/app#41" is the same one. A short name on its own stays, and nothing can look it up.
  return all.filter(
    (r) =>
      full.includes(r) ||
      !full.some((f) => f.endsWith(r.startsWith("#") ? r : `/${r}`)),
  );
}

/** "app#41" as "acme/app#41", when exactly one known repository has that name. */
function withOwner(ref: string, repos: readonly string[]): string {
  const [name, number] = ref.split("#");
  if (!name || name.includes("/")) return ref;
  const found = new Set(
    repos.map((r) => r.toLowerCase()).filter((r) => r.endsWith(`/${name}`)),
  );
  return found.size === 1 ? `${[...found][0]}#${number}` : ref;
}

/** The newest decision on a task, when it was made since the ask began and does not put it off. */
function decided(task: Full, since: string): string | null {
  const last = (task.log ?? []).findLast((e) => isDecision(e.note ?? ""));
  if (!last?.note || PUT_OFF.test(last.note)) return null;
  return (last.at ?? "").slice(0, 10) >= since ? last.note : null;
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}#/]+/gu, " ")
    .trim();

/** The fewest words that make a text so specific that two clients do not both have it. */
const SPECIFIC = 8;

/**
 * Whether two asks have the same text. A short text must be the same to the
 * letter and for one client. A long one may be filed under two clients and
 * may have one word more than the other. A word that differs, such as the
 * environment or the month, makes two asks.
 */
function sameText(a: Waiting, b: Waiting): boolean {
  if (a.clientId === b.clientId && plain(askOf(a)) === plain(askOf(b)))
    return true;
  const [few, many] = [words(askOf(a)), words(askOf(b))].sort(
    (x, y) => x.size - y.size,
  ) as [Set<string>, Set<string>];
  return (
    few.size >= SPECIFIC &&
    many.size - few.size <= 1 &&
    [...few].every((w) => many.has(w))
  );
}

/**
 * The open asks that need no answer, with how each is closed:
 *
 * 1. A note that starts with "Decision:" was logged since the ask began, and
 *    does not put it off.
 * 2. Every pull request it links or names has merged and every issue has
 *    closed, all since the ask began. An ask about a step after the merge,
 *    such as a deploy, stays open.
 * 3. An older open ask has the same text (see `sameText`). The oldest
 *    stays and takes over the names of the sessions that raised it. A task
 *    somebody has started is never dropped.
 */
export function answered(
  open: readonly Full[],
  operator: string,
  landed: (ref: string) => Landed,
  repos: readonly string[] = [],
): Closed[] {
  const out: Closed[] = [];
  const left: { task: Full; ask: Waiting }[] = [];
  for (const task of open) {
    const ask = asWaiting(task, operator);
    if (!ask) continue;
    const base = {
      id: task.id,
      title: task.title,
      clientId: task.clientId,
      action: closingOf(task, operator),
    };
    const decision = decided(task, ask.since);
    if (decision) {
      out.push({ ...base, note: decisionNote(decision) });
      continue;
    }
    const named = githubRefs(task, repos);
    const states = AFTER_MERGE.test(askOf(ask))
      ? []
      : named.map((ref) => ({ ref, state: landed(ref) }));
    if (
      states.length &&
      states.every((s) => s.state && s.state.at.slice(0, 10) >= ask.since)
    ) {
      const what = states.map(
        (s) =>
          `${s.ref} was ${s.state!.kind === "issue" ? "closed" : "merged"} on ${s.state!.at.slice(0, 10)}`,
      );
      out.push({ ...base, note: decisionNote(`${what.join(", ")}.`) });
      continue;
    }
    left.push({ task, ask });
  }

  const kept: { task: Full; ask: Waiting }[] = [];
  const age = (t: Full) => `${t.createdAt ?? t.blockedOn?.since ?? ""} ${t.id}`;
  for (const entry of left.sort((a, b) =>
    age(a.task).localeCompare(age(b.task)),
  )) {
    const first = kept.find((k) => sameText(k.ask, entry.ask));
    if (!first || entry.task.state !== "todo" || entry.task.claimedBy) {
      kept.push(entry);
      continue;
    }
    const known = new Set(first.ask.raisedBy);
    const added = raisedBy(entry.task).filter((name) => !known.has(name));
    first.ask.raisedBy.push(...added);
    out.push({
      id: entry.task.id,
      title: entry.task.title,
      clientId: entry.task.clientId,
      action: "dropped",
      note: decisionNote(`same ask as ${first.task.id}, which stays open.`),
      keep: { id: first.task.id, notes: added.map(alsoRaisedBy) },
    });
  }
  return out;
}

/** Whether a task waits on the operator and is due on the list today. */
export const isOpenAsk = (task: Full, operator: string, date: string) =>
  asWaiting(task, operator) !== null && statusOf(task, date, true) === "open";

/** One ask as the roll call and the questions show it. */
export interface OpenAsk {
  ids: string[];
  title: string;
  /** The whole ask, when the title is a short form of it. */
  ask?: string;
  clientIds: string[];
  client: string;
  since: string;
  raisedBy: string[];
  blocking: boolean;
  /** It is about money. */
  money: boolean;
  /** The earliest day one of its tasks is due. */
  due?: string;
}

const MONEY =
  /\(money\b|[£$€]\s?\d|\b(?:pay(?:ment|ments|ing)?|invoices?|expenses?|budgets?|costs?|prices?|quotes?|fees?|tax|renew\w*|subscriptions?)\b/i;

/** An ask only the operator's own account, sign-in or signature can settle, as its closing words say. */
const IDENTITY = /\(identity\b/i;

/** An open row of the Decide table with what its tasks add to it. */
export function openAsk(
  row: Ask,
  tasks: readonly Full[],
  nameOf: (clientId: string) => string,
): OpenAsk {
  const texts = tasks.map((t) => {
    const full = / In full: ([\s\S]+)$/.exec(t.summary ?? "")?.[1];
    return full ?? t.title;
  });
  const due = tasks
    .map((t) => t.due ?? "")
    .filter(Boolean)
    .sort()[0];
  const first = texts[0];
  return {
    ids: row.ids,
    title: row.title,
    ...(first && first !== row.title ? { ask: first } : {}),
    clientIds: row.clientIds,
    client: row.clientIds.map(nameOf).join(", "),
    since: row.since,
    raisedBy: row.raisedBy,
    blocking: row.blocking,
    money: texts.some((t) => MONEY.test(t)),
    ...(due ? { due } : {}),
  };
}

/** A due date this close puts an ask beside the ones about money. */
const DUE_SOON_DAYS = 7;

/** The order asks go to the operator in: what blocks a worker, then money and deadlines, then the oldest. */
export function inOrder(open: readonly OpenAsk[], date: string): OpenAsk[] {
  const soon = addDays(date, DUE_SOON_DAYS);
  const pressing = (a: OpenAsk) => a.money || (!!a.due && a.due <= soon);
  return [...open].sort(
    (a, b) =>
      Number(b.blocking) - Number(a.blocking) ||
      Number(pressing(b)) - Number(pressing(a)) ||
      a.since.localeCompare(b.since) ||
      a.title.localeCompare(b.title),
  );
}

/** The most questions one AskUserQuestion call takes. */
const PER_CALL = 4;

/**
 * The open asks, split by how they reach the operator. An ask for a
 * card-only client keeps its words out of this session, so it carries only
 * its ids and goes through /commander:ask.
 */
export function split(
  open: readonly OpenAsk[],
  date: string,
  isCardOnly: (clientId: string) => boolean,
): {
  questions: OpenAsk[][];
  toDo: OpenAsk[];
  cardOnly: Pick<OpenAsk, "ids" | "client" | "since" | "blocking">[];
} {
  const ordered = inOrder(open, date);
  const hidden = (a: OpenAsk) => a.clientIds.some(isCardOnly);
  const shown = ordered.filter((a) => !hidden(a));
  const isAct = (a: OpenAsk) => IDENTITY.test(a.ask ?? a.title);
  const ask = shown.filter((a) => !isAct(a));
  const questions: OpenAsk[][] = [];
  for (let at = 0; at < ask.length; at += PER_CALL)
    questions.push(ask.slice(at, at + PER_CALL));
  return {
    questions,
    toDo: shown.filter(isAct),
    cardOnly: ordered
      .filter(hidden)
      .map(({ ids, client, since, blocking }) => ({
        ids,
        client,
        since,
        blocking,
      })),
  };
}

/** The open asks each agent raised, by agent. `skip` names senders that nobody can ask, such as the commander. */
export function byAgent(
  open: readonly OpenAsk[],
  skip: readonly string[],
): Map<string, OpenAsk[]> {
  const out = new Map<string, OpenAsk[]>();
  const left = new Set(skip.map((s) => s.trim().toLowerCase()));
  for (const ask of open)
    for (const agent of ask.raisedBy)
      if (!left.has(agent.trim().toLowerCase()))
        out.set(agent, [...(out.get(agent) ?? []), ask]);
  return out;
}

/** The id that a roll call and its replies carry, such as "RESPOND-1216". */
export const rollCallId = (date: string) =>
  `RESPOND-${date.slice(5).replace("-", "")}`;

/** The one message an agent gets: its open asks, and how to say which are answered. */
export function rollCallText(input: {
  asks: readonly OpenAsk[];
  operator: string;
  commander: string;
  /** The commander's Herdr address, or null to have the reply sent as a message. */
  address: string | null;
  date: string;
  isCardOnly: (clientId: string) => boolean;
}): string {
  const id = rollCallId(input.date);
  const reply = (words: string) =>
    input.address
      ? `hc send ${input.address} "${id} ${words}"`
      : `/commander:ask message to ${input.commander}: "${id} ${words}"`;
  const lines = input.asks.map(
    (a, i) =>
      `${i + 1}. ${a.clientIds.some(input.isCardOnly) ? "" : `${a.title} `}(task ${a.ids.join(", ")})`,
  );
  return [
    `${id} from ${input.commander}: which of your asks to ${input.operator} are already answered?`,
    "",
    ...lines,
    "",
    "Name only those that are answered or no longer needed, from what you can see now. Change no task and start no work for this.",
    `Reply with: ${reply("ANSWERED: <task id> <what was decided>; <task id> <what was decided>")}`,
    `If none are: ${reply("NONE")}`,
  ].join("\n");
}

/** Whether respond has run since the day's brief did. Both are written as "YYYY-MM-DD HH:MM UTC". */
export const ranSince = (
  lastRun: string | undefined,
  generatedAt: string,
): boolean => !!lastRun && lastRun >= generatedAt;
