#!/usr/bin/env bun
/**
 * loop-reminder — SessionStart hook. In the commander session only, adds
 * context that tells it to check `CronList` and start the nudge loop when
 * it is missing. A scheduled task lives in the session, so a new, cleared
 * or compacted conversation can be without it, and a hook cannot create
 * one: only the session's own `CronCreate` can.
 *
 * The commander session is the one whose name is the roster's `commander`.
 * Every other session, and a machine with no roster, gets nothing.
 *
 * COMMANDER_ROSTER replaces ~/.claude/commander.json.
 */
import { homedir } from "node:os";
import { join } from "node:path";

import { hookInput, nameFromProcess, sessionRecord } from "./ask.system.ts";
import { rosterNames } from "./roster.ts";

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "-");

/** The context for the commander session, or null for any other session. */
export function loopReminder(
  commander: null | string,
  session: null | string,
): null | string {
  if (!commander || !session || norm(commander) !== norm(session)) return null;
  return [
    "Commander start-up check, from the commander plugin's SessionStart hook.",
    "Call CronList now. If it shows no recurring task that runs /commander:nudge, start one with `/loop 10m /commander:nudge` (CronCreate, every 10 minutes).",
    "If one is there, leave it. Do not start a second loop, and say nothing to the operator about this check unless you had to start the loop.",
  ].join(" ");
}

if (import.meta.main) {
  const input = (await hookInput()) ?? {};
  if (input.hook_event_name !== "SessionStart") process.exit(0);
  const roster =
    process.env.COMMANDER_ROSTER ??
    join(homedir(), ".claude", "commander.json");
  const { commander } = rosterNames(roster);
  if (!commander) process.exit(0);
  // The record's name can be a title Claude Code chose itself, so the name
  // the session was started with counts as well. Either one is enough.
  const text =
    loopReminder(
      commander,
      sessionRecord(String(input.session_id ?? ""))?.name ?? null,
    ) ?? loopReminder(commander, nameFromProcess());
  if (!text) process.exit(0);
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        additionalContext: text,
        hookEventName: "SessionStart",
      },
    }),
  );
}
