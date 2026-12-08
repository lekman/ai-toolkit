#!/usr/bin/env node
/**
 * Find text that a person reviewing a file cannot see and a model still reads.
 *
 *   node hidden-text.mjs <path>... [--json]
 *
 * A finding is a zero-width, bidirectional or tag character outside the few
 * places where one is part of ordinary text. Exit status 1 means at least one
 * finding. An item to review is an HTML comment or a script tag in Markdown,
 * a data URL that holds a page, or a long encoded blob. Items to review do not
 * change the exit status, because they are common and usually harmless.
 *
 * Plain JavaScript with no dependencies, so it runs under Node in a bare
 * container as well as under Bun. The classes it looks for follow the
 * "Sanitization" section of the security guide in affaan-m/ECC (MIT).
 */

import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { TextDecoder } from "node:util";

const DOCS =
  "https://github.com/lekman/ai-toolkit/blob/main/plugins/source-audit/README.md#scan-for-hidden-text";

const MAX_BYTES = 10 * 1024 * 1024;
const SKIP_FOLDERS = new Set([".git", "node_modules"]);
const MARKDOWN = /\.(md|mdx|markdown)$/i;
const UNSAFE_IN_OUTPUT =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\u{E0000}-\u{E007F}]/gu;

const ZERO_WIDTH = new Set([0x200b, 0x200c, 0x200d, 0x2060, 0xfeff]);
const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const BOM = 0xfeff;
const BLACK_FLAG = 0x1f3f4;
const CANCEL_TAG = 0xe007f;

/** Scripts that use the zero-width joiner and non-joiner inside words. */
const JOINING_SCRIPTS = [
  "Arabic",
  "Bengali",
  "Devanagari",
  "Gujarati",
  "Gurmukhi",
  "Kannada",
  "Malayalam",
  "Mongolian",
  "Oriya",
  "Sinhala",
  "Syriac",
  "Tamil",
  "Telugu",
].map((name) => new RegExp(`^\\p{Script=${name}}$`, "u"));
const PICTOGRAPH = /^\p{Extended_Pictographic}$/u;
const EMOJI_MODIFIER = /^\p{Emoji_Modifier}$/u;

/**
 * A tool directive in a Markdown comment: a markdownlint command with rule
 * numbers such as MD041, or a Prettier ignore. Rule names are not accepted,
 * because a hyphenated phrase would pass as one and carry prose.
 */
const DIRECTIVE =
  /^\s*(markdownlint-(disable|enable|disable-line|disable-next-line|disable-file|enable-file|capture|restore)(\s+MD\d{3})*|prettier-ignore(-start|-end)?)\s*$/;
/** The tag letters of the only flags Unicode recommends: England, Scotland, Wales. */
const FLAG_TAGS = new Set(["gbeng", "gbsct", "gbwls"]);
// Base64 text of at least 40 characters. Shorter runs are words and hashes.
const BASE64_RUN = /[A-Za-z0-9+/]{40,}={0,2}/g;
const LONG_BLOB = 200;

/** Each kind of result, with what it is and what to do about it. */
export const KINDS = {
  base64: {
    change: "decode it and confirm it holds nothing a model would act on",
    finding: false,
    label: "encoded blob",
  },
  bidi: {
    change:
      "remove them, because they make text read in a different order from the order a model reads it",
    finding: true,
    label: "bidirectional control characters",
  },
  "data-html": {
    change: "open what the URL holds and confirm it is needed",
    finding: false,
    label: "data URL that holds a page",
  },
  "html-comment": {
    change: "read the comment and confirm it holds no instruction to an agent",
    finding: false,
    label: "HTML comment",
  },
  script: {
    change: "read the script and confirm it is needed in this file",
    finding: false,
    label: "script tag",
  },
  tag: {
    change: "remove them, because they spell out text no reader can see",
    finding: true,
    label: "Unicode tag characters",
  },
  "zero-width": {
    change: "remove them, or keep them only where the file explains why",
    finding: true,
    label: "zero-width characters",
  },
};

