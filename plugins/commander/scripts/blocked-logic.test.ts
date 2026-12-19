import { describe, expect, it } from "bun:test";

import {
  blockedAddresses,
  blockedRoster,
  claudeName,
  dialogQuestion,
  dialogTail,
} from "./blocked-logic.ts";

const names = ["Commander", "Halcyon", "Ops Portal"];

describe("blockedAddresses", () => {
  it("keeps Claude Code terminals that Herdr shows as blocked", () => {
    expect(
      blockedAddresses([
        { address: "t1", agent: "claude-code", status: "blocked" },
        { address: "t2", agent: "claude-code", status: "working" },
        { address: "t3", agent: "claude-code", status: "idle" },
        { address: "t4", agent: null, status: "blocked" },
        { agent: "claude-code", status: "blocked" },
      ]),
    ).toEqual(["t1"]);
  });
});

describe("claudeName", () => {
  it("reads --name from a plain command", () => {
    expect(
      claudeName({ foreground: { argv: ["claude", "--name", "Halcyon"] } }),
    ).toBe("Halcyon");
  });

  it("reads --name from the command a shell runs", () => {
    expect(
      claudeName({
        foreground: {
          argv: [
            "zsh",
            "-lc",
            'env X=1 claude --name "Ops Portal" --remote-control "Ops Portal"',
          ],
        },
      }),
    ).toBe("Ops Portal");
  });

  it("reads --name from a claude-<word> launcher", () => {
    expect(
      claudeName({
        foreground: { argv: ["zsh", "-lc", "claude-second --name 'Halcyon'"] },
      }),
    ).toBe("Halcyon");
  });

  it("falls back to the title", () => {
    expect(
      claudeName({ foreground: { argv: ["claude"] }, title: "Halcyon" }),
    ).toBe("Halcyon");
    expect(claudeName({})).toBeNull();
  });
});

describe("dialogTail", () => {
  it("keeps the last lines that hold text, without colour codes", () => {
    const screen = [
      "old output",
      "",
      "\u001B[1mDo you want to create notes.md?\u001B[0m   ",
      "❯ 1. Yes",
      "  2. No",
      "",
    ].join("\n");
    expect(dialogTail(screen, 3)).toEqual([
      "Do you want to create notes.md?",
      "❯ 1. Yes",
      "  2. No",
    ]);
  });

  it("cuts a long line", () => {
    expect(dialogTail("x".repeat(20), 12, 10)).toEqual([`${"x".repeat(10)}…`]);
  });
});

describe("dialogQuestion", () => {
  it("takes the last line that asks a question", () => {
    expect(
      dialogQuestion([
        "│ Do you want to create notes.md?",
        "❯ 1. Yes",
        "  2. No",
      ]),
    ).toBe("Do you want to create notes.md?");
  });

  it("takes the last line when none asks", () => {
    expect(dialogQuestion(["Waiting", "  Press enter"])).toBe("Press enter");
    expect(dialogQuestion([])).toBe("");
  });
});

describe("blockedRoster", () => {
  it("gives each blocked roster session with its dialog", () => {
    const found = blockedRoster(
      [
        {
          address: "t1",
          foreground: { argv: ["claude", "--name", "halcyon-2"] },
        },
        {
          address: "t2",
          foreground: { argv: ["claude", "--name", "Stranger"] },
        },
        { foreground: { argv: ["claude", "--name", "Halcyon"] } },
      ],
      { t1: "Do you want to proceed?\n❯ 1. Yes\n", t2: "Other?" },
      names,
    );
    expect(found).toEqual([
      {
        address: "t1",
        lines: ["Do you want to proceed?", "❯ 1. Yes"],
        name: "Halcyon",
      },
    ]);
  });
});
