/**
 * The asks the brief and the evening wrap settle by themselves, before they
 * list what still waits on the operator. The evidence of each open ask is
 * read: a linked pull request or issue, a "Decision:" note (see `answered`
 * in respond-rules.ts), and the handoff's row in the commander's ledger. An
 * ask the evidence answers is closed, and an ask whose decision says it
 * waits on somebody else is moved to that person. The wrap also closes each
 * ask that only asks the operator to start the wrap.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { type LedgerRow, ledgerRows, startFiles } from "../fresh-logic.ts";
import { type Config, home, outOfScope, tasks } from "./io.ts";
import { type Landed, landedReader } from "./prs-io.ts";
import {
  answered,
  type Closed,
  type Closing,
  decisionNote,
  isOpenAsk,
} from "./respond-rules.ts";
import {
  asWaiting,
  database,
  type Database,
  type Full,
  handoffsOf,
  isToDo,
} from "./waiting-io.ts";
import { askOf, isDecision, isWrapAsk } from "./waiting.ts";

/** The note on an ask that only asked for the wrap. */
export const wrapRanNote = (time: string) => `Wrap ran ${time}.`;

/** An ask the evidence settles: closed, or moved to the person it waits on. */
export type Settled =
  Closed | (Omit<Closed, "action"> & { action: "wait"; waitFor: string });

/**
 * The ledger statuses that settle a to-do of that handoff. A worker that
 * reports DONE can still leave an ask for the operator, so `done` does not.
 */
const SETTLING = new Set(["cancelled"]);

/**
 * The to-dos whose handoffs were all cancelled in the ledger. A to-do that
 * carries no handoff, or one with no ledger row, is not settled here.
 */
export function byLedger(
  open: readonly Full[],
  operator: string,
  rows: readonly LedgerRow[],
): Closed[] {
  const byId = new Map(rows.map((r) => [r.id.toLowerCase(), r]));
  return open.flatMap((task): Closed[] => {
    if (!asWaiting(task, operator) || !isToDo(task, operator)) return [];
    const handoffs = handoffsOf(task);
    const found = handoffs.map((h) => byId.get(h.toLowerCase()));
    if (!handoffs.length || !found.every((r) => r && SETTLING.has(r.status)))
      return [];
    return [
      {
        id: task.id,
        title: task.title,
        clientId: task.clientId,
        action: "dropped",
        note: decisionNote(
          `handoff ${handoffs.join(", ")} was cancelled in the ledger.`,
        ),
      },
    ];
  });
}

/** A capital word after "waits on" that names nobody. */
const NOT_A_NAME = new Set(
  "a an the this that it him her them me you us someone somebody".split(" "),
);

const WAITS_ON =
  /\b(?:waits?|waiting) (?:on|for) (\p{Lu}[\p{L}'’-]*(?: \p{Lu}[\p{L}'’-]*)*)/u;

/**
 * The person an ask waits on now, when its latest "Decision:" note, written
 * on or after `since`, says it waits on somebody who is not the operator,
 * such as "Decision: waits on Robin Lee until the 5th". A name of several
 * capital words is kept whole. Null otherwise.
 */
