#!/usr/bin/env bun
/**
 * fresh — the checks and the boot prompt for `/commander:restart fresh`.
 *
 *   bun fresh.ts check    exit 0 when a fresh Commander can start from files.
 *                         Otherwise print each problem and exit 1.
 *   bun fresh.ts prompt   print the new session's first prompt.
 *
 * COMMANDER_ROSTER replaces ~/.claude/commander.json, and COMMANDER_HOME
 * replaces ~/.claude/commander. COMMANDER_HANDOVER_MAX_MIN (default 30) is
 * how old the handover may be.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import {
  bootPrompt,
  ledgerRows,
  lostRows,
  type StartFiles,
  startFiles,
} from "./fresh-logic";

const home = process.env.HOME ?? homedir();
const commanderHome =
  process.env.COMMANDER_HOME ?? join(home, ".claude", "commander");
const rosterPath =
  process.env.COMMANDER_ROSTER ?? join(home, ".claude", "commander.json");
const maxMinutes = Number(process.env.COMMANDER_HANDOVER_MAX_MIN ?? 30);

function files(): StartFiles {
  let roster: Record<string, unknown>;
  try {
    roster = JSON.parse(readFileSync(rosterPath, "utf8"));
  } catch {
    console.error(`PROBLEM: no readable roster at ${rosterPath}`);
    process.exit(1);
  }
  return startFiles(roster, home, commanderHome);
}

const filled = (path: string) => existsSync(path) && statSync(path).size > 0;

function check(f: StartFiles): string[] {
  const problems: string[] = [];
  if (!f.charter)
    problems.push(
      `the roster at ${rosterPath} has no "charter" key. Copy charter.template.md from the plugin, fill it, and set the key to its path.`,
    );
  else if (!filled(f.charter))
    problems.push(`the charter at ${f.charter} is missing or empty`);

  if (!filled(f.handover))
    problems.push(`the handover at ${f.handover} is missing or empty`);
  else {
    const minutes = (Date.now() - statSync(f.handover).mtimeMs) / 60_000;
    if (minutes > maxMinutes)
      problems.push(
        `the handover at ${f.handover} was written ${Math.floor(minutes)} minutes ago. Write it again, so it holds what is open now.`,
      );
  }

  if (existsSync(f.ledger)) {
    const briefs = join(commanderHome, "briefs");
    const ids = new Set(
      existsSync(briefs)
        ? readdirSync(briefs)
            .filter((n) => n.endsWith(".md"))
            .map((n) => n.slice(0, -3))
        : [],
    );
    for (const { row, why } of lostRows(
      ledgerRows(readFileSync(f.ledger, "utf8")),
      ids,
    ))
      problems.push(`ledger row ${row.id} (${row.agent}): ${why}`);
  }
  return problems;
}

const command = process.argv[2];
const f = files();
if (command === "prompt") {
  console.log(bootPrompt(f));
} else if (command === "check") {
  const problems = check(f);
  for (const p of problems) console.log(`PROBLEM: ${p}`);
  if (problems.length > 0) process.exit(1);
  console.log(`charter:  ${f.charter}`);
  console.log(`handover: ${f.handover}`);
  console.log(`ledger:   ${f.ledger}`);
} else {
  console.error("usage: fresh.ts check | prompt");
  process.exit(2);
}