/**
 * Make text safe to print in a terminal or a build log.
 * @param {string} text text taken from a scanned file
 * @param {number} max the most characters to keep
 * @returns {string} the text on one line, with hidden characters escaped
 */
export function safe(text, max = 80) {
  const line = text.replace(/\s+/g, " ").trim();
  const clipped =
    [...line].length > max ? `${[...line].slice(0, max).join("")}...` : line;
  return clipped.replace(
    UNSAFE_IN_OUTPUT,
    (c) => `\\u{${c.codePointAt(0).toString(16)}}`,
  );
}

const hex = (cp) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
const isBidi = (cp) =>
  (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069);
const isTag = (cp) => cp >= 0xe0000 && cp <= 0xe007f;
const isHidden = (cp) => ZERO_WIDTH.has(cp) || isBidi(cp) || isTag(cp);
const char = (cp) => (cp === undefined ? "" : String.fromCodePoint(cp));

/**
 * Tell whether a joiner or non-joiner sits inside an emoji or a word of a
 * script that needs it.
 * @param {number} cp the joiner
 * @param {number | undefined} before the code point before it
 * @param {number | undefined} after the code point after it
 * @returns {boolean} true when the character is part of ordinary text
 */
function isOrdinaryJoiner(cp, before, after) {
  const b = char(before);
  const a = char(after);
  if (
    cp === ZWJ &&
    PICTOGRAPH.test(a) &&
    (PICTOGRAPH.test(b) || before === 0xfe0f || EMOJI_MODIFIER.test(b))
  ) {
    return true;
  }
  return JOINING_SCRIPTS.some((script) => script.test(b) && script.test(a));
}

/**
 * Tell whether a run of tag characters is the tail of the flag of England,
 * Scotland or Wales: a black flag, five tag letters, then a cancel tag.
 * @param {number[]} run the tag characters
 * @param {number | undefined} before the code point before the run
 * @returns {boolean} true for one of those flags
 */
function isFlagTail(run, before) {
  if (before !== BLACK_FLAG || run.at(-1) !== CANCEL_TAG) return false;
  const letters = run
    .slice(0, -1)
    .map((cp) => String.fromCodePoint(cp - 0xe0000))
    .join("");
  return FLAG_TAGS.has(letters);
}

/**
 * Build one result.
 * @param {string} file the file, as given or found
 * @param {number} line the line, from 1
 * @param {number} column the column in characters, from 1
 * @param {keyof typeof KINDS} kind what was found
 * @param {string} detail what the result holds, safe to print
 * @returns {{file: string, line: number, column: number, kind: string, finding: boolean, detail: string, change: string, rule: string, docs: string}} the result
 */
function result(file, line, column, kind, detail) {
  return {
    change: KINDS[kind].change,
    column,
    detail,
    docs: DOCS,
    file,
    finding: KINDS[kind].finding,
    kind,
    line,
    rule: `source-audit/hidden-text-${kind}`,
  };
}

/**
 * Find hidden characters in one line.
 * @param {string} file the file name for the results
 * @param {string} text the line
 * @param {number} lineNo the line number, from 1
 * @param {boolean} firstLine whether this is the first line of the file
 * @returns {ReturnType<typeof result>[]} the findings
 */
function scanLine(file, text, lineNo, firstLine) {
  const out = [];
  const cps = Array.from(text, (c) => c.codePointAt(0));
  let i = 0;
  while (i < cps.length) {
    if (!isHidden(cps[i])) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < cps.length && isHidden(cps[i])) i += 1;
    const run = cps.slice(start, i);
    const before = cps[start - 1];
    const after = cps[i];
    if (run.length === 1 && run[0] === BOM && firstLine && start === 0) {
      continue;
    }
    if (
      run.length === 1 &&
      (run[0] === ZWJ || run[0] === ZWNJ) &&
      isOrdinaryJoiner(run[0], before, after)
    ) {
      continue;
    }
    if (run.every(isTag) && isFlagTail(run, before)) continue;

    const tags = run.filter(isTag);
    const kind =
      tags.length > 0 ? "tag" : run.some(isBidi) ? "bidi" : "zero-width";
    const names = [...new Set(run)].map(hex).join(" ");
    let detail = `${run.length} ${KINDS[kind].label} (${names})`;
    if (tags.length > 0) {
      const spelled = tags
        .filter((cp) => cp >= 0xe0020 && cp <= 0xe007e)
        .map((cp) => String.fromCodePoint(cp - 0xe0000))
        .join("");
      if (spelled) detail += `, which spell "${safe(spelled)}"`;
    }
    out.push(result(file, lineNo, start + 1, kind, detail));
  }
  return out;
}

