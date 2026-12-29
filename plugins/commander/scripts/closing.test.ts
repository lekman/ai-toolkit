import { describe, expect, it } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ASK_REASON,
  askedSinceTyped,
  handsOver,
  hasToDo,
  isCommanderSession,
  itemsWithoutReason,
  lastReply,
  needsToDo,
  problem,
  REASON,
  toDoItems,
  verdict,
  whyReason,
} from "./closing.ts";

const quick = { times: 2, waitMs: 20 };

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

describe("hasToDo", () => {
  it("accepts a To do heading in its usual forms", async () => {
    expect(hasToDo("Merged.\n\n**To do**\n1. Approve #4.")).toBe(true);
    expect(hasToDo("## To do\n1. Restart the app.")).toBe(true);
    expect(hasToDo("To do: 1. merge it")).toBe(true);
  });

  it("counts only a list at the end", async () => {
    expect(hasToDo("**To do**\n1. Merge it.\n\nThen I deploy it.")).toBe(false);
    expect(hasToDo("**To do**\n1. Merge it.\n   Then restart.\n")).toBe(true);
    expect(hasToDo("**Do**\n1. Approve #4.")).toBe(false);
  });

  it("accepts a Decide table after the list", async () => {
    expect(
      hasToDo(
        "**To do**\n1. Merge it.\n\n**Decide**\n\n| Decide | Options |\n| --- | --- |\n| Ship now | Yes · No |",
      ),
    ).toBe(true);
  });
});

describe("handsOver", () => {
  it("is false for a plain report, which stops with no closing line", async () => {
    expect(handsOver("Merged and deployed.")).toBe(false);
    expect(handsOver("Why did it fail? The token had expired.\n\nFixed.")).toBe(
      false,
    );
    expect(handsOver("There is nothing for you to worry about.")).toBe(false);
  });

  it("finds a closing question", async () => {
    expect(handsOver("All green.\n\nShall I merge it?")).toBe(true);
    expect(handsOver("All green.\n\n**Shall I merge it?**")).toBe(true);
  });

  it("finds a sentence that names the user's part, unless it denies it", async () => {
    expect(
      handsOver("Built it.\n\nThe deploy needs your approval before it runs."),
    ).toBe(true);
    expect(
      handsOver("Done.\n\nThe deployment no longer needs your approval."),
    ).toBe(false);
    expect(
      handsOver("No issues remain, and the release needs your approval."),
    ).toBe(true);
  });

  it("finds a To do list that is not the ending", async () => {
    expect(needsToDo("**To do**\n1. Merge it.\n\nThen I deploy it.")).toBe(
      true,
    );
    expect(
      needsToDo(
        "Shall I merge it?\n\n**To do**\n1. Say yes or no. (judgement)",
      ),
    ).toBe(false);
  });
});

describe("lastReply", () => {
  it("joins the reply's text after the last thing typed, across tool calls", async () => {
    expect(
      lastReply([
        typed("go"),
        said("Old reply."),
        typed("again"),
        said("Checking."),
        toolCall,
        toolResult,
        said("Done."),
      ]),
    ).toBe("Checking.\n\nDone.");
  });
});

describe("verdict", () => {
  it("lets a reply that asks nothing through, with no closing line", async () => {
    const path = transcript(typed("go"), said("I merged it."));
    expect(await verdict({ transcript_path: path }, herdr, quick)).toBeNull();
  });

  it("blocks a reply that asks without a To do list, once, in a Herdr terminal", async () => {
    const path = transcript(typed("go"), said("Shall I merge it?"));
    expect(await verdict({ transcript_path: path }, herdr, quick)).toEqual({
      decision: "block",
      reason: REASON,
    });
    expect(
      await verdict(
        { transcript_path: path, stop_hook_active: true },
        herdr,
        quick,
      ),
    ).toBeNull();
  });

  it("blocks when the list came before a tool call and the end asks again", async () => {
    const path = transcript(
      typed("go"),
      said("**To do**\n1. Approve #4."),
      toolCall,
      toolResult,
      said("The release needs your approval too."),
    );
    expect(
      (await verdict({ transcript_path: path }, herdr, quick))?.decision,
    ).toBe("block");
  });

  it("lets a reply that ends with a To do list through", async () => {
    const path = transcript(
      typed("go"),
      said("Shall I merge it?\n\n**To do**\n1. Approve #4. (identity)"),
    );
    expect(await verdict({ transcript_path: path }, herdr, quick)).toBeNull();
  });

  it("does nothing outside Herdr, when turned off, or without a transcript", async () => {
    const path = transcript(typed("go"), said("Shall I merge it?"));
    expect(await verdict({ transcript_path: path }, {}, quick)).toBeNull();
    expect(
      await verdict(
        { transcript_path: path },
        { ...herdr, CLOSING_CHECK: "off" },
        quick,
      ),
    ).toBeNull();
    expect(
      await verdict(
        { transcript_path: join(dir, "missing.jsonl") },
        herdr,
        quick,
      ),
    ).toBeNull();
  });
});

