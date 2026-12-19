/**
 * unsent-logic — which roster sessions hold text in their input box that
 * was typed and not sent, from what Herdr reports. No I/O: unsent.ts reads
 * Herdr and the roster.
 */
import { claudeName, type TerminalDetail } from "./blocked-logic.ts";
import { rosterMatch } from "./roster.ts";

/** A terminal as `hc ls --json` lists it, as far as this needs it. */
export type ListedTerminal = {
  address?: unknown;
  agent?: unknown;
  status?: unknown;
};

/** A roster session whose input box holds unsent text. */
export type Unsent = {
  address: string;
  /** The roster name the session falls under. */
  name: string;
  /** The text in the input box, on one line. */
  text: string;
};

// Colour and cursor sequences, which a terminal's screen text can still hold.
// eslint-disable-next-line no-control-regex
const ESCAPES = /\u001B\[[0-9;?]*[ -/]*[@-~]/g;
/** A line that Claude Code draws above and below its input box. */
const RULE = /^[─━]{10,}/;
/** The mark that starts the input box, and the spaces after it. */
const PROMPT = /^[❯>][ \u00A0]?/;

/**
 * The addresses of the Claude Code terminals that wait for a prompt. A
 * working session's box holds what the operator types for later, and a
 * blocked one shows a dialog, so both are left out.
 */
export function waitingAddresses(listed: readonly ListedTerminal[]): string[] {
  return listed
    .filter(
      (t) =>
        t.agent === "claude-code" &&
        t.status !== "working" &&
        t.status !== "blocked",
    )
    .map((t) => (typeof t.address === "string" ? t.address : ""))
    .filter(Boolean);
}

/**
 * The text in the input box at the bottom of a Claude Code screen, on one
 * line and cut at `width` characters, or an empty string. The box is the
 * lines between the last two rules, and its first line starts with the
 * prompt mark. A screen with no such box gives an empty string.
 */
export function inputBoxText(screen: string, width = 400): string {
  const lines = screen
    .replace(ESCAPES, "")
    .split("\n")
    .map((line) => line.trimEnd());
  const below = lines.findLastIndex((line) => RULE.test(line));
  if (below < 1) return "";
  const above = lines.findLastIndex(
    (line, index) => index < below && RULE.test(line),
  );
  if (above === -1) return "";
  const box = lines.slice(above + 1, below);
  if (!PROMPT.test(box[0] ?? "")) return "";
  const text = [box[0].replace(PROMPT, ""), ...box.slice(1)]
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ");
  return text.length > width ? `${text.slice(0, width)}…` : text;
}

// One colour or style sequence, with its numbers.
// eslint-disable-next-line no-control-regex
const STYLE = /^\u001B\[([0-9;]*)m/;
// Any other escape sequence.
// eslint-disable-next-line no-control-regex
const OTHER_ESCAPE = /^\u001B(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007]*\u0007|.)/;

/** Text without its escape sequences. */
const plain = (text: string): string => text.replace(ESCAPES, "");

/**
 * The text a person typed in the input box, on one line, from a screen
 * that still holds its style sequences, or an empty string. The box is
 * found as inputBoxText finds it. Claude Code draws its own suggestion for
 * the next prompt dim, and typed text plain, so dim text is left out. Text
 * drawn in reverse is the cursor and is left out too.
 */
export function typedText(styled: string, width = 400): string {
  const lines = styled.split(/\r?\n/);
  const isRule = (line: string) => RULE.test(plain(line).trim());
  const below = lines.findLastIndex(isRule);
  if (below < 1) return "";
  const above = lines.findLastIndex(
    (line, index) => index < below && isRule(line),
  );
  if (above === -1) return "";
  const box = lines.slice(above + 1, below);
  if (!PROMPT.test(plain(box[0] ?? "").trimStart())) return "";

  let dim = false;
  let reverse = false;
  const typed: string[] = [];
  for (const [row, line] of box.entries()) {
    let rest = line;
    let kept = "";
    // The first prompt mark on the first line starts the box. Marks after
    // it are part of what was typed.
    let pastPrompt = row > 0;
    while (rest) {
      const style = STYLE.exec(rest);
      if (style) {
        const codes = style[1] === "" ? ["0"] : style[1].split(";");
        for (let index = 0; index < codes.length; index++) {
          const code = codes[index];
          // 38, 48 and 58 start a colour, and the numbers after them are
          // its parts, not styles.
          if (code === "38" || code === "48" || code === "58") {
            index += codes[index + 1] === "2" ? 4 : 2;
          } else if (code === "0") {
            dim = false;
            reverse = false;
          } else if (code === "2") dim = true;
          else if (code === "22") dim = false;
          else if (code === "7") reverse = true;
          else if (code === "27") reverse = false;
        }
        rest = rest.slice(style[0].length);
        continue;
      }
      const other = OTHER_ESCAPE.exec(rest);
      if (other) {
        rest = rest.slice(other[0].length);
        continue;
      }
      if (!pastPrompt) pastPrompt = rest[0] === "❯" || rest[0] === ">";
      else if (!dim && !reverse) kept += rest[0];
      rest = rest.slice(1);
    }
    kept = kept.replaceAll("\u00A0", " ").trim();
    if (kept) typed.push(kept);
  }
  const text = typed.join(" ");
  return text.length > width ? `${text.slice(0, width)}…` : text;
}

/**
 * The terminals that belong to a roster name and whose input box holds
 * text, from plain screens. The text can still be Claude Code's own
 * suggestion: typedText tells the two apart. A terminal with no roster
 * name is left out, because the nudge loop works with roster sessions only.
 */
export function unsentRoster(
  details: readonly TerminalDetail[],
  screens: Readonly<Record<string, string>>,
  names: readonly string[],
): Unsent[] {
  const found: Unsent[] = [];
  for (const detail of details) {
    const address = detail.address ?? "";
    const text = inputBoxText(screens[address] ?? "");
    const name = rosterName(detail, names);
    if (!address || !name || !text) continue;
    found.push({ address, name, text });
  }
  return found;
}

/** The roster name a terminal's session falls under, or null. */
export function rosterName(
  detail: TerminalDetail,
  names: readonly string[],
): null | string {
  const session = claudeName(detail);
  return session ? rosterMatch(session, names) : null;
}