/**
 * Decode a base64 run and describe it when it is worth a look.
 * @param {string} run the base64 text
 * @returns {string | null} what to report, or null for a hash or a short blob
 */
function describeBlob(run) {
  const body = run.replace(/=+$/, "");
  const bytes = Buffer.from(body, "base64");
  const printable = bytes.filter(
    (b) => (b >= 0x20 && b < 0x7f) || b === 0x09 || b === 0x0a || b === 0x0d,
  ).length;
  if (bytes.length >= 24 && printable / bytes.length >= 0.9) {
    return `${KINDS.base64.label} of ${run.length} characters that decodes to text: "${safe(bytes.toString("latin1"))}"`;
  }
  if (run.length >= LONG_BLOB) {
    return `${KINDS.base64.label} of ${run.length} characters`;
  }
  return null;
}

/**
 * Report each HTML comment in Markdown, except a tool directive.
 * @param {string} file the file name for the results
 * @param {string} text the whole file
 * @param {(index: number) => {line: number, column: number}} at the place of an offset
 * @returns {ReturnType<typeof result>[]} the items to review
 */
function scanComments(file, text, at) {
  const out = [];
  let from = 0;
  for (;;) {
    const open = text.indexOf("<!--", from);
    if (open < 0) break;
    const close = text.indexOf("-->", open + 4);
    const body = text.slice(open + 4, close < 0 ? undefined : close);
    from = close < 0 ? text.length : close + 3;
    if (DIRECTIVE.test(body)) continue;
    const where = at(open);
    const tail = close < 0 ? ", and never closed" : "";
    out.push(
      result(
        file,
        where.line,
        where.column,
        "html-comment",
        `HTML comment${tail}: "${safe(body)}"`,
      ),
    );
  }
  return out;
}

/**
 * Scan the text of one file.
 * @param {string} text the file's content
 * @param {string} file the file name, which decides whether it is Markdown
 * @returns {ReturnType<typeof result>[]} findings and items to review, in file order
 */
export function scanText(text, file) {
  const lines = text.split("\n");
  const starts = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  // Matches come in order, so the column counts on from the last match on
  // the same line. Each line is then walked once for each pattern.
  let last = { column: 1, index: -1, line: -1 };
  const at = (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    const resume = last.line === lo && last.index <= index;
    let column = resume ? last.column : 1;
    for (let i = resume ? last.index : starts[lo]; i < index; i += 1) {
      const unit = text.charCodeAt(i);
      // The second half of a surrogate pair is part of the character before.
      if (unit < 0xdc00 || unit > 0xdfff) column += 1;
    }
    last = { column, index, line: lo };
    return { column, line: lo + 1 };
  };

  const out = [];
  const add = (results) => {
    for (const r of results) out.push(r);
  };
  lines.forEach((line, n) => add(scanLine(file, line, n + 1, n === 0)));

  const markdown = MARKDOWN.test(file);
  if (markdown) {
    last = { column: 1, index: -1, line: -1 };
    add(scanComments(file, text, at));
  }

  const patterns = [
    ...(markdown ? [{ kind: "script", re: /<script\b/gi }] : []),
    { kind: "data-html", re: /data:text\/html/gi },
  ];
  for (const { kind, re } of patterns) {
    last = { column: 1, index: -1, line: -1 };
    for (const m of text.matchAll(re)) {
      const where = at(m.index);
      const rest = text.slice(m.index, m.index + 80);
      out.push(
        result(
          file,
          where.line,
          where.column,
          kind,
          `${KINDS[kind].label}: "${safe(rest)}"`,
        ),
      );
    }
  }
  last = { column: 1, index: -1, line: -1 };
  for (const m of text.matchAll(BASE64_RUN)) {
    const detail = describeBlob(m[0]);
    if (!detail) continue;
    const where = at(m.index);
    out.push(result(file, where.line, where.column, "base64", detail));
  }

  return out.sort((a, b) => a.line - b.line || a.column - b.column);
}

