#!/usr/bin/env bun
/**
 * Check Claude Code memory indexes for near-duplicate entries, dead links,
 * files the index does not list, and size. Report only: it changes nothing
 * and always exits 0 unless a folder cannot be read.
 *
 *   bun memory-check.ts [memory folder ...]
 *
 * With no folder it checks the memory folder of every project, under each
 * Claude account folder in the home folder (`.claude`, `.claude-b` and so on).
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Claude Code loads the first 200 lines or 25 KB of MEMORY.md, whichever
 * comes first (code.claude.com/docs/en/memory, read 13 Dec 2026). The check
 * warns at 80% of each.
 */
export const LOAD_LINES = 200;
export const LOAD_BYTES = 25_000;
export const WARN_SHARE = 0.8;
/** An index line longer than this holds memory content, which belongs in the file. */
export const ENTRY_CHARS = 200;
/** Two entries that share this part of their words are reported as a pair. */
export const DUPLICATE_SHARE = 0.5;

export type Finding = {
  kind: "duplicate" | "dead-link" | "unlisted" | "size" | "long-entry";
  text: string;
};

type Entry = { line: number; title: string; link: string; words: Set<string> };

const ENTRY = /^\s*[-*]\s+\[([^\]]*)\]\(([^)]+)\)(.*)$/;

/** Words of four letters or more, lower case, so short joining words do not count. */
function words(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);
}

/** The index's entries: one per list line that links to a file. */
export function entries(index: string): Entry[] {
  const found: Entry[] = [];
  index.split("\n").forEach((raw, i) => {
    const m = ENTRY.exec(raw);
    if (!m) return;
    const [, title, link, rest] = m;
    found.push({ line: i + 1, title, link, words: words(`${title} ${rest}`) });
  });
  return found;
}

/**
 * The file a link names: without its anchor and a leading `./`, and decoded.
 * A link with a broken percent escape is kept as written.
 */
export function fileName(link: string): string {
  const path = link.split("#")[0].replace(/^(\.\/)+/, "");
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** The share of words two entries have in common, from 0 to 1. */
export function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both);
}

/**
 * Every finding for one index. `files` are the names in the memory folder,
 * the index file included or not.
 */
export function check(index: string, files: string[]): Finding[] {
  const findings: Finding[] = [];
  const list = entries(index);
  const names = new Set(files.filter((f) => f !== "MEMORY.md"));

  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const same = a.link === b.link;
      const share = overlap(a.words, b.words);
      if (!same && share < DUPLICATE_SHARE) continue;
      const why = same
        ? "same file"
        : `${Math.round(share * 100)}% of words shared`;
      findings.push({
        kind: "duplicate",
        text: `lines ${a.line} and ${b.line} (${why}): "${a.title}" and "${b.title}"`,
      });
    }
  }

  const linked = new Set<string>();
  for (const e of list) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(e.link)) continue; // a web address, not a file
    const name = fileName(e.link);
    linked.add(name);
    if (!names.has(name)) {
      findings.push({
        kind: "dead-link",
        text: `line ${e.line} links to ${name}, which does not exist`,
      });
    }
  }
  for (const name of [...names].sort()) {
    if (name.endsWith(".md") && !linked.has(name)) {
      findings.push({ kind: "unlisted", text: `${name} is not in the index` });
    }
  }

  const lines = index.split("\n").length - (index.endsWith("\n") ? 1 : 0);
  const bytes = Buffer.byteLength(index);
  if (lines > LOAD_LINES * WARN_SHARE) {
    findings.push({
      kind: "size",
      text: `${lines} lines, and only the first ${LOAD_LINES} load`,
    });
  }
  if (bytes > LOAD_BYTES * WARN_SHARE) {
    findings.push({
      kind: "size",
      text: `${bytes} bytes, and only the first ${LOAD_BYTES} load`,
    });
  }
  const long = index
    .split("\n")
    .filter((l) => ENTRY.test(l) && l.length > ENTRY_CHARS).length;
  if (long > 0) {
    findings.push({
      kind: "long-entry",
      text: `${long} index line(s) longer than ${ENTRY_CHARS} characters`,
    });
  }
  return findings;
}

/**
 * Every memory folder with an index, under each Claude account folder in
 * `home`. Accounts can share one folder through a link, so each real folder
 * is listed once.
 */
export function memoryFolders(home: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const account of readdirSync(home)
    .filter((n) => n.startsWith(".claude"))
    .sort()) {
    const projects = join(home, account, "projects");
    if (!existsSync(projects)) continue;
    for (const project of readdirSync(projects).sort()) {
      const folder = join(projects, project, "memory");
      if (!existsSync(join(folder, "MEMORY.md"))) continue;
      const real = realpathSync(folder);
      if (seen.has(real)) continue;
      seen.add(real);
      found.push(folder);
    }
  }
  return found;
}

/** The report for a set of folders: one block per folder with findings. */
export function report(folders: string[]): string {
  const out: string[] = [];
  let clean = 0;
  for (const folder of folders) {
    const findings = check(
      readFileSync(join(folder, "MEMORY.md"), "utf8"),
      readdirSync(folder),
    );
    if (findings.length === 0) {
      clean++;
      continue;
    }
    out.push(folder, ...findings.map((f) => `  ${f.kind}: ${f.text}`), "");
  }
  out.push(
    `Memory indexes checked: ${folders.length}, with nothing to report: ${clean}.`,
  );
  return out.join("\n");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  console.log(report(args.length > 0 ? args : memoryFolders(homedir())));
}
