#!/usr/bin/env bun
/**
 * todo-tasks — close the to-do tasks that a session's To do list no longer
 * holds. A To do item is not saved as a task any more: the task database
 * holds work, and questions go to the commander's list. Tasks that earlier
 * versions saved from To do lists still close here, as each session's list
 * moves on. The Stop hook starts it in the background after a reply that
 * ends with a To do list.
 *
 * Usage: bun todo-tasks.ts < {"reply": "...", "sessionId": "...", "cwd": "..."}
 *        bun todo-tasks.ts < {"reply": "...", "session": "<session name>"}
 *
 *        bun todo-tasks.ts sweep [--dry-run [--jev on|off]]
 *
 * The second form is for the hub, where events.ts listen hands over the To
 * do list of a session that runs on another machine, with the `handoffs`
 * its reply named.
 *
 * The session's own open to-dos that the list no longer holds are closed: see `sweepToDos` in day/waiting-io.ts. The commander's
 * list closes only asks that also have an answer recorded. The list is
 * kept in todo-last.json, and `sweep` runs the same check again for every
 * session there and prints what it closed as JSON, for /commander:nudge.
 * With --dry-run it closes nothing and prints what it would close; --jev
 * then judges with the Jev switch on or off, whatever day.json says.
 * It exits 1 when the task database could not be read, and 3 when the
 * check was not whole: a search was cut short, or the roster could not be
 * read.
 *
 * It does nothing unless ~/.claude/commander/day.json names an `operator`.
 *
 * Exit code: always 0, because nothing waits for it. What it did, or why it
 * did nothing, including a machine whose day.json names no operator, goes
 * to ~/.claude/commander/todo-tasks.log.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { home, readConfig, tasks } from "./day/io.ts";
import { heldJudge } from "./day/jev.system.ts";
import { decisionSince } from "./day/respond-rules.ts";
import {
  database,
  type Database,
  type Full,
  operatorOf,
  sweepToDos,
  type Swept,
} from "./day/waiting-io.ts";
import { toDoItems } from "./day/waiting.ts";
import { sessionName } from "./roster.ts";
import { isCommander, type Roster, type TaskClient } from "./todo-logic.ts";

/** The last To do list of one session, and when it was written. */
export interface LastList {
  at: string;
  items: string[];
}

/** How many sessions' last lists are kept. */
const KEPT = 200;

const lastFile = () => join(home(), "todo-last.json");

/** Each session's last To do list, as this machine recorded it. */
export function readLast(): Record<string, LastList> {
  try {
    return JSON.parse(readFileSync(lastFile(), "utf8"));
  } catch {
    return {};
  }
}

/**
 * Keep a session's To do list as its last one, and say whether it was kept.
 * A list older than the one already kept is not, because events can arrive
 * out of order. The oldest lists go when there are too many.
 */
export function keepLast(session: string, list: LastList): boolean {
  const before = readLast();
  const kept = before[session];
  if (kept && Date.parse(kept.at) > Date.parse(list.at)) return false;
  const all = Object.entries({ ...before, [session]: list })
    .sort((a, b) => b[1].at.localeCompare(a[1].at))
    .slice(0, KEPT);
  mkdirSync(home(), { recursive: true });
  writeFileSync(lastFile(), `${JSON.stringify(Object.fromEntries(all))}\n`);
  return true;
}

const clientIds = () => tasks<TaskClient[]>(["clients"]).map((c) => c.id);

/**
 * The roster, an empty one when this machine has none, or null when the
 * file is there and cannot be read. Without it the commander is not known.
 */
