#!/usr/bin/env bun
/**
 * unsent — print the roster sessions whose input box holds text that was
 * typed and not sent.
 *
 *   bun unsent.ts
 *
 * Prints a JSON array of `{ name, address, text }`, empty when no roster
 * session holds unsent text. It looks at the sessions that wait for a
 * prompt: a working session and one stopped at a dialog are left out. It
 * only reads: it never sends a key or text to a terminal, so it never
 * sends or clears what the operator typed.
 *
 * Claude Code shows its own suggestion for the next prompt in an empty
 * box, drawn dim. That is not unsent text. To tell the two apart, a
 * session whose box holds text is watched for two seconds with
 * `hc attach --observe`, which gives the screen with its styles and never
 * types or resizes.
 *
 * COMMANDER_ROSTER replaces ~/.claude/commander.json.
 *
 * Exit codes: 0 done; 3 Herdr could not be read, or a terminal could not
 * be read, so the list may be incomplete (what was read is still printed).
 */
import { spawn, spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

import type { TerminalDetail } from "./blocked-logic.ts";

import { rosterNames } from "./roster.ts";
import { typedText, unsentRoster, waitingAddresses } from "./unsent-logic.ts";

/** Runs `hc` and gives its output, or null when it failed. */
function hc(...args: string[]): null | string {
  const run = spawnSync("hc", args, { encoding: "utf8", timeout: 20_000 });
  return run.status === 0 ? run.stdout : null;
}

/**
 * A terminal's screen with its style sequences, or null. Herdr repaints
 * the screen for a new viewer, so two seconds of a watch-only view hold it.
 */
function styledScreen(address: string): Promise<null | string> {
  return new Promise((resolve) => {
    const view = spawn("hc", ["attach", "--observe", address], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let text = "";
    view.stdout.setEncoding("utf8");
    view.stdout.on("data", (chunk: string) => (text += chunk));
    view.on("error", () => resolve(null));
    view.on("close", () => resolve(text === "" ? null : text));
    setTimeout(() => view.kill(), 2000);
  });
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
  console.error("unsent: could not read the Herdr terminal list");
  console.log("[]");
  process.exit(3);
}

let incomplete = false;
const details: TerminalDetail[] = [];
const screens: Record<string, string> = {};
for (const address of waitingAddresses(listed.terminals)) {
  const detail = parse<TerminalDetail>(hc("get", address, "--json"));
  const screen = hc("read", address);
  if (!detail || screen === null) {
    console.error(`unsent: could not read terminal ${address}`);
    incomplete = true;
    continue;
  }
  details.push({ ...detail, address });
  screens[address] = screen;
}

// The box of each of these holds text. Keep the ones where a person typed it.
const withText = unsentRoster(details, screens, names);
const styled = await Promise.all(withText.map((u) => styledScreen(u.address)));
const unsent = withText.flatMap((u, index) => {
  const screen = styled[index];
  if (screen === null) {
    console.error(`unsent: could not watch terminal ${u.address}`);
    incomplete = true;
    return [];
  }
  // Report the typed characters only, not a suggestion that follows them.
  const text = typedText(screen);
  return text ? [{ ...u, text }] : [];
});

console.log(JSON.stringify(unsent, null, 2));
process.exit(incomplete ? 3 : 0);
