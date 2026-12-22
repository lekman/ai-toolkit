#!/usr/bin/env bun
// Share of use per model, for main sessions, subagents that only read and
// subagents that change files, over a period, weighted by token cost. It
// reads the local Claude Code transcripts and prints only counts and shares,
// never their content.
//
//   bun model-share.ts --from 2026-12-15 --to 2026-12-22 [--root <projects folder>]... [--json]
//
// With no --root it reads every ~/.claude*/projects folder.
import {
  closeSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";

/** USD per million tokens. */
export interface Price {
  input: number;
  write5m: number;
  write1h: number;
  read: number;
  output: number;
}

const price = (
  input: number,
  write5m: number,
  write1h: number,
  read: number,
  output: number,
): Price => ({ input, write5m, write1h, read, output });

/**
 * List prices from https://platform.claude.com/docs/en/about-claude/pricing,
 * read on 22 December 2026. The first pattern that matches a model id wins.
 * Haiku 5.5 costs more for a prompt over 100,000 tokens; see `priceOf`.
 */
export const PRICES: [RegExp, Price][] = [
  [/fable-5-2/, price(8, 10, 16, 0.2, 40)],
  [/fable/, price(10, 12.5, 20, 0.25, 50)],
  [/opus-5-[5-9]/, price(4, 5, 8, 0.2, 20)],
  // Opus 4 and 4.1, which the page lists as retired.
  [/opus-4-(1|2025|0)|opus-4$/, price(15, 18.75, 30, 1.5, 75)],
  [/opus/, price(5, 6.25, 10, 0.5, 25)],
  [/sonnet-5-[5-9]/, price(2, 2.5, 4, 0.1, 10)],
  [/sonnet-5/, price(2, 2.5, 4, 0.2, 10)],
  [/sonnet/, price(3, 3.75, 6, 0.3, 15)],
  [/haiku-5/, price(0.1, 0.125, 0.2, 0.01, 0.5)],
  [/3-5-haiku|haiku-3-5/, price(0.8, 1, 1.6, 0.08, 4)],
  [/3-haiku|haiku-3/, price(0.25, 0.3, 0.5, 0.03, 1.25)],
  [/haiku/, price(1, 1.25, 2, 0.1, 5)],
];
const HAIKU_LONG = price(0.5, 0.625, 1, 0.05, 2.5);

/** The token counts of one model reply, as the transcript records them. */
export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: {
    ephemeral_5m_input_tokens?: number;
    ephemeral_1h_input_tokens?: number;
  };
}

/** The price of a model for one reply, or null for a model with no known price. */
export function priceOf(model: string, usage: Usage): null | Price {
  const prompt =
    (usage.input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0);
  if (/haiku-5/.test(model) && prompt > 100_000) return HAIKU_LONG;
  return PRICES.find(([pattern]) => pattern.test(model))?.[1] ?? null;
}

/** What one reply cost in USD. */
export function costOf(model: string, usage: Usage): number {
  const p = priceOf(model, usage);
  if (!p) return 0;
  const created = usage.cache_creation_input_tokens ?? 0;
  const hour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const fiveMinutes =
    usage.cache_creation?.ephemeral_5m_input_tokens ?? created - hour;
  return (
    ((usage.input_tokens ?? 0) * p.input +
      fiveMinutes * p.write5m +
      hour * p.write1h +
      (usage.cache_read_input_tokens ?? 0) * p.read +
      (usage.output_tokens ?? 0) * p.output) /
    1_000_000
  );
}

/** The family a model id belongs to, which is what the report groups by. */
export function familyOf(model: string): string {
  return /fable|opus|sonnet|haiku/.exec(model)?.[0] ?? "other";
}

export type Role = "main" | "reading subagent" | "writing subagent";

/** Tools that change files. A subagent that calls one counts as writing. */
const WRITES = new Set(["Edit", "MultiEdit", "NotebookEdit", "Write"]);

/**
 * Shell commands that change a repository. A subagent that runs one through
 * Bash counts as writing too. Redirects, scratch folders and `rm` are left
 * out, because reviews and searches use them for temporary files. This is a
 * heuristic, and it misses a change made inside a script.
 */
