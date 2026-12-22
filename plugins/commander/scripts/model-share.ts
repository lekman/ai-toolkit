#!/usr/bin/env bun
// Share of use per model, for main sessions, subagents that only read and
// subagents that change files, over a period, weighted by token cost. It
// reads the local Claude Code transcripts and prints only counts and shares,
// never their content.
//
//   bun model-share.ts --from 2026-12-15 --to 2026-12-22 [--root <projects folder>]... [--json]
//
// With no --root it reads every ~/.claude*/projects folder.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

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
  [/opus/, price(5, 6.25, 10, 0.5, 25)],
  [/sonnet-5-[5-9]/, price(2, 2.5, 4, 0.1, 10)],
  [/sonnet-5/, price(2, 2.5, 4, 0.2, 10)],
  [/sonnet/, price(3, 3.75, 6, 0.3, 15)],
  [/haiku-5/, price(0.1, 0.125, 0.2, 0.01, 0.5)],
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
  /(^|[;&|(]\s*)(git\s+(-C\s+\S+\s+)?(am|apply|cherry-pick|commit|push|rebase|revert|worktree\s+add)(\s|$)|(sed|perl)\s+-i\b|gh\s+(pr\s+(create|merge)|issue\s+create)\b)/;

export interface Reply {
  model: string;
  cost: number;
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
      model: message.model,
      cost: costOf(message.model, message.usage),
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
  for (const path of walk(root))
    yield [path, basename(dirname(path)) === "subagents"];
}

export interface Share {
  role: Role;
  family: string;
  cost: number;
  replies: number;
}

/** Add up cost per role and model family. */
export function measure(roots: string[], from: string, to: string): Share[] {
  const totals = new Map<string, Share>();
  const fromTime = Date.parse(from);
  for (const root of roots)
    for (const [path, subagent] of transcripts(root)) {
      // A file last written before the period holds nothing in it.
      try {
        if (statSync(path).mtimeMs < fromTime) continue;
      } catch {
        continue;
      }
      const { replies, writes } = readTranscript(
        readFileSync(path, "utf8"),
        from,
        to,
      );
      const role: Role = !subagent
        ? "main"
        : writes
          ? "writing subagent"
          : "reading subagent";
      for (const reply of replies) {
        const family = familyOf(reply.model);
        const key = `${role}|${family}`;
        const share = totals.get(key) ?? { role, family, cost: 0, replies: 0 };
        share.cost += reply.cost;
        share.replies++;
        totals.set(key, share);
      }
    }
  return [...totals.values()].sort((a, b) => b.cost - a.cost);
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
  const shares = measure(roots, from, to);
  console.log(
    args.includes("--json")
      ? JSON.stringify({ from, to, shares }, null, 2)
      : report(shares, from, to),
  );
}
