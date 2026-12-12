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
 * It does nothing unless ~/.claude/commander/day.json names an `operator`
 * and the session's client is known. The client is the roster agent the
 * session's name falls under, or the roster agent whose folder the session
 * runs in, or `homeClientId` for the commander. It never adds the same ask
 * twice: see day/waiting.ts.
 *
 * Exit code: always 0, because nothing waits for it. What it did, or why it
 * did nothing, including a machine whose day.json names no operator, goes
 * to ~/.claude/commander/todo-tasks.log.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { home, readConfig, tasks } from "./day/io.ts";
import { operatorOf, recordToDos } from "./day/waiting-io.ts";
import { rosterMatch, sessionName } from "./roster.ts";

interface Agent {
  name?: string;
  client?: string;
  cwd?: string;
}

/** The client's name for a session, from the roster: by the session's name, then by its folder. */
export function clientNameFor(
  roster: { commander?: string; agents?: Agent[] },
  session: string,
  cwd: string,
): string | null {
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

const normal = (text: string) => text.trim().toLowerCase();

/** The task database's id for a client's name or id. */
export function clientIdFor(
  clients: readonly { id: string; name: string }[],
  name: string,
): string | null {
  return (
    clients.find(
      (c) => normal(c.id) === normal(name) || normal(c.name) === normal(name),
    )?.id ?? null
  );
}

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
    let roster: { commander?: string; agents?: Agent[] } = {};
    try {
      roster = JSON.parse(
        readFileSync(join(homedir(), ".claude", "commander.json"), "utf8"),
      );
    } catch {
      // No roster: only the home client can be used.
    }
    const clientName =
      clientNameFor(roster, session, input.cwd ?? "") ??
      (roster.commander && rosterMatch(session, [roster.commander])
        ? (config.homeClientId ?? null)
        : null);
    const clientId = clientName
      ? clientIdFor(
          tasks<{ id: string; name: string }[]>(["clients"]),
          clientName,
        )
      : null;
    if (!clientId) {
      note(`skipped: no client for session "${session}"`);
      process.exit(0);
    }
    const done = recordToDos({
      reply: input.reply ?? "",
      session,
      clientId,
      operator,
    });
    if (done.length)
      note(
        `${session} (${clientId}): ${done.map((d) => `${d.action}${d.id ? ` ${d.id}` : ""}`).join(", ")}`,
      );
  } catch (error) {
    note(`failed: ${(error as Error).message}`);
  }
}
