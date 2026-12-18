#!/usr/bin/env bun
/**
 * todo-tasks — record the To do list a session's reply ends with as tasks
 * that wait on the operator, so the evening wrap and the morning brief show
 * them. The Stop hook starts it in the background after a reply that ends
 * with a To do list.
 *
 * Usage: bun todo-tasks.ts < {"reply": "...", "sessionId": "...", "cwd": "..."}
 *        bun todo-tasks.ts < {"reply": "...", "session": "<session name>"}
 *
 * The second form is for the hub, where events.ts listen hands over the To
 * do list of a session that runs on another machine.
 *
 * It does nothing unless ~/.claude/commander/day.json names an `operator`.
 * Each item gets its own client, by the rules in todo-logic.ts: a client
 * the item names (a repository, a ticket key, a client's id or name), then
 * a roster agent it names, then the session's own client. The commander's
 * own client is `homeClientId`, else obsidian.json's `default_client`, and
 * never the client of the folder it runs in. An item with no client is not
 * recorded. It never adds the same ask twice, and it does not raise an ask
 * again on the day it was closed: see day/waiting.ts.
 *
 * Exit code: always 0, because nothing waits for it. What it did, or why it
 * did nothing, including a machine whose day.json names no operator, goes
 * to ~/.claude/commander/todo-tasks.log.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { obsidianClients } from "./ask.system.ts";
import { home, readConfig, tasks } from "./day/io.ts";
import { today } from "./day/model.ts";
import { ghEventsConfig } from "./day/prs-io.ts";
import { repoClients } from "./day/prs.ts";
import { operatorOf, recordToDos } from "./day/waiting-io.ts";
import { sessionName } from "./roster.ts";
import {
  type ClientMaps,
  dayClientNames,
  itemClient,
  type Roster,
  sessionClient,
  type TaskClient,
  ticketClients,
} from "./todo-logic.ts";

if (import.meta.main) {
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
    let roster: Roster = {};
    try {
      roster = JSON.parse(
        readFileSync(join(homedir(), ".claude", "commander.json"), "utf8"),
      );
    } catch {
      // No roster: items fall back to the default client or name their own.
    }
    const obsidian = obsidianClients();
    const names: Record<string, string> = {};
    for (const name of [
      ...Object.values(obsidian.clients ?? {}),
      ...Object.keys(obsidian.planner ?? {}),
    ])
      names[name] = name;
    const maps: ClientMaps = {
      clients: tasks<TaskClient[]>(["clients"]),
      names: { ...names, ...dayClientNames(config.clients) },
      repos: repoClients(ghEventsConfig(), config.repoClients),
      roster,
      tickets: ticketClients(obsidian.planner, config.ticketClients),
    };
    const fallback = sessionClient(
      roster,
      session,
      input.cwd ?? "",
      config.homeClientId ?? obsidian.default_client,
    );
    const done = recordToDos({
      reply: input.reply ?? "",
      session,
      clientFor: (item) => itemClient(item, maps, fallback),
      operator,
      day: today(config.timezone),
    });
    if (done.length)
      note(
        `${session}: ${done.map((d) => `${d.action}${d.clientId ? ` ${d.clientId}` : ""}${d.id ? ` ${d.id}` : ""}`).join(", ")}`,
      );
  } catch (error) {
    note(`failed: ${(error as Error).message}`);
  }
}
