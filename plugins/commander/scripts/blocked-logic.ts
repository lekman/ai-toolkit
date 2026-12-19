/**
 * blocked-logic — which roster sessions are stopped at a dialog, from what
 * Herdr reports. No I/O: blocked.ts reads Herdr and the roster.
 */
import { rosterMatch } from "./roster.ts";

/** A terminal as `hc ls --json` lists it, as far as this needs it. */
export type ListedTerminal = {
  address?: unknown;
  agent?: unknown;
  status?: unknown;
};

/** A terminal as `hc get <address> --json` shows it, as far as this needs it. */
export type TerminalDetail = {
  address?: string;
  foreground?: { argv?: unknown };
  title?: unknown;
};

/** A roster session that is stopped at a dialog. */
export type Blocked = {
  address: string;
  /** The last lines on its screen, which hold the dialog. */
  lines: string[];
  /** The roster name the session falls under. */
  name: string;
};

const SHELL = /(^|\/)(sh|bash|zsh)$/;
const SHELL_COMMAND_FLAG = /^-[a-z]*c$/;
/** `claude` or a launcher named `claude-<word>`, then `--name` and its value. */
const NAME_IN_COMMAND =
  /(?:^|[ ;&])(?:\S*\/)?claude(?:-[A-Za-z0-9_-]+)? [^;&|]*--name (?:'([^']*)'|"([^"]*)"|([^ '";&|]+))/;

/** The addresses of the Claude Code terminals that Herdr shows as blocked. */
export function blockedAddresses(listed: readonly ListedTerminal[]): string[] {
  return listed
    .filter((t) => t.agent === "claude-code" && t.status === "blocked")
    .map((t) => (typeof t.address === "string" ? t.address : ""))
    .filter(Boolean);
}

/**
 * The Claude name of the session a terminal runs: the value after `--name`
 * in its command, or in the command string a shell runs with `-c`, and
 * otherwise the terminal's title. This is the rule find-session.sh uses.
 */
export function claudeName(detail: TerminalDetail): null | string {
  const raw = detail.foreground?.argv;
  const argv = Array.isArray(raw) ? raw.map(String) : [];
  const title = typeof detail.title === "string" ? detail.title : null;
  const at = argv.indexOf("--name");
  if (at !== -1) return argv[at + 1] ?? title;
  const flag = argv.findIndex((a) => SHELL_COMMAND_FLAG.test(a));
  if (SHELL.test(argv[0] ?? "") && flag !== -1) {
    const found = NAME_IN_COMMAND.exec(argv[flag + 1] ?? "");
    const name = found?.[1] ?? found?.[2] ?? found?.[3];
    if (name !== undefined) return name;
  }
  return title;
}

// Colour and cursor sequences, which a terminal's screen text can still hold.
// eslint-disable-next-line no-control-regex
const ESCAPES = /\u001B\[[0-9;?]*[ -/]*[@-~]/g;

/**
 * The last lines of a terminal's screen that hold text, at most `max` of
 * them and each cut at `width` characters. A dialog sits at the bottom of
 * the screen, so these lines hold its question and its choices.
 */
export function dialogTail(screen: string, max = 12, width = 160): string[] {
  return screen
    .replace(ESCAPES, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== "")
    .slice(-max)
    .map((line) => (line.length > width ? `${line.slice(0, width)}…` : line));
}

/**
 * The blocked terminals that belong to a roster name, each with its dialog.
 * A blocked terminal with no roster name is left out, because the nudge
 * loop works with roster sessions only.
 */
export function blockedRoster(
  details: readonly TerminalDetail[],
  screens: Readonly<Record<string, string>>,
  names: readonly string[],
): Blocked[] {
  const found: Blocked[] = [];
  for (const detail of details) {
    const address = detail.address ?? "";
    const session = claudeName(detail);
    const name = session ? rosterMatch(session, names) : null;
    if (!address || !name) continue;
    found.push({ address, lines: dialogTail(screens[address] ?? ""), name });
  }
  return found;
}

/** The one line of a dialog that asks the question, for a push message. */
export function dialogQuestion(lines: readonly string[]): string {
  const question = [...lines].reverse().find((line) => line.includes("?"));
  return (question ?? lines.at(-1) ?? "").replace(/^[\s│|>❯]+/, "").trim();
}