describe("a reply still being written", () => {
  it("reads the transcript again and blocks when an ask lands after a plain line", async () => {
    const path = transcript(typed("go"), said("Working on it."));
    setTimeout(() => {
      appendFileSync(path, said("Shall I merge it?") + "\n");
    }, 10);
    expect(
      (
        await verdict({ transcript_path: path }, herdr, {
          times: 4,
          waitMs: 40,
        })
      )?.decision,
    ).toBe("block");
  });

  it("reads the transcript again and passes once the To do list lands", async () => {
    const path = transcript(typed("go"), said("Shall I merge it?"));
    setTimeout(() => {
      appendFileSync(
        path,
        said("**To do**\n1. Say yes or no. (judgement)") + "\n",
      );
    }, 60);
    expect(
      await verdict({ transcript_path: path }, herdr, {
        times: 10,
        waitMs: 25,
      }),
    ).toBeNull();
  });

  it("reads the reply from the input when Claude Code gives it", async () => {
    expect(
      await verdict({ last_assistant_message: "Done." }, herdr, quick),
    ).toBeNull();
    expect(
      (
        await verdict(
          { last_assistant_message: "Done.\n\nShall I deploy it?" },
          herdr,
          quick,
        )
      )?.decision,
    ).toBe("block");
  });
});

describe("a To do item says what stopped the agent", () => {
  const list = [
    "Merged.",
    "",
    "**To do**",
    "1. Approve the pull request. (identity: only a code owner can approve)",
    "2. Renew the licence, 40 a month (money)",
    "3. Choose the supplier.",
    "   The two quotes are in the note. (Judgment)",
    "- Check whether the job ran.",
    "",
    "**Decide**",
    "",
    "| Decide | Options |",
    "| --- | --- |",
    "| Supplier | A · B |",
  ].join("\n");

  it("reads each item with the lines under it, and not the Decide table", async () => {
    expect(toDoItems(list)).toHaveLength(4);
    expect(toDoItems(list)[2]).toContain("The two quotes");
    expect(toDoItems("To do: 1. merge it")).toEqual(["1. merge it"]);
    expect(toDoItems("Done, nothing waits.")).toEqual([]);
  });

  it("reads an indented list as items, and a bullet under an item as part of it", async () => {
    const indented =
      "**To do**\n  1. Approve the release. (identity)\n  2. Check whether the job ran.";
    expect(itemsWithoutReason(indented)).toEqual([
      "2. Check whether the job ran.",
    ]);
    const nested =
      "**To do**\n1. Choose the plan.\n   - It costs 40 a month. (money)\n2. Sign in. (identity)";
    expect(toDoItems(nested)).toHaveLength(2);
    expect(itemsWithoutReason(nested)).toEqual([]);
  });

  it("finds the items with none of the three reasons", async () => {
    expect(itemsWithoutReason(list)).toEqual(["- Check whether the job ran."]);
    expect(itemsWithoutReason("**To do**\n1. Sign in. (identity)")).toEqual([]);
    expect(
      itemsWithoutReason("**To do**\n1. Look at it (not checked)"),
    ).toHaveLength(1);
    expect(
      itemsWithoutReason("**To do**\n1. Fix my identity provider."),
    ).toHaveLength(1);
  });

  it("sends the turn back once, and names the item", async () => {
    const out = await verdict({ last_assistant_message: list }, herdr, quick);
    expect(out).toEqual({
      decision: "block",
      reason: whyReason(["- Check whether the job ran."]),
    });
    expect(out?.reason).toContain("Check whether the job ran");
    expect(
      await verdict(
        { last_assistant_message: list, stop_hook_active: true },
        herdr,
        quick,
      ),
    ).toBeNull();
  });

  it("lets a list through when every item names a reason", async () => {
    const good = list.replace("- Check whether the job ran.\n", "");
    expect(
      await verdict({ last_assistant_message: good }, herdr, quick),
    ).toBeNull();
    const path = transcript(typed("go"), said(good));
    expect(await verdict({ transcript_path: path }, herdr, quick)).toBeNull();
  });

  it("blocks a list from the transcript, and does nothing outside Herdr", async () => {
    const path = transcript(typed("go"), said(list));
    expect(
      (await verdict({ transcript_path: path }, herdr, quick))?.decision,
    ).toBe("block");
    expect(
      await verdict({ last_assistant_message: list }, {}, quick),
    ).toBeNull();
  });
});

const asking = JSON.stringify({
  type: "assistant",
  message: {
    content: [{ type: "tool_use", name: "AskUserQuestion", input: {} }],
  },
});
const answered = JSON.stringify({
  type: "user",
  message: { content: [{ type: "tool_result", content: "Merge it" }] },
});
const list = "Merged.\n\n**To do**\n1. Approve #4. (identity)";