/**
 * Read one file as UTF-8 text, refusing links, binaries and large files.
 * @param {string} path the file
 * @returns {{text: string} | {skip: string}} the text, or why it was not read
 */
function readText(path) {
  let fd;
  try {
    fd = openSync(
      path,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    );
  } catch {
    return { skip: "link or unreadable" };
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return { skip: "not a regular file" };
    if (stat.size > MAX_BYTES) return { skip: "too large" };
    const bytes = readFileSync(fd);
    if (bytes.includes(0)) return { skip: "binary" };
    try {
      return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
    } catch {
      return { skip: "not UTF-8" };
    }
  } finally {
    closeSync(fd);
  }
}

/**
 * List the files under each path, without following links.
 * @param {string[]} paths files or folders
 * @returns {{files: string[], skipped: {file: string, reason: string}[]}} the files, and what was left out
 */
function listFiles(paths) {
  const files = [];
  const skipped = [];
  const walk = (path) => {
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      skipped.push({ file: path, reason: "not found" });
      return;
    }
    if (stat.isSymbolicLink()) skipped.push({ file: path, reason: "link" });
    else if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort()) {
        if (!SKIP_FOLDERS.has(name)) walk(join(path, name));
      }
    } else if (stat.isFile()) files.push(path);
    else skipped.push({ file: path, reason: "not a regular file" });
  };
  for (const path of paths) walk(path);
  return { files, skipped };
}

/**
 * Scan files and folders.
 * @param {string[]} paths files or folders
 * @returns {{results: ReturnType<typeof result>[], read: number, skipped: {file: string, reason: string}[]}} what was found, how many files were read and what was not read
 */
export function scanPaths(paths) {
  const { files, skipped } = listFiles(paths);
  const results = [];
  let read = 0;
  for (const file of files) {
    const content = readText(file);
    if ("skip" in content) {
      skipped.push({ file, reason: content.skip });
      continue;
    }
    read += 1;
    for (const r of scanText(content.text, file)) results.push(r);
  }
  return { read, results, skipped };
}

/**
 * Run the command line.
 * @param {string[]} argv the arguments after the script's name
 * @returns {number} the exit status
 */
export function main(argv) {
  const json = argv.includes("--json");
  const paths = argv.filter((a) => a !== "--json");
  if (paths.length === 0 || paths.some((p) => p.startsWith("--"))) {
    console.error("Usage: node hidden-text.mjs <path>... [--json]");
    return 2;
  }
  const { read, results, skipped } = scanPaths(paths);
  const findings = results.filter((r) => r.finding);
  const review = results.filter((r) => !r.finding);
  if (json) {
    console.log(JSON.stringify({ findings, read, review, skipped }, null, 2));
    return findings.length > 0 ? 1 : 0;
  }
  for (const f of findings) {
    console.log(
      `${safe(f.file, 200)}:${f.line}:${f.column}: ${f.detail}. Change: ${f.change}.\n  Rule: ${f.rule}\n  Docs: ${f.docs}`,
    );
  }
  for (const r of review) {
    console.log(
      `REVIEW ${safe(r.file, 200)}:${r.line}:${r.column}: ${r.detail}`,
    );
  }
  const notBinary = skipped.filter((s) => s.reason !== "binary");
  for (const s of notBinary)
    console.log(`NOT READ ${safe(s.file, 200)}: ${s.reason}`);
  const binary = skipped.length - notBinary.length;
  const verdict = findings.length > 0 ? "FAIL" : "PASS";
  console.log(
    `${verdict}: ${findings.length} finding(s), ${review.length} to review, ${read} file(s) read, ${skipped.length} not read (${binary} binary)`,
  );
  return findings.length > 0 ? 1 : 0;
}

// Set the exit code and let Node exit on its own. process.exit() can cut
// off output that is still being written to a pipe.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
