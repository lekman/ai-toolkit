#!/usr/bin/env bun
/**
 * blocked — print the roster sessions that Herdr shows as blocked, which
 * means stopped at a dialog, each with the last lines of its screen.
 *
 *   bun blocked.ts
 *
 * Prints a JSON array of `{ name, address, question, lines }`, empty when no
 * roster session is blocked. It only reads: it never sends a key or text to
 * a terminal, so it never answers a dialog.
 *
 * COMMANDER_ROSTER replaces ~/.claude/commander.json.
 *
 * Exit codes: 0 done; 3 Herdr could not be read, or a blocked terminal
 * could not be read, so the list may be incomplete (what was read is still
 * printed).
 */
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

import {
  blockedAddresses,
  blockedRoster,
  dialogQuestion,
  type TerminalDetail,
} from "./blocked-logic.ts";
import { rosterNames } from "./roster.ts";

/** Runs `hc` and gives its output, or null when it failed. */
function hc(...args: string[]): null | string {
  const run = spawnSync("hc", args, { encoding: "utf8", timeout: 20_000 });
  return run.status === 0 ? run.stdout : null;
}

function parse<T>(text: null | string): null | T {
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const roster =
  process.env.COMMANDER_ROSTER ?? join(homedir(), ".claude", "commander.json");
const { names } = rosterNames(roster);

const listed = parse<{ terminals?: unknown }>(hc("ls", "--json"));
if (!listed || !Array.isArray(listed.terminals)) {
  console.error("blocked: could not read the Herdr terminal list");
  console.log("[]");
  process.exit(3);
}

let incomplete = false;
const details: TerminalDetail[] = [];
const screens: Record<string, string> = {};
for (const address of blockedAddresses(listed.terminals)) {
  const detail = parse<TerminalDetail>(hc("get", address, "--json"));
  const screen = hc("read", address);
  if (!detail || screen === null) {
    console.error(`blocked: could not read terminal ${address}`);
    incomplete = true;
    continue;
  }
  details.push({ ...detail, address });
  screens[address] = screen;
}

console.log(
  JSON.stringify(
    blockedRoster(details, screens, names).map((b) => ({
      address: b.address,
      lines: b.lines,
      name: b.name,
      question: dialogQuestion(b.lines),
    })),
    null,
    2,
  ),
);
process.exit(incomplete ? 3 : 0);
