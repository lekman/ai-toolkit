/**
 * questions-logic — the commander's question list: one entry for each open
 * question or confirmation for the operator, however many sessions ask it.
 * No file, process or network access here; `questions.ts` does that.
 *
 * The task database holds work only. A question is not a task: it is an
 * entry here, and it leaves the list when it is answered or its work no
 * longer needs it.
 */
import { sameSubject, type Waiting } from "./day/waiting.ts";

/** One session that asked an entry's question, in its own words. */
export interface Asker {
  session: string;
  at: string;
  text: string;
  /** The handoff the question came with, such as H-1223-4. */
  handoff?: string;
}

/** An open question or confirmation for the operator. */
export interface Entry {
  id: string;
  client: string;
  /** The question or act, as the first session asked it. */
  text: string;
  recommended?: string;
  /** The work that waits for the answer. */
  holdsUp?: string;
  /** A task in the task database whose work waits for the answer. */
  task?: string;
  /** A pull request whose merge settles the entry, as owner/repo#number. */
  pr?: string;
  askers: Asker[];
  since: string;
  /** When to ask the operator again, as a date. */
  askAgain?: string;
  /** When the commander last checked the entry against its work. */
  checked?: string;
  /** Only the operator may answer it: money, credentials, customers, production or a permanent change. */
  ownerOnly: boolean;
}

/** How an entry left the list. */
export interface Closed {
  id: string;
  client: string;
  text: string;
  askers: string[];
  at: string;
  /** "operator", "commander", or "work" when its work settled it. */
  by: "commander" | "operator" | "work";
  /** The operator's words, the commander's answer with its rule, or the evidence. */
  answer: string;
}

export interface QuestionList {
  next: number;
  open: Entry[];
  closed: Closed[];
}

export const emptyList = (): QuestionList => ({
  next: 1,
  open: [],
  closed: [],
});

/** How many closed entries are kept. */
export const KEPT_CLOSED = 200;

/**
 * Words that make a question the operator's alone, whatever a standing
 * rule says: money, credentials, customers, production and changes that
 * cannot be undone in a few minutes.
 */
const OWNER_ONLY =
  /\b(?:money|pay|invoice|price|pricing|cost|budget|spend|refund|subscri|licen[cs]|purchas|buy|bought|credential|password|token|secret|api[- ]?key|sign[- ]?in|account|identit|customer|client-facing|production|delet|drop|destroy|purg|wip|remove the|permanen|irreversib|migrat|ruleset|permission|access)\w*|\bprod\b/i;

/** Whether a question may be answered only by the operator. */
export const isOwnerOnly = (text: string) => OWNER_ONLY.test(text);

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** The open entry a question joins: same client and the same subject, as to-dos match. */
export function matchOf(
  list: QuestionList,
  client: string,
  text: string,
): Entry | undefined {
  return list.open.find(
    (entry) =>
      norm(entry.client) === norm(client) &&
      (sameSubject(entry.text, text) ||
        entry.askers.some((asker) => sameSubject(asker.text, text))),
  );
}

export interface NewQuestion {
  client: string;
  text: string;
  session: string;
  at: string;
  recommended?: string;
  holdsUp?: string;
  task?: string;
  pr?: string;
  handoff?: string;
  askAgain?: string;
  ownerOnly?: boolean;
}

/**
 * Add a question to the list. A question that matches an open entry joins
 * it, with its session as one more asker, and fills fields the entry lacks.
 * Returns the entry and whether it joined one.
 */
export function addQuestion(
  list: QuestionList,
  q: NewQuestion,
): { entry: Entry; joined: boolean } {
  const asker: Asker = {
    session: q.session,
    at: q.at,
    text: q.text,
    ...(q.handoff ? { handoff: q.handoff } : {}),
  };
  const found = matchOf(list, q.client, q.text);
  const ownerOnly = q.ownerOnly ?? isOwnerOnly(q.text);
  if (found) {
    const same = found.askers.find(
      (a) =>
        norm(a.session) === norm(q.session) && norm(a.text) === norm(q.text),
    );
    if (!same) found.askers.push(asker);
    found.recommended ??= q.recommended;
    found.holdsUp ??= q.holdsUp;
    found.task ??= q.task;
    found.pr ??= q.pr;
    found.askAgain ??= q.askAgain;
    found.ownerOnly ||= ownerOnly;
    return { entry: found, joined: true };
  }
  const entry: Entry = {
    id: `Q${list.next}`,
    client: q.client,
    text: q.text,
    askers: [asker],
    since: q.at.slice(0, 10),
    ownerOnly,
    ...(q.recommended ? { recommended: q.recommended } : {}),
    ...(q.holdsUp ? { holdsUp: q.holdsUp } : {}),
    ...(q.task ? { task: q.task } : {}),
    ...(q.pr ? { pr: q.pr } : {}),
    ...(q.askAgain ? { askAgain: q.askAgain } : {}),
  };
  list.next += 1;
  list.open.push(entry);
  return { entry, joined: false };
}