export function waitsOn(
  task: Full,
  operator: string,
  since = "",
): null | string {
  const last = (task.log ?? []).findLast((e) => isDecision(e.note ?? ""));
  if (since && (last?.at ?? "").slice(0, 10) < since) return null;
  const name = WAITS_ON.exec(last?.note ?? "")?.[1]?.replace(/['’]s$/, "");
  if (!name || NOT_A_NAME.has(name.split(" ")[0]!.toLowerCase())) return null;
  const me = operator.trim().toLowerCase();
  const it = name.toLowerCase();
  // "Sam" and "Sam Lee" are one person when the operator goes by either.
  return it === me || it.startsWith(`${me} `) || me.startsWith(`${it} `)
    ? null
    : name;
}

/**
 * What the evidence settles among the open asks: what `answered` closes,
 * the to-dos of a cancelled handoff, and the asks whose decision says they
 * wait on somebody else, which move to that person.
 */
export function settled(
  open: readonly Full[],
  operator: string,
  landed: (ref: string) => Landed,
  ledger: readonly LedgerRow[] = [],
): Settled[] {
  // First, because a decision that it waits on somebody else does not answer it.
  const moved: Settled[] = [];
  for (const task of open) {
    const ask = asWaiting(task, operator);
    if (!ask) continue;
    const name = waitsOn(task, operator, ask.since);
    if (name)
      moved.push({
        id: task.id,
        title: task.title,
        clientId: task.clientId,
        action: "wait",
        waitFor: name,
        note: `Moved to ${name}: its decision note says it waits on ${name}.`,
      });
  }
  const taken = new Set(moved.map((m) => m.id));
  const rest = open.filter((t) => !taken.has(t.id));
  const byEvidence = answered(rest, operator, landed);
  for (const item of byEvidence) taken.add(item.id);
  // An ask that took in a copy may carry that copy's work too, so the ledger leaves it.
  for (const item of byEvidence) if (item.keep) taken.add(item.keep.id);
  const cancelled = byLedger(
    rest.filter((t) => !taken.has(t.id)),
    operator,
    ledger,
  );
  return [...byEvidence, ...cancelled, ...moved];
}

/**
 * What the wrap closes among the open asks: what the evidence settles, and
 * those that only ask for the wrap, which are done because the wrap runs.
 */
export function wrapClosings(
  open: readonly Full[],
  operator: string,
  landed: (ref: string) => Landed,
  time: string,
  ledger: readonly LedgerRow[] = [],
): Settled[] {
  const byEvidence = settled(open, operator, landed, ledger);
  const taken = new Set(byEvidence.map((c) => c.id));
  const forWrap = open
    .filter((task) => !taken.has(task.id))
    .filter((task) => {
      const ask = asWaiting(task, operator);
      return ask !== null && isWrapAsk(askOf(ask));
    })
    .map((task): Closed => ({
      id: task.id,
      title: task.title,
      clientId: task.clientId,
      action: "done",
      note: wrapRanNote(time),
    }));
  return [...byEvidence, ...forWrap];
}

/** The open tasks that wait on the operator on a day, in full, without the clients left alone. */
export function openAsks(
  operator: string,
  date: string,
  config: Config,
  warnings: string[],
  db: Database = database,
): Full[] {
  const scope = outOfScope(config);
  const skipped = (id: string) =>
    scope.has(id.toLowerCase()) ||
    scope.has((config.clients[id]?.name ?? id).toLowerCase());
  const out = new Map<string, Full>();
  for (const { id: clientId } of tasks<{ id: string }[]>(["clients"])) {
    if (skipped(clientId)) continue;
    const found = db.search(clientId);
    if (found.cut)
      warnings.push(
        `More open items exist for ${clientId} than one search returns, so some asks may be missing.`,
      );
    for (const item of found.items) {
      if (!item.blocked || out.has(item.id)) continue;
      const task = db.show(item.id);
      if (isOpenAsk(task, operator, date)) out.set(task.id, task);
    }
  }
  return [...out.values()];
}

/** Write how an ask was settled: its note, and the change that takes it off the list. */
export function writeClosing(
  id: string,
  action: Closing | "wait",
  note: string,
  by: string,
  waitFor?: string,
): void {
  if (action === "wait")
    tasks(["--by", by, "wait", "--on", waitFor!, "--note", note, id]);
  else if (action === "dropped")
    tasks(["--by", by, "state", "--note", note, id, "dropped"]);
  else tasks(["--by", by, action, "--note", note, id]);
}

/** The commander's ledger rows, or none when there is no ledger. */
export function readLedger(warnings: string[] = []): LedgerRow[] {
  try {
    const rosterFile =
      process.env.COMMANDER_ROSTER ??
      join(homedir(), ".claude", "commander.json");
    const roster = existsSync(rosterFile)
      ? (JSON.parse(readFileSync(rosterFile, "utf8")) as Record<
          string,
          unknown
        >)
      : {};
    const file = startFiles(roster, homedir(), home()).ledger;
    return existsSync(file) ? ledgerRows(readFileSync(file, "utf8")) : [];
  } catch (error) {
    warnings.push(
      `The ledger could not be read, so no ask was settled by it: ${(error as Error).message}`,
    );
    return [];
  }
}

/** One ask the check settled, as the page lists it. */
export interface SettledAsk {
  id: string;
  title: string;
  clientId: string;
  note: string;
}

/**
 * Settle the open asks before a page is rendered: close those the evidence
 * answers and move those that wait on somebody else, each with a note that
 * names the evidence. With `forWrap`, also close the asks that only ask for
 * the wrap. A dry run writes nothing and gives what a run would settle.
 */
export function settleAsks(
  date: string,
  config: Config,
  operator: string,
  options: { dryRun: boolean; forWrap: boolean; time: string },
  warnings: string[],
): SettledAsk[] {
  const out: SettledAsk[] = [];
  try {
    const open = openAsks(operator, date, config, warnings);
    const landed = landedReader(warnings);
    const ledger = readLedger(warnings);
    const items = options.forWrap
      ? wrapClosings(open, operator, landed, options.time, ledger)
      : settled(open, operator, landed, ledger);
    for (const item of items) {
      try {
        if (!options.dryRun) {
          // First the names, so a copy is never dropped with its agent forgotten.
          for (const note of item.keep?.notes ?? [])
            database.log(item.keep!.id, note, config.by);
          writeClosing(
            item.id,
            item.action,
            item.note,
            config.by,
            item.action === "wait" ? item.waitFor : undefined,
          );
        }
        out.push({
          id: item.id,
          title: item.title,
          clientId: item.clientId,
          note: item.note,
        });
      } catch (error) {
        warnings.push(
          `Task ${item.id} could not be settled: ${(error as Error).message}`,
        );
      }
    }
  } catch (error) {
    warnings.push(
      `The open asks could not be checked against their evidence: ${(error as Error).message}`,
    );
  }
  return out;
}
