#!/usr/bin/env bun
/**
 * respond — the scripted part of /commander:brief respond: clear the asks
 * that need no answer, ask the agents which others are answered, and print
 * the rest in the order to put them to the operator.
 *
 * Usage:
 *   bun respond.ts [--date YYYY-MM-DD] [--dry-run] [--no-share]
 *   bun respond.ts close --id ID[,ID] --decision TEXT [--as done|dropped|unblock]
 *                        [--to YYYY-MM-DD] [--from AGENT]
 *   bun respond.ts move [--date YYYY-MM-DD] [--keep ID[,ID]]
 *   bun respond.ts answered --for HANDOFF|SESSION|ID [--answer TEXT]
 *                           [--id ID[,ID] | --all] [--from AGENT] [--dry-run]
 *
 * A run needs the day's brief. It closes each ask that the evidence answers
 * (see `answered` in respond-rules.ts) with a "Decision:" note, sends each
 * agent that raised an open ask one message without waiting for the reply,
 * reads the asks again, renders the page and stores respond.lastRun in the
 * day's file. When it has run since the brief did, it only reads the asks
 * again and renders, and tries once more what it could not close.
 *
 * `close` writes one answer. A to-do is done, and work that waited goes on
 * with its block taken off, unless --as says otherwise. --to puts the ask
 * off to a later day. With --from, an ask that agent did not raise is
 * refused, so an agent can only answer for its own asks.
 *
 * `answered` closes the asks that an answer or a worker's DONE settles. It
 * finds the open asks that --for names: a task id, or each to-do that
 * carries that handoff id or that the session of that name raised. Without
 * --answer it lists them and writes nothing. With --answer and one match,
 * it closes that ask with the answer as its note. With several matches it
 * writes nothing and exits 3, until --id names the ones the answer covers
 * or --all says it covers each of them. When --answer closes nothing,
 * because no open ask matches or none of the matches could be closed, it
 * prints the open asks it read, so the right --for or --id can be given,
 * and exits 4. With day.json's `jev.on` and `jev.answers`, Jev is asked first whether the
 * answer settles each of several matches; when every answer is clear, it
 * closes those Jev says yes to (see jev.ts).
 *
 * `move` carries out the brief's proposed moves that still stand, except the
 * tasks in --keep. Run it only when the operator has agreed the moves.
 *
 * --dry-run changes no task, sends no message and writes no file. It prints
 * what a run would do.
 *
 * It prints one JSON object. Exit codes: 0 done; 1 the task database could
 * not be read; 2 usage, or no brief for the day; 3 `answered` found
 * several asks and was not told which to close; 4 `answered` was given an
 * answer and closed nothing.
 */
import { homedir } from "node:os";
import { join } from "node:path";

import type { Decided } from "./waiting.ts";

import { address, isCardOnly } from "../ask-logic.ts";
import { askConfig } from "../ask.system.ts";
import { rosterMatch, rosterNames } from "../roster.ts";
import { publish, refreshDay } from "./brief.ts";
import {
  checkedDay,
  type Config,
  type DayFile,
  flag,
  move,
  onPath,
  outOfScope,
  readConfig,
  readDay,
  run,
  tasks,
  writeDay,
} from "./io.ts";
import { settledBy } from "./jev.system.ts";
import { today } from "./model.ts";
import { landedReader } from "./prs-io.ts";
import {
  answered,
  asksFor,
  byAgent,
  type Closed,
  type Closing,
  closingOf,
  decisionNote,
  isOpenAsk,
  openAsk,
  putOffNote,
  ranSince,
  rollCallText,
  split,
} from "./respond-rules.ts";
import {
  asWaiting,
  database,
  type Full,
  handoffsOf,
  operatorOf,
  raisedBy,
} from "./waiting-io.ts";
import { type Ask, askOf, cluster } from "./waiting.ts";

