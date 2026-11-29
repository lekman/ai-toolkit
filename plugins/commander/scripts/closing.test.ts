import { describe, expect, it } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { hasClosing, lastReply, REASON, verdict } from "./closing.ts";

const dir = mkdtempSync(join(tmpdir(), "closing-"));

const typed = (text: string) =>
  JSON.stringify({ type: "user", message: { content: text } });
const said = (text: string) =>
  JSON.stringify({
    type: "assistant",
    message: { content: [{ type: "text", text }] },
  });
const toolCall = JSON.stringify({
  type: "assistant",
  message: { content: [{ type: "tool_use", name: "Bash", input: {} }] },
});
const toolResult = JSON.stringify({
  type: "user",
  message: { content: [{ type: "tool_result", content: "ok" }] },
});

function transcript(...lines: string[]): string {
  const path = join(dir, `${Math.random()}.jsonl`);
  writeFileSync(path, lines.join("\n") + "\n");
  return path;
}

const herdr = { HC_TERMINAL_ID: "t3" };

describe("hasClosing", () => {
  it("accepts a To do heading in its usual forms", () => {
    expect(hasClosing("Merged.\n\n**To do**\n1. Approve #4.")).toBe(true);
    expect(hasClosing("## To do\n1. Restart the app.")).toBe(true);
    expect(hasClosing("To do: 1. merge it")).toBe(true);
  });

  it("accepts Nothing for you", () => {
    expect(hasClosing("Merged and deployed.\n\nNothing for you.")).toBe(true);
    expect(hasClosing("**Nothing for you.**")).toBe(true);
  });

  it("counts only a closing at the end", () => {
    expect(hasClosing("Nothing for you.\n\nPlease approve the release.")).toBe(
      false,
    );
    expect(hasClosing("**To do**\n1. Merge it.\n\nThen I deploy it.")).toBe(
      false,
    );
    expect(hasClosing("**To do**\n1. Merge it.\n   Then restart.\n")).toBe(
      true,
    );
  });

  it("refuses prose that hides the ask", () => {
    expect(
      hasClosing("If the console is open there, quit and reopen that one too."),
    ).toBe(false);
    expect(hasClosing("**Do**\n1. Approve #4.")).toBe(false);
    expect(hasClosing("There is nothing for you to worry about.")).toBe(false);
  });
});

describe("lastReply", () => {
  it("joins the reply's text after the last thing typed, across tool calls", () => {
    expect(
      lastReply([
        typed("go"),
        said("Old reply."),
        typed("again"),
        said("Checking."),
        toolCall,
        toolResult,
        said("Done.\n\nNothing for you."),
      ]),
    ).toBe("Checking.\n\nDone.\n\nNothing for you.");
  });
});

describe("verdict", () => {
  it("blocks a reply without a closing, once, in a Herdr terminal", () => {
    const path = transcript(typed("go"), said("I merged it."));
    expect(verdict({ transcript_path: path }, herdr)).toEqual({
      decision: "block",
      reason: REASON,
    });
    expect(
      verdict({ transcript_path: path, stop_hook_active: true }, herdr),
    ).toBeNull();
  });

  it("blocks when the closing came before a tool call and the end has none", () => {
    const path = transcript(
      typed("go"),
      said("Nothing for you."),
      toolCall,
      toolResult,
      said("Please approve the release."),
    );
    expect(verdict({ transcript_path: path }, herdr)?.decision).toBe("block");
  });

  it("lets a closed reply through", () => {
    const path = transcript(
      typed("go"),
      said("Merged.\n\n**To do**\n1. Approve #4."),
    );
    expect(verdict({ transcript_path: path }, herdr)).toBeNull();
  });

  it("does nothing outside Herdr, when turned off, or without a transcript", () => {
    const path = transcript(typed("go"), said("I merged it."));
    expect(verdict({ transcript_path: path }, {})).toBeNull();
    expect(
      verdict({ transcript_path: path }, { ...herdr, CLOSING_CHECK: "off" }),
    ).toBeNull();
    expect(
      verdict({ transcript_path: join(dir, "missing.jsonl") }, herdr),
    ).toBeNull();
  });
});
