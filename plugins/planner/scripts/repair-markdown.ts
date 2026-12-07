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
 *      `*`, each one inside a word is escaped to `\*`.
 *   3. In a work log, a `> - [ ]` item between unprefixed items breaks the
 *      list into a quote. Its `"> "` prefix is removed. Work logs have no
 *      bands, so a quoted item there is always a leftover from the dashboard.
 *
 * Inline code (`...`), fenced code blocks, front matter and link targets
 * are never touched. A second run on a repaired file changes nothing.
 *
 * Usage:
 *   bun repair-markdown.ts <file>...            # repair in place, print each fix
 *   bun repair-markdown.ts --dry-run <file>...  # print the fixes, change nothing
 */

import { readFileSync, writeFileSync } from "node:fs";

const HTML_TAGS = new Set(
  "a abbr b br code del details div em i img kbd mark p pre s small span strong sub summary sup table tbody td th thead tr u ul ol li hr iframe".split(
    " ",
  ),
);

/** Split a line into [text, isCode] pieces on inline code and link targets. */
function pieces(line: string): [string, boolean][] {
  const out: [string, boolean][] = [];
  const re = /`[^`]*`|\]\([^)]*\)/g;
  let last = 0;
  for (const m of line.matchAll(re)) {
    out.push([line.slice(last, m.index), false]);
    out.push([m[0], true]);
    last = m.index! + m[0].length;
  }
  out.push([line.slice(last), false]);
  return out;
}

/** Apply the tag and star repairs to one line, outside code and link targets. */
export function repairLine(line: string): string {
  let parts = pieces(line);

  parts = parts.map(([t, code]) => [
    code
      ? t
      : t.replace(
          /(^|[^\\])<(\/?)([a-zA-Z][\w-]*)>/g,
          (all, pre, slash, name) =>
            HTML_TAGS.has(name.toLowerCase())
              ? all
              : `${pre}\\<${slash}${name}>`,
        ),
    code,
  ]);

  const singles =
    parts
      .filter(([, code]) => !code)
      .map(([t]) => t.replace(/\\\*/g, "").replace(/\*\*/g, ""))
      .join("")
      .split("*").length - 1;
  if (singles % 2 === 1) {
    parts = parts.map(([t, code]) => [
      code ? t : t.replace(/(?<=[\w-])\*(?=[\w/-])|(?<=-)\*(?=\s|$)/g, "\\*"),
      code,
    ]);
  }

  return parts.map(([t]) => t).join("");
}

const isItem = (l: string) => /^- \[[ x]\] /.test(l);
const isQuotedItem = (l: string) => /^> - \[[ x]\] /.test(l);

/** Repair a whole file. `workLog` turns on the stray-quote repair. */
export function repair(
  text: string,
  workLog: boolean,
): { text: string; fixes: string[] } {
  const lines = text.split("\n");
  const fixes: string[] = [];
  let inFrontMatter = lines[0] === "---";
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (inFrontMatter) {
      if (i > 0 && lines[i] === "---") inFrontMatter = false;
      continue;
    }
    // A fenced code block is shown as written, so it needs no repair.
    if (/^\s*(```|~~~)/.test(lines[i] ?? "")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    let l = lines[i];
    if (
      workLog &&
      isQuotedItem(l) &&
      (isItem(lines[i - 1] ?? "") || isItem(lines[i + 1] ?? ""))
    )
      l = l.slice(2);
    l = repairLine(l);
    if (l !== lines[i]) {
      fixes.push(`line ${i + 1}: ${lines[i].slice(0, 70)}`);
      lines[i] = l;
    }
  }
  return { text: lines.join("\n"), fixes };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const files = args.filter((a) => a !== "--dry-run");
  let total = 0;
  for (const f of files) {
    const before = readFileSync(f, "utf8");
    const { text, fixes } = repair(before, /Work Logs\//.test(f));
    for (const x of fixes) console.log(`${f}: ${x}`);
    total += fixes.length;
    if (!dry && text !== before) writeFileSync(f, text);
  }
  console.log(
    total
      ? `${dry ? "Would repair" : "Repaired"} ${total} lines`
      : "Nothing to repair",
  );
}