/** Why an answer is refused, or null when it may close the entry. */
export function refusal(entry: Entry, by: Closed["by"]): null | string {
  if (by === "commander" && entry.ownerOnly)
    return `${entry.id} is the operator's to answer (money, credentials, customers, production or a permanent change). Ask the operator with AskUserQuestion.`;
  return null;
}

/** Close an open entry and keep it among the closed. Returns the closed record. */
export function closeEntry(
  list: QuestionList,
  id: string,
  by: Closed["by"],
  answer: string,
  at: string,
): Closed {
  const index = list.open.findIndex((e) => e.id === id);
  if (index < 0) throw new Error(`no open question ${id}`);
  const [entry] = list.open.splice(index, 1);
  const closed: Closed = {
    id: entry!.id,
    client: entry!.client,
    text: entry!.text,
    askers: [...new Set(entry!.askers.map((a) => a.session))],
    at,
    by,
    answer,
  };
  list.closed = [closed, ...list.closed].slice(0, KEPT_CLOSED);
  return closed;
}

/**
 * Fold an entry that asks the same as an older one into it: its askers,
 * and the task, pull request and owner-only mark the older one lacks. The
 * newer entry is closed as merged; its question stays open in the older.
 */
export function mergeEntries(
  list: QuestionList,
  id: string,
  into: string,
  at: string,
): { kept: Entry; dropped: Entry } {
  const dropped = list.open.find((e) => e.id === id);
  const kept = list.open.find((e) => e.id === into);
  if (!dropped || !kept)
    throw new Error(`no open question ${dropped ? into : id}`);
  for (const asker of dropped.askers)
    if (
      !kept.askers.some(
        (a) =>
          norm(a.session) === norm(asker.session) &&
          norm(a.text) === norm(asker.text),
      )
    )
      kept.askers.push(asker);
  kept.task ??= dropped.task;
  kept.pr ??= dropped.pr;
  kept.holdsUp ??= dropped.holdsUp;
  kept.ownerOnly ||= dropped.ownerOnly;
  closeEntry(list, id, "work", `merged into ${into}`, at);
  return { kept, dropped };
}

/** Whole days from one date to another, both YYYY-MM-DD. */
const daysBetween = (from: string, to: string) =>
  Math.floor((Date.parse(to) - Date.parse(from)) / 86_400_000);

/**
 * The entries the commander checks against their work today: open for a
 * day or more and not checked today, or due to be asked again.
 */
export function dueForCheck(list: QuestionList, day: string): Entry[] {
  return list.open.filter(
    (e) =>
      (daysBetween(e.since, day) >= 1 && e.checked !== day) ||
      (!!e.askAgain && e.askAgain <= day && e.checked !== day),
  );
}

const cell = (s: string | undefined) =>
  (s ?? "-")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\s+/g, " ")
    .trim() || "-";

const shortDate = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  return Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
};

/** The list as Markdown: the open entries, then what was answered recently. */
export function render(list: QuestionList, recent = 10): string {
  const lines = [
    "# Commander's question list",
    "",
    "Kept by the commander only, with `questions.ts`. One row per question, however many sessions ask it. The dashboard shows work, never questions.",
    "",
  ];
  if (!list.open.length) lines.push("No open questions.", "");
  else {
    lines.push(
      "| Id | Client | Question or act | Recommended | Holds up | Asked by | Since | Ask again |",
      "| --- | --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const e of list.open)
      lines.push(
        `| ${e.id}${e.ownerOnly ? " (operator)" : ""} | ${cell(e.client)} | ${cell(e.text)} | ${cell(e.recommended)} | ${cell(e.holdsUp ?? e.task ?? e.pr)} | ${cell([...new Set(e.askers.map((a) => a.session))].join(", "))} | ${shortDate(e.since)} | ${e.askAgain ? shortDate(e.askAgain) : "-"} |`,
      );
    lines.push("");
  }
  const shown = list.closed.slice(0, recent);
  if (shown.length) {
    lines.push("## Answered and closed", "");
    for (const c of shown)
      lines.push(
        `- ${shortDate(c.at.slice(0, 10))}, ${c.id}, by ${c.by}: ${c.text.replace(/\s+/g, " ")} → ${c.answer.replace(/\s+/g, " ")}`,
      );
    lines.push("");
  }
  return lines.join("\n");
}

/** The message that brings an answer back to a session that asked. */
export const answerMessage = (closed: Closed, asked: string) =>
  [
    `Answer to your question ${closed.id} (${closed.by === "operator" ? "the operator's own words" : closed.by === "commander" ? "answered by the commander" : "settled by its work"}):`,
    `Q: ${asked}`,
    `A: ${closed.answer}`,
  ].join("\n");

/** Whether an id is a question list entry's, not a task's. */
export const isQuestionId = (id: string) => /^Q\d+$/.test(id);

/**
 * An open entry as a page's waiting item. `clientIdOf` gives the task
 * database's client id for the entry's client, which may be a name.
 */
export const asWaitingItem = (
  entry: Entry,
  clientIdOf: (client: string) => string,
): Waiting => ({
  id: entry.id,
  title: entry.text,
  clientId: clientIdOf(entry.client),
  since: entry.since,
  raisedBy: [...new Set(entry.askers.map((a) => a.session))],
  blocking: !!(entry.holdsUp || entry.task),
});
