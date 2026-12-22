import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  costOf,
  familyOf,
  measure,
  percentages,
  readTranscript,
  report,
} from "./model-share.ts";

const reply = (
  id: string,
  model: string,
  day: string,
  usage: object,
  tools: (string | { name: string; input: object })[] = [],
) =>
  JSON.stringify({
    type: "assistant",
    timestamp: `${day}T10:00:00Z`,
    message: {
      id,
      model,
      usage,
      content: [
        { type: "text", text: "never printed" },
        ...tools.map((tool) =>
          typeof tool === "string"
            ? { type: "tool_use", name: tool }
            : { type: "tool_use", ...tool },
        ),
      ],
    },
  });

describe("cost", () => {
  it("weights each kind of token by its price", () => {
    // 1M output tokens on Opus 5.6 cost $20; 1M cache reads cost $0.20.
    expect(costOf("claude-opus-5-6", { output_tokens: 1_000_000 })).toBeCloseTo(
      20,
    );
    expect(
      costOf("claude-opus-5-6", { cache_read_input_tokens: 1_000_000 }),
    ).toBeCloseTo(0.2);
    expect(
      costOf("claude-sonnet-5-6", {
        cache_creation_input_tokens: 1_000_000,
        cache_creation: { ephemeral_1h_input_tokens: 1_000_000 },
      }),
    ).toBeCloseTo(4);
  });

  it("prices a long Haiku 5.5 prompt at the higher rate", () => {
    expect(costOf("claude-haiku-5-5", { input_tokens: 50_000 })).toBeCloseTo(
      0.005,
    );
    expect(costOf("claude-haiku-5-5", { input_tokens: 200_000 })).toBeCloseTo(
      0.1,
    );
  });

  it("prices retired models at their own rates", () => {
    expect(
      costOf("claude-opus-4-1-20250805", { output_tokens: 1_000_000 }),
    ).toBeCloseTo(75);
    expect(costOf("claude-opus-4", { output_tokens: 1_000_000 })).toBeCloseTo(
      75,
    );
    expect(costOf("claude-opus-4-5", { output_tokens: 1_000_000 })).toBeCloseTo(
      25,
    );
    expect(
      costOf("claude-3-5-haiku-20241022", { output_tokens: 1_000_000 }),
    ).toBeCloseTo(4);
  });

  it("names the family", () => {
    expect(familyOf("claude-fable-5-2")).toBe("fable");
    expect(familyOf("us.anthropic.claude-sonnet-5-6-v1")).toBe("sonnet");
    expect(familyOf("gpt-x")).toBe("other");
  });
});

describe("reading a transcript", () => {
  it("counts each reply once, inside the period, and sees file changes", () => {
    const text = [
      reply("a", "claude-opus-5-6", "2026-12-16", { output_tokens: 10 }),
      reply("a", "claude-opus-5-6", "2026-12-16", { output_tokens: 10 }, [
        "Read",
      ]),
      reply("b", "claude-opus-5-6", "2026-12-10", { output_tokens: 10 }, [
        "Edit",
      ]),
      "not json",
    ].join("\n");
    const { replies, writes } = readTranscript(
      text,
      "2026-12-15",
      "2026-12-22",
    );
    expect(replies).toHaveLength(1);
    expect(writes).toBe(true);
  });

  it("counts a Bash command that changes files as writing, and a read as reading", () => {
    const run = (command: string) =>
      readTranscript(
        reply("c", "claude-opus-5-6", "2026-12-16", {}, [
          { name: "Bash", input: { command } },
        ]),
        "2026-12-15",
        "2026-12-22",
      ).writes;
    expect(run("git commit -qm x")).toBe(true);
    expect(run("cd x && git push -q")).toBe(true);
    expect(run("git -C ../wt commit -m x")).toBe(true);
    expect(run("gh pr create --fill")).toBe(true);
    expect(run("echo hi > /tmp/notes.md")).toBe(false);
    expect(run("git merge-base main HEAD")).toBe(false);
    expect(run("git merge topic")).toBe(true);
    expect(run("git -c user.name=A commit -m x")).toBe(true);
    expect(run("cd repo\ngit commit -m x")).toBe(true);
    expect(run("mkdir -p /tmp/x && git diff > /tmp/x/pr.diff")).toBe(false);
    expect(run("sed -i '' s/a/b/ f.ts")).toBe(true);
    expect(run("git log --oneline -3 2>&1 | head")).toBe(false);
    expect(run("grep -rn x . 2>/dev/null")).toBe(false);
    expect(run("cat a >&2")).toBe(false);
  });
});

describe("the report", () => {
  it("splits main sessions, reading and writing subagents, with no content", () => {
    const root = mkdtempSync(join(tmpdir(), "model-share-"));
    const session = join(root, "-repo", "s1");
    mkdirSync(join(session, "subagents"), { recursive: true });
    writeFileSync(
      join(root, "-repo", "s1.jsonl"),
      reply("m", "claude-opus-5-6", "2026-12-16", {
        output_tokens: 1_000_000,
      }),
    );
    writeFileSync(
      join(session, "subagents", "agent-r.jsonl"),
      reply(
        "r",
        "claude-haiku-5-5",
        "2026-12-16",
        { output_tokens: 1_000_000 },
        ["Grep"],
      ),
    );
    writeFileSync(
      join(session, "subagents", "agent-w.jsonl"),
      reply(
        "w",
        "claude-sonnet-5-6",
        "2026-12-16",
        {
          output_tokens: 1_000_000,
        },
        ["Write"],
      ),
    );
    // A fork copies its parent's last reply as its own first one.
    writeFileSync(
      join(session, "subagents", "agent-f.jsonl"),
      reply("m", "claude-opus-5-6", "2026-12-16", {
        output_tokens: 1_000_000,
      }),
    );
    // A workflow agent sits one level deeper.
    mkdirSync(join(session, "subagents", "workflows", "run1"), {
      recursive: true,
    });
    writeFileSync(
      join(session, "subagents", "workflows", "run1", "agent-x.jsonl"),
      reply("x", "claude-haiku-5-5", "2026-12-16", {
        output_tokens: 1_000_000,
      }),
    );
    const { shares, skipped } = measure([root], "2026-12-15", "2026-12-22");
    expect(skipped).toBe(0);
    const roles = Object.fromEntries(
      shares.map((s) => [`${s.role}/${s.family}`, s.cost]),
    );
    expect(roles["main/opus"]).toBeCloseTo(20);
    expect(roles["reading subagent/haiku"]).toBeCloseTo(1);
    expect(roles["reading subagent/opus"]).toBeUndefined();
    expect(roles["writing subagent/sonnet"]).toBeCloseTo(10);
    const text = report(shares, "2026-12-15", "2026-12-22");
    expect(text).toContain("writing subagent");
    expect(text).not.toContain("never printed");
    const percent = percentages(shares);
    expect(percent.reduce((n, s) => n + s.percent, 0)).toBeCloseTo(100, 0);
  });
});
