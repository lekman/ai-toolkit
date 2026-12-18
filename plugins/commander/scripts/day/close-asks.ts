/**
 * The asks the evening wrap closes by itself, before it lists what still
 * waits on the operator: each ask the evidence answers, by the same rules
 * as /commander:brief respond (see `answered` in respond-rules.ts), and each
 * ask that only asks the operator to start the wrap.
 */
import { type Config, outOfScope, tasks } from "./io.ts";
import { type Landed } from "./prs-io.ts";
import {
  answered,
  type Closed,
  type Closing,
  isOpenAsk,
} from "./respond-rules.ts";
import { asWaiting, database, type Database, type Full } from "./waiting-io.ts";
import { askOf, isWrapAsk } from "./waiting.ts";

/** The note on an ask that only asked for the wrap. */
export const wrapRanNote = (time: string) => `Wrap ran ${time}.`;

/**
 * What the wrap closes among the open asks: those the evidence answers, and
 * those that only ask for the wrap, which are done because the wrap runs.
 */
export function wrapClosings(
  open: readonly Full[],
  operator: string,
  landed: (ref: string) => Landed,
  time: string,
): Closed[] {
  const byEvidence = answered(open, operator, landed);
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

/** Write how an ask was closed: its note, and the change that takes it off the list. */
export function writeClosing(
  id: string,
  action: Closing,
  note: string,
  by: string,
): void {
  if (action === "dropped")
    tasks(["--by", by, "state", "--note", note, id, "dropped"]);
  else tasks(["--by", by, action, "--note", note, id]);
}
