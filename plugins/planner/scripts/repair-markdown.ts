#!/usr/bin/env bun
/**
 * repair-markdown — fix the markdown that Obsidian renders wrongly in the
 * dashboard and the work logs, without changing a word.
 *
 * Each repair adds or removes markup only:
 *
 *   1. A bare `<name>` outside inline code, such as `accounts/<id>/`, is read
 *      as an HTML tag and disappears. It is escaped to `\<name>`.
 *   2. A lone `*` inside a word, such as `api-test-*`, opens italics that run
 *      to the next `*` on the line. On a line with an odd number of single
 *      `*`, the ones that pair up as emphasis are kept, and each one left
 *      over inside a word is escaped to `\*`.
 *   3. In a work log, a `> - [ ]` item in a run of task items that also holds
 *      unprefixed items breaks the list into a quote. Its `"> "` prefix is
 *      removed. Work logs have no
 *      bands, so a quoted item there is always a leftover from the dashboard.
 *
 * Inline code (`...`), fenced code blocks, front matter and link targets
 * are never touched. A second run on a repaired file changes nothing.
 *
 * Usage:
 *   bun repair-markdown.ts <file>...            # repair in place, print each fix
 *   bun repair-markdown.ts --dry-run <file>...  # print the fixes, change nothing
 *
 * A file that does not exist is skipped. A file that changed between the read
 * and the write is not written, and the run exits with 1.
 */

import { readFileSync, writeFileSync } from "node:fs";

// Element names Obsidian renders or drops as HTML. Any other `<name>` is a
// placeholder in prose.
const HTML_TAGS = new Set(
  (
    "a abbr address article aside audio b bdi bdo blockquote br button canvas " +
    "caption cite code col colgroup data dd del details dfn dialog div dl dt " +
    "em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i iframe img " +
    "input ins kbd label legend li main mark nav ol p picture pre q rp rt " +
    "ruby s samp section small source span strong sub summary sup svg table " +
    "tbody td tfoot th thead time tr u ul var video wbr"
  ).split(" "),
);

/**
 * Split a line into [text, isCode] pieces on inline code and link targets.
 * An inline code span closes on a run of backticks as long as the one that
 * opened it.
 */
function pieces(line: string): [string, boolean][] {
  const out: [string, boolean][] = [];
  const re = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|\]\([^)]*\)/g;
  let last = 0;
  for (const m of line.matchAll(re)) {
    out.push([line.slice(last, m.index), false]);
    out.push([m[0], true]);
    last = m.index! + m[0].length;
  }
  out.push([line.slice(last), false]);
  return out;
}

const IN_WORD_STAR = /^(?:[\w-]\*[\w/-]|-\*(?:\s|$))/;

/**
 * The single `*` of one piece of text that pair up with no partner, as
 * offsets. A `*` closes the nearest open one when text stands before it, and
 * opens when text stands after it.
 */
function loneStars(text: string): number[] {
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\") {
      i++;
      continue;
    }
    if (text[i] !== "*") continue;
    if (text[i + 1] === "*") {
      while (text[i + 1] === "*") i++;
      continue;
    }
    const before = text[i - 1];
    const after = text[i + 1];
    // A `*` with space on both sides is a plain character and pairs with
    // nothing.
    if (before !== undefined && !/\s/.test(before) && open.length) open.pop();
    else if (after !== undefined && !/\s/.test(after)) open.push(i);
  }
  return open;
}

/** Apply the tag and star repairs to one line, outside code and link targets. */
export function repairLine(line: string): string {
  return pieces(line)
    .map(([text, code]) => {
      if (code) return text;
      let t = text.replace(
        /(?<!\\)<(\/?)([a-zA-Z][\w-]*)>/g,
        (all, slash, name) =>
          HTML_TAGS.has(name.toLowerCase()) ? all : `\\<${slash}${name}>`,
      );
      const lone = loneStars(t).filter((i) =>
        IN_WORD_STAR.test(t.slice(Math.max(0, i - 1), i + 2)),
      );
      for (const i of lone.reverse()) t = `${t.slice(0, i)}\\${t.slice(i)}`;
      return t;
    })
    .join("");
}

const isItem = (l: string) => /^- \[[ x]\] /.test(l);
const isQuotedItem = (l: string) => /^> - \[[ x]\] /.test(l);
const bare = (l: string) => l.replace(/\r$/, "");

/**
 * The lines of a work log whose `"> "` prefix is a leftover: every quoted
 * item in a run of task items that also holds an unquoted one.
 */
function strayQuotes(lines: string[]): Set<number> {
  const stray = new Set<number>();
  for (let i = 0; i < lines.length;) {
    let end = i;
    while (
      end < lines.length &&
      (isItem(lines[end]!) || isQuotedItem(lines[end]!))
    )
      end++;
    if (end === i) {
      i++;
      continue;
    }
    const run = lines.slice(i, end);
    if (run.some(isItem))
      run.forEach((l, k) => {
        if (isQuotedItem(l)) stray.add(i + k);
      });
    i = end;
  }
  return stray;
}

/** Repair a whole file. `workLog` turns on the stray-quote repair. */
export function repair(
  text: string,
  workLog: boolean,
): { text: string; fixes: string[] } {
  const lines = text.split("\n");
  const fixes: string[] = [];
  const stray = workLog ? strayQuotes(lines) : new Set<number>();
  let inFrontMatter = bare(lines[0] ?? "") === "---";
  // The marker that opened the fenced code block the loop is in.
  let fence: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (inFrontMatter) {
      if (i > 0 && bare(line) === "---") inFrontMatter = false;
      continue;
    }
    // A fenced code block is shown as written, so it needs no repair. It
    // closes on a line of the same character, at least as long as the
    // opening one, with nothing after it.
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence === undefined) {
      if (marker) {
        fence = marker[1]!;
        continue;
      }
    } else {
      if (
        marker &&
        marker[1]![0] === fence[0] &&
        marker[1]!.length >= fence.length &&
        marker[2]!.trim() === ""
      )
        fence = undefined;
      continue;
    }
    const repaired = repairLine(stray.has(i) ? line.slice(2) : line);
    if (repaired !== line) {
      fixes.push(`line ${i + 1}: ${line.slice(0, 70)}`);
      lines[i] = repaired;
    }
  }
  return { text: lines.join("\n"), fixes };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const files = args.filter((a) => a !== "--dry-run");
  const read = (f: string): string | undefined => {
    try {
      return readFileSync(f, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw e;
    }
  };
  let total = 0;
  let refused = 0;
  for (const f of files) {
    const before = read(f);
    if (before === undefined) {
      console.log(`${f}: not there, skipped`);
      continue;
    }
    const { text, fixes } = repair(before, /Work Logs\//.test(f));
    if (!dry && text !== before) {
      // Another session can write the file between the read and the write.
      if (read(f) !== before) {
        console.error(
          `${f} changed while this run was working. Not written; run it again.`,
        );
        refused++;
        continue;
      }
      writeFileSync(f, text);
    }
    for (const x of fixes) console.log(`${f}: ${x}`);
    total += fixes.length;
  }
  console.log(
    total
      ? `${dry ? "Would repair" : "Repaired"} ${total} lines`
      : "Nothing to repair",
  );
  if (refused) process.exit(1);
}