const WRITING_COMMAND =
  /(^|[;&|(\n]\s*)(git(\s+(-[Cc]\s+\S+|--[a-z-]+(=\S+)?))*\s+(am|apply|cherry-pick|commit|merge|pull|push|rebase|reset|revert|worktree\s+add)(\s|$)|(sed|perl)\s+-i\b|gh\s+(pr\s+(create|merge)|issue\s+create)\b)/;

export interface Reply {
  /** The message id, which a forked transcript copies from its parent. */
  id: string;
  model: string;
  cost: number;
  /** Whether it is the transcript's first reply, where a fork's copy sits. */
  first: boolean;
}

/**
 * Read one transcript: its replies within the period, each once, and whether
 * it called a tool that changes files. A reply is written once per content
 * block, so replies are counted once per message id.
 */
export function readTranscript(
  text: string,
  from: string,
  to: string,
): { replies: Reply[]; writes: boolean } {
  const seen = new Set<string>();
  const replies: Reply[] = [];
  let writes = false;
  let replyCount = 0;
  for (const line of text.split("\n")) {
    if (!line.includes('"assistant"')) continue;
    let record: {
      type?: string;
      timestamp?: string;
      message?: {
        id?: string;
        model?: string;
        usage?: Usage;
        content?: {
          type?: string;
          name?: string;
          input?: { command?: unknown };
        }[];
      };
    };
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    const message = record.message;
    if (record.type !== "assistant" || !message) continue;
    const first = replyCount++ === 0;
    for (const block of message.content ?? [])
      if (
        block.type === "tool_use" &&
        (WRITES.has(block.name ?? "") ||
          (block.name === "Bash" &&
            typeof block.input?.command === "string" &&
            WRITING_COMMAND.test(block.input.command)))
      )
        writes = true;
    const day = (record.timestamp ?? "").slice(0, 10);
    if (day < from || day > to) continue;
    if (!message.usage || !message.model || message.model === "<synthetic>")
      continue;
    const key = message.id ?? line;
    if (seen.has(key)) continue;
    seen.add(key);
    replies.push({
      id: key,
      model: message.model,
      cost: costOf(message.model, message.usage),
      first,
    });
  }
  return { replies, writes };
}

/** Every transcript under a projects folder, with whether it is a subagent's. */
function* transcripts(root: string): Generator<[string, boolean]> {
  const walk = function* (dir: string): Generator<string> {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const path = join(dir, name);
      let info;
      try {
        info = statSync(path);
      } catch {
        continue;
      }
      if (info.isDirectory()) yield* walk(path);
      else if (name.endsWith(".jsonl")) yield path;
    }
  };
  // A subagent's transcript sits under a `subagents` folder, a workflow
  // agent's one level deeper, under `subagents/workflows/<run>/`.
  for (const path of walk(root))
    yield [path, relative(root, path).split(sep).includes("subagents")];
}

export interface Share {
  role: Role;
  family: string;
  cost: number;
  replies: number;
}