describe("the commander asks its To do list", () => {
  it("sends a commander's list back once when nothing was asked since the user's message", async () => {
    const path = transcript(typed("go"), said(list));
    expect(
      await verdict({ transcript_path: path }, herdr, quick, true),
    ).toEqual({ decision: "block", reason: ASK_REASON });
    expect(
      await verdict(
        { transcript_path: path, stop_hook_active: true },
        herdr,
        quick,
        true,
      ),
    ).toBeNull();
  });

  it("lets the list through when an AskUserQuestion was shown or answered in the turn", async () => {
    const shown = transcript(typed("go"), asking, said(list));
    expect(
      await verdict({ transcript_path: shown }, herdr, quick, true),
    ).toBeNull();
    const done = transcript(typed("go"), asking, answered, said(list));
    expect(
      await verdict(
        { transcript_path: done, last_assistant_message: list },
        herdr,
        quick,
        true,
      ),
    ).toBeNull();
  });

  it("counts only questions since the user's last message", () => {
    expect(askedSinceTyped([typed("a"), asking, typed("b")])).toBe(0);
    expect(askedSinceTyped([typed("a"), asking, answered])).toBe(1);
  });

  it("does not check other sessions, or a commander reply with no list", async () => {
    const path = transcript(typed("go"), said(list));
    expect(await verdict({ transcript_path: path }, herdr, quick)).toBeNull();
    const plain = transcript(typed("go"), said("I merged it."));
    expect(
      await verdict({ transcript_path: plain }, herdr, quick, true),
    ).toBeNull();
    expect(
      await verdict(
        { transcript_path: path },
        { ...herdr, CLOSING_CHECK: "off" },
        quick,
        true,
      ),
    ).toBeNull();
  });

  it("sends the list back when fewer questions were asked than it has items", async () => {
    const two =
      "Merged.\n\n**To do**\n1. Approve #4. (identity)\n2. Pay the bill. (money)";
    const one = transcript(typed("go"), asking, answered, said(two));
    expect(
      (await verdict({ transcript_path: one }, herdr, quick, true))?.reason,
    ).toBe(ASK_REASON);
    const both = JSON.stringify({
      type: "assistant",
      message: {
        content: [
          {
            type: "tool_use",
            name: "AskUserQuestion",
            input: { questions: [{}, {}] },
          },
        ],
      },
    });
    const asked = transcript(typed("go"), both, answered, said(two));
    expect(
      await verdict({ transcript_path: asked }, herdr, quick, true),
    ).toBeNull();
  });

  it("counts a question asked through the ask script, for a card-only client", () => {
    const viaScript = JSON.stringify({
      type: "assistant",
      message: {
        content: [
          {
            type: "tool_use",
            name: "Bash",
            input: {
              command:
                'bun "$DIR/scripts/ask.ts" ask --question "A?" --question "B?" --client x',
            },
          },
        ],
      },
    });
    expect(askedSinceTyped([typed("go"), viaScript, toolResult])).toBe(2);
    expect(askedSinceTyped([typed("go"), toolCall, toolResult])).toBe(0);
  });

  it("lets the list through when the turn began before the lines it read", () => {
    expect(askedSinceTyped([toolCall, toolResult, said(list)])).toBe(Infinity);
  });

  it("names every problem in the one send-back", () => {
    const reason = problem("Done.\n\n**To do**\n1. Approve #4.", {
      commander: true,
    });
    expect(reason).toContain("does not say what stopped you");
    expect(reason).toContain(ASK_REASON);
  });

  it("knows the commander by its session name", () => {
    const home = mkdtempSync(join(tmpdir(), "closing-roster-"));
    const roster = join(home, "commander.json");
    writeFileSync(
      roster,
      JSON.stringify({
        commander: "Chief",
        agents: [{ name: "Chief-api" }],
      }),
    );
    const sessions = join(home, "sessions");
    mkdirSync(sessions);
    const name = (id: string, n: string) =>
      writeFileSync(
        join(sessions, `${id}.json`),
        JSON.stringify({ sessionId: id, name: n }),
      );
    name("a", "Chief");
    name("b", "Chief-2");
    name("c", "Chief-api");
    name("d", "Chief-review");
    const env = { COMMANDER_ROSTER: roster, CLAUDE_SESSIONS_DIR: sessions };
    expect(isCommanderSession("a", env)).toBe(true);
    expect(isCommanderSession("b", env)).toBe(true);
    expect(isCommanderSession("c", env)).toBe(false);
    expect(isCommanderSession("d", env)).toBe(false);
    expect(isCommanderSession("x", env)).toBe(false);
  });
});

it("does not stop a session waiting for your nightly build", async () => {
  const check = (text: string) =>
    verdict({ last_assistant_message: text }, herdr, quick);
  expect(
    await check(
      "CI is waiting for your nightly build to finish automatically.",
    ),
  ).toBeNull();
  expect((await check("Waiting for you to approve."))?.decision).toBe("block");
  expect(
    (await check("I'm waiting for your sign-off to deploy."))?.decision,
  ).toBe("block");
});