/** The time now, as the day's file writes it. */
const stamp = () =>
  `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** The open tasks that wait on the operator today, in full, over every client the commander looks after. */
function readOpen(
  operator: string,
  date: string,
  skipped: (clientId: string) => boolean,
  warnings: string[],
): Full[] {
  const out = new Map<string, Full>();
  for (const { id: clientId } of tasks<{ id: string }[]>(["clients"])) {
    if (skipped(clientId)) continue;
    const found = database.search(clientId);
    if (found.cut)
      warnings.push(
        `More open items exist for ${clientId} than one search returns, so some asks may be missing.`,
      );
    for (const item of found.items) {
      if (!item.blocked || out.has(item.id)) continue;
      const task = database.show(item.id);
      if (isOpenAsk(task, operator, date)) out.set(task.id, task);
    }
  }
  return [...out.values()];
}

/** Write how an ask was answered: its note, and the change that takes it off the list. */
function write(id: string, action: Closing, note: string, by: string): void {
  if (action === "dropped")
    tasks(["--by", by, "state", "--note", note, id, "dropped"]);
  else tasks(["--by", by, action, "--note", note, id]);
}

/** How a message reached an agent. */
type Sent = "herdr" | "message" | "not running" | "failed";

/**
 * Send one message to an agent and do not wait for an answer: into its Herdr
 * terminal when exactly one has its name, else through the tasks server when
 * the agent is in the roster.
 */
function send(
  agent: string,
  text: string,
  options: { clientId: string; roster: readonly string[] },
): Sent {
  const scripts = join(import.meta.dir, "..");
  const hc = onPath("hc");
  if (hc) {
    const found = run(join(scripts, "find-session.sh"), [agent], 30_000);
    const lines = found.stdout.split("\n").filter(Boolean);
    const address = found.ok && lines.length === 1 && lines[0]!.split("\t")[0];
    // A terminal with a question open refuses the text, and then the tasks server takes it.
    if (address && run(hc, ["send", address, text], 30_000).ok) return "herdr";
  }
  if (!rosterMatch(agent, options.roster)) return "not running";
  const sent = run(process.execPath, [
    join(scripts, "ask.ts"),
    "message",
    "--to",
    agent,
    "--client",
    options.clientId,
    "--text",
    text,
  ]);
  return sent.ok ? "message" : "failed";
}

/** The Herdr address of the commander's terminal, for the replies, or null. */
function addressOf(commander: string): string | null {
  if (!onPath("hc")) return null;
  const found = run(
    join(import.meta.dir, "..", "find-session.sh"),
    [commander],
    30_000,
  );
  const lines = found.stdout.split("\n").filter(Boolean);
  return found.ok && lines.length === 1 ? lines[0]!.split("\t")[0]! : null;
}

/** The proposed moves of a brief that nobody has carried out or decided. */
export const openMoves = (
  brief: NonNullable<DayFile["brief"]>,
  order: Readonly<Record<string, Decided>> = brief.order ?? {},
) => brief.planned.filter((p) => p.moveTo && !order[p.id]);

/** Go through the day's asks once, and give what the skill puts to the operator. */
export function respond(
  date: string,
  config: Config,
  operator: string,
  options: { dryRun: boolean; share: boolean },
) {
  const day = readDay(date);
  const brief = day.brief!;
  const again = ranSince(day.respond?.lastRun, brief.generatedAt);
  const warnings: string[] = [];
  const scope = outOfScope(config);
  const nameOf = (id: string) => config.clients[id]?.name ?? id;
  const skipped = (id: string) =>
    scope.has(id.toLowerCase()) || scope.has(nameOf(id).toLowerCase());
  const ask = askConfig();
  const cardOnly = (id: string) =>
    isCardOnly({ clientId: address(id), config: ask });

  let open = readOpen(operator, date, skipped, warnings);
  const openAtStart = open.length;
  let closed: Closed[] = [];
  const before = new Set(day.respond?.failed ?? []);
  const failed: string[] = [];
  if (!again || before.size) {
    const { open: mine = [], asked = [], merged = [] } = brief.prs ?? {};
    const repos = [...mine, ...asked, ...merged].map((pr) => pr.repo);
    const landed = landedReader(warnings);
    for (const item of answered(open, operator, landed, repos)) {
      if (again && !before.has(item.id)) continue;
      try {
        if (!options.dryRun) {
          // First the names, so a copy is never dropped with its agent forgotten.
          for (const note of item.keep?.notes ?? [])
            database.log(item.keep!.id, note, config.by);
          write(item.id, item.action, item.note, config.by);
        }
        closed = [...closed, item];
      } catch (error) {
        failed.push(item.id);
        warnings.push(
          `Task ${item.id} could not be closed: ${(error as Error).message}`,
        );
      }
    }
    const gone = new Set(closed.map((c) => c.id));
    open = open.filter((t) => !gone.has(t.id));
  }

  // The rows come from the page, so an answer closes the same tasks the page shows as one ask.
  const refreshed = options.dryRun ? null : refreshDay(date, operator);
  if (refreshed) warnings.push(...refreshed.warnings);
  const rows: Ask[] = refreshed
    ? refreshed.asks.filter((r) => r.status === "open")
    : cluster(
        open.map((t) => asWaiting(t, operator)).filter((w) => w !== null),
      ).map((row) => ({ ...row, status: "open" as const }));
  const byId = new Map(open.map((t) => [t.id, t]));
  const asks = rows
    .filter((row) => !row.clientIds.every(skipped))
    .map((row) =>
      openAsk(
        row,
        row.ids.map((id) => byId.get(id)).filter((t) => t !== undefined),
        nameOf,
      ),
    );

  const rollCall: { agent: string; asks: number; sent: Sent | "dry run" }[] =
    [];
  if (!again) {
    const roster = rosterNames(
      process.env.COMMANDER_ROSTER ??
        join(homedir(), ".claude", "commander.json"),
    );
    const commander = roster.commander ?? config.by;
    const replyTo = addressOf(commander);
    for (const [agent, mine] of byAgent(asks, [commander, config.by, operator]))
      rollCall.push({
        agent,
        asks: mine.length,
        sent: options.dryRun
          ? "dry run"
          : send(
              agent,
              rollCallText({
                asks: mine,
                operator,
                commander,
                address: replyTo,
                date,
                isCardOnly: cardOnly,
              }),
              { clientId: mine[0]!.clientIds[0]!, roster: roster.names },
            ),
      });
  }

  if (!options.dryRun)
    writeDay({
      ...readDay(date),
      respond: { lastRun: stamp(), ...(failed.length ? { failed } : {}) },
    });
  return {
    date,
    dryRun: options.dryRun,
    ranBefore: again ? day.respond!.lastRun : null,
    summary: {
      open: openAtStart,
      closed: closed.length,
      left: asks.length,
      verdict: brief.load.verdict,
      load: brief.load.reason,
      clients: brief.load.budget?.clients ?? [],
      proposedMoves: openMoves(brief, refreshed?.order).length,
    },
    closed: closed.map(({ id, title, clientId, action, note }) => ({
      id,
      ...(cardOnly(clientId) ? {} : { title, note }),
      client: nameOf(clientId),
      action,
    })),
    rollCall,
    ...split(asks, date, cardOnly),
    moves: openMoves(brief, refreshed?.order)
      .filter((p) => !cardOnly(p.clientId))
      .map((p) => ({
        id: p.id,
        title: p.title,
        client: nameOf(p.clientId),
        to: p.moveTo,
      })),
    warnings,
    ...(options.dryRun
      ? {}
      : publish(date, config, {
          how: options.share ? "archive" : "none",
          open: false,
        })),
  };
}

const ids = (value: ReturnType<typeof flag>) =>
  typeof value === "string"
    ? value
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
    : [];

const CLOSINGS: readonly Closing[] = ["done", "dropped", "unblock"];

/** Write one answer on each task of an ask. */
export function close(
  input: {
    ids: readonly string[];
    decision: string;
    as?: Closing;
    to?: string;
    from?: string;
  },
  config: Config,
  operator: string,
) {
  const name = input.from?.trim().toLowerCase();
  return input.ids.map((id) => {
    const task = database.show(id);
    // The server leaves the block on a dropped task, so its state is read too.
    if (["done", "dropped"].includes(task.state) || !asWaiting(task, operator))
      return { id, result: "not waiting" };
    if (name && !raisedBy(task).some((by) => by.trim().toLowerCase() === name))
      return { id, result: `refused: ${input.from} did not raise it` };
    if (input.to) {
      move(id, input.to, config.by);
      database.log(
        id,
        putOffNote(input.to, input.decision, input.from),
        config.by,
      );
      return { id, result: `moved to ${input.to}` };
    }
    const note = decisionNote(input.decision, input.from);
    const action = input.as ?? closingOf(task, operator);
    write(id, action, note, config.by);
    return { id, result: action };
  });
}

/** Carry out the brief's proposed moves that still stand, after the operator agreed them. */
export function applyMoves(
  date: string,
  config: Config,
  keep: ReadonlySet<string>,
) {
  return openMoves(readDay(date).brief!).map((p) => {
    if (keep.has(p.id)) return { id: p.id, result: "kept" };
    try {
      const task = database.show(p.id);
      // The task may have been done, claimed or planned again since the brief.
      if (
        !["todo", "doing"].includes(task.state) ||
        (task.scheduledFor ?? "") > date ||
        !task.scheduledFor
      )
        return { id: p.id, result: "changed since the brief" };
      move(p.id, p.moveTo!, config.by);
      database.log(
        p.id,
        decisionNote(`moved to ${p.moveTo} when the day was planned.`),
        config.by,
      );
      return { id: p.id, result: `moved to ${p.moveTo}` };
    } catch (error) {
      return { id: p.id, result: `failed: ${(error as Error).message}` };
    }
  });
}

/** The title shown for an open ask of a card-only client. */
export const CARD_ONLY_TITLE = "(card-only client: see the task)";

/** Whether one result of `close` took an ask off the list, or would in a dry run. */
export const closedOne = (result: { result: string }) =>
  ["done", "unblock", "dropped", "dry run"].includes(result.result) ||
  result.result.startsWith("moved to ");

if (import.meta.main) {
  const usage = (message: string): never => {
    console.error(message);
    process.exit(2);
  };
  const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
  try {
    const config = readConfig();
    const operator =
      operatorOf(config) ??
      usage("No operator is set in day.json, so nothing waits on one.");
    const text = (name: string) => {
      const value = flag(name);
      return typeof value === "string" ? value : undefined;
    };
    const date = checkedDay(text("date") ?? today(config.timezone));
    const command = process.argv[2];
    if (command === "close") {
      const decision = text("decision");
      const as = text("as") as Closing | undefined;
      const to = text("to");
      if (!ids(flag("id")).length || !decision)
        usage("close needs --id and --decision.");
      if (as && !CLOSINGS.includes(as))
        usage(`--as takes one of: ${CLOSINGS.join(", ")}.`);
      if (as && to) usage("--as and --to cannot be used together.");
      print(
        close(
          {
            ids: ids(flag("id")),
            decision: decision!,
            as,
            to: to && checkedDay(to),
            from: text("from"),
          },
          config,
          operator,
        ),
      );
    } else if (command === "answered") {
      const key = text("for");
      if (!key) usage("answered needs --for.");
      const answer = text("answer");
      const only = ids(flag("id"));
      const warnings: string[] = [];
      const open = readOpen(operator, date, () => false, warnings);
      const matched = asksFor(open, key!, operator).filter(
        (task) => !only.length || only.includes(task.id),
      );
      // With the Jev switch on, a clear judgement picks which of several asks the answer settles.
      const picked =
        answer && matched.length > 1 && !only.length && flag("all") !== true
          ? settledBy(
              config,
              matched.map((task) => ({
                id: task.id,
                clientId: task.clientId,
                ask: askOf(asWaiting(task, operator) ?? task),
              })),
              answer,
              warnings,
            )
          : null;
      const found = picked
        ? matched.filter((task) => picked.includes(task.id))
        : matched;
      const matches = matched.map((task) => ({
        id: task.id,
        title: task.title,
        clientId: task.clientId,
        raisedBy: raisedBy(task),
        handoffs: handoffsOf(task),
      }));
      const unsure =
        !picked &&
        !!answer &&
        found.length > 1 &&
        !only.length &&
        flag("all") !== true;
      const dry = flag("dry-run") === true;
      const closed =
        answer && !unsure && dry
          ? found.map((task) => ({ id: task.id, result: "dry run" }))
          : answer && !unsure
            ? close(
                {
                  ids: found.map((task) => task.id),
                  decision: answer,
                  from: text("from"),
                },
                config,
                operator,
              )
            : [];
      const nothing = !!answer && !unsure && !closed.some(closedOne);
      print({
        matches,
        ...(picked ? { settledByJev: picked } : {}),
        closed,
        ...(unsure
          ? {
              needs:
                "Several asks match. Give --id with the ones the answer covers, or --all.",
            }
          : {}),
        ...(nothing
          ? {
              needs: found.length
                ? "No match could be closed: see each result. These asks are open."
                : `No open ask matches "${key}". These asks are open; give --for with one of their ids.`,
              // A card-only client's text stays in its own tools.
              open: open.map((task) => ({
                id: task.id,
                title: isCardOnly({
                  clientId: address(task.clientId),
                  config: askConfig(),
                })
                  ? CARD_ONLY_TITLE
                  : task.title,
                clientId: task.clientId,
                raisedBy: raisedBy(task),
                handoffs: handoffsOf(task),
              })),
            }
          : {}),
        warnings,
      });
      if (unsure) process.exit(3);
      if (nothing) {
        console.error(
          found.length
            ? `answered: none of the ${found.length} matching asks was closed.`
            : `answered: no open ask matches "${key}"; ${open.length} asks are open.`,
        );
        process.exit(4);
      }
    } else {
      if (!readDay(date).brief)
        usage(`No brief is stored for ${date}. Run the brief first.`);
      if (command === "move")
        print(applyMoves(date, config, new Set(ids(flag("keep")))));
      else
        print(
          respond(date, config, operator, {
            dryRun: flag("dry-run") === true,
            share: flag("no-share") !== true,
          }),
        );
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