/** Read a file last written on or after a time, or null when it is older or gone. */
function readSince(path: string, since: number): null | string {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    if (fstatSync(fd).mtimeMs < since) return null;
    return readFileSync(fd, "utf8");
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

export interface Measured {
  shares: Share[];
  /** Transcripts that could not be read, so the shares leave them out. */
  skipped: number;
}

/**
 * Add up cost per role and model family. A reply is counted once across all
 * transcripts. A forked subagent's transcript starts with a copy of its
 * parent's last reply, so the copy, as a transcript's first reply, gives way
 * to any other transcript that holds the same message id.
 */
export function measure(roots: string[], from: string, to: string): Measured {
  const fromTime = Date.parse(from);
  const owners = new Map<string, { reply: Reply; role: Role; path: string }>();
  let skipped = 0;
  // Account folders often link to one shared projects folder; read it once.
  const real = new Set<string>();
  for (const root of roots)
    try {
      real.add(realpathSync(root));
    } catch {
      // A folder that does not exist holds no transcripts.
    }
  for (const root of real)
    for (const [path, subagent] of transcripts(root)) {
      const text = readSince(path, fromTime);
      if (text === null) {
        try {
          if (statSync(path).mtimeMs >= fromTime) skipped++;
        } catch {
          skipped++;
        }
        continue;
      }
      const { replies, writes } = readTranscript(text, from, to);
      const role: Role = !subagent
        ? "main"
        : writes
          ? "writing subagent"
          : "reading subagent";
      for (const reply of replies) {
        const held = owners.get(reply.id);
        // Prefer the reply that is not a fork's copy, then a main session,
        // then the path that sorts first, so the order of reading is no matter.
        const rank = (r: Reply, ro: Role, p: string) =>
          [r.first ? 1 : 0, ro === "main" ? 0 : 1, p] as const;
        const a = rank(reply, role, path);
        const b = held && rank(held.reply, held.role, held.path);
        if (
          !b ||
          a[0] < b[0] ||
          (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] < b[2])))
        )
          owners.set(reply.id, { reply, role, path });
      }
    }
  const totals = new Map<string, Share>();
  for (const { reply, role } of owners.values()) {
    const family = familyOf(reply.model);
    const key = `${role}|${family}`;
    const share = totals.get(key) ?? { role, family, cost: 0, replies: 0 };
    share.cost += reply.cost;
    share.replies++;
    totals.set(key, share);
  }
  return {
    shares: [...totals.values()].sort((a, b) => b.cost - a.cost),
    skipped,
  };
}

/** Each share as a percentage of the weighted total, with its reply count. */
export function percentages(shares: Share[]) {
  const total = shares.reduce((sum, s) => sum + s.cost, 0);
  return shares.map(({ role, family, cost, replies }) => ({
    role,
    family,
    percent: total ? Math.round((1000 * cost) / total) / 10 : 0,
    replies,
  }));
}

/** The report: each role and family as a percentage of the weighted total. */
export function report(shares: Share[], from: string, to: string): string {
  const total = shares.reduce((sum, s) => sum + s.cost, 0);
  const pct = (n: number) =>
    total ? `${((100 * n) / total).toFixed(1)}%` : "0.0%";
  const lines = [
    `Share of use by token cost, ${from} to ${to}, from local transcripts`,
    "",
  ];
  const roles: Role[] = ["main", "reading subagent", "writing subagent"];
  for (const role of roles) {
    const rows = shares.filter((s) => s.role === role);
    const sum = rows.reduce((n, s) => n + s.cost, 0);
    lines.push(`${role.padEnd(17)} ${pct(sum).padStart(6)}`);
    for (const s of rows)
      lines.push(
        `  ${s.family.padEnd(15)} ${pct(s.cost).padStart(6)}  ${String(s.replies).padStart(7)} replies`,
      );
  }
  const families = new Map<string, number>();
  for (const s of shares)
    families.set(s.family, (families.get(s.family) ?? 0) + s.cost);
  lines.push(
    "",
    "By model: " +
      [...families]
        .sort((a, b) => b[1] - a[1])
        .map(([family, cost]) => `${family} ${pct(cost)}`)
        .join(", "),
  );
  return lines.join("\n");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const value = (name: string) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const from = value("--from");
  const to = value("--to");
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!from || !to || !day.test(from) || !day.test(to)) {
    console.error(
      "usage: model-share.ts --from YYYY-MM-DD --to YYYY-MM-DD [--root <projects folder>]... [--json]",
    );
    process.exit(2);
  }
  const roots = args.flatMap((a, i) =>
    a === "--root" && args[i + 1] ? [args[i + 1]!] : [],
  );
  if (!roots.length)
    for (const name of readdirSync(homedir()))
      if (name.startsWith(".claude"))
        roots.push(join(homedir(), name, "projects"));
  const { shares, skipped } = measure(roots, from, to);
  console.log(
    args.includes("--json")
      ? JSON.stringify(
          { from, to, skipped, shares: percentages(shares) },
          null,
          2,
        )
      : report(shares, from, to) +
          (skipped
            ? `\n${skipped} transcript(s) could not be read and are left out.`
            : ""),
  );
}