function readRoster(): null | Roster {
  const file = join(homedir(), ".claude", "commander.json");
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Close a session's to-dos that its list no longer holds. The commander
 * passes on asks from every worker, and one reply does not hold them all,
 * so its list closes only an ask it raised that also has an answer
 * recorded (see `decisionSince` in day/respond-rules.ts).
 */
function sweep(
  roster: null | Roster,
  session: string,
  list: LastList,
  operator: string,
  clients: readonly string[],
  warnings: string[],
  judge: ReturnType<typeof heldJudge> = heldJudge(readConfig(), warnings),
  db: Database = database,
): Swept[] {
  if (!roster) {
    warnings.push(
      "The roster could not be read, so no to-do was closed by a list.",
    );
    return [];
  }
  const relay = isCommander(roster, session);
  return sweepToDos(
    {
      session,
      ...(relay
        ? {
            answered: (task: Full) =>
              !!decisionSince(
                task,
                task.blockedOn?.since ?? task.createdAt?.slice(0, 10) ?? "",
              ),
          }
        : {}),
      items: list.items,
      operator,
      clientIds: clients,
      listedAt: list.at,
      relays: roster.commander && !relay ? [roster.commander] : [],
      stillHeld: judge,
    },
    db,
    warnings,
  );
}

if (import.meta.main && process.argv[2] === "sweep") {
  const closed: Swept[] = [];
  try {
    const operator = operatorOf(readConfig());
    const warnings: string[] = [];
    if (operator) {
      const clients = clientIds();
      const roster = readRoster();
      const dry = process.argv.includes("--dry-run");
      const jev = process.argv[process.argv.indexOf("--jev") + 1];
      const config = readConfig();
      if (dry && process.argv.includes("--jev"))
        config.jev = { ...config.jev, on: jev === "on" };
      // One judge for the whole run, so jev.maxCalls caps the run and not each session.
      const judge = heldJudge(config, warnings);
      // A dry run reads as a real one does and writes nothing.
      const db: Database = dry ? { ...database, done: () => {} } : database;
      for (const [session, list] of Object.entries(readLast()))
        closed.push(
          ...sweep(
            roster,
            session,
            list,
            operator,
            clients,
            warnings,
            judge,
            db,
          ),
        );
    }
    console.log(JSON.stringify(closed, null, 2));
    if (warnings.length) {
      for (const warning of new Set(warnings))
        console.error(`todo-tasks sweep: ${warning}`);
      process.exit(3);
    }
  } catch (error) {
    console.log(JSON.stringify(closed, null, 2));
    console.error(`todo-tasks sweep: ${(error as Error).message}`);
    process.exit(1);
  }
} else if (import.meta.main) {
  const note = (line: string) => {
    try {
      mkdirSync(home(), { recursive: true });
      appendFileSync(
        join(home(), "todo-tasks.log"),
        `${new Date().toISOString()} ${line}\n`,
      );
    } catch {
      // Nothing reads this but a person.
    }
  };
  try {
    const input = JSON.parse(await Bun.stdin.text()) as {
      reply?: string;
      session?: string;
      sessionId?: string;
      cwd?: string;
      handoffs?: string[];
      /** When the reply was written, as an ISO time. */
      at?: string;
    };
    const config = readConfig();
    const operator = operatorOf(config);
    if (!operator) {
      note("skipped: day.json names no operator on this machine");
      process.exit(0);
    }
    const session =
      input.session ??
      sessionName(
        process.env.CLAUDE_SESSIONS_DIR ??
          join(homedir(), ".claude", "sessions"),
        input.sessionId ?? "",
      ) ??
      "";
    if (!session) {
      note("skipped: the session has no name");
      process.exit(0);
    }
    const known = readRoster();
    const reply = input.reply ?? "";
    const listedAt = Number.isNaN(Date.parse(input.at ?? ""))
      ? new Date().toISOString()
      : input.at!;
    const items = toDoItems(reply);
    if (items.length) {
      const list = { at: listedAt, items };
      const warnings: string[] = [];
      // A list older than the one kept says nothing about what is open now.
      const swept = keepLast(session, list)
        ? sweep(known, session, list, operator, clientIds(), warnings)
        : [];
      if (swept.length)
        note(
          `${session}: closed, no longer on its list: ${swept.map((s) => s.id).join(", ")}`,
        );
      for (const warning of new Set(warnings)) note(`${session}: ${warning}`);
    }
  } catch (error) {
    note(`failed: ${(error as Error).message}`);
  }
}
