import { describe, expect, it } from "bun:test";

import {
  inputBoxText,
  typedText,
  unsentRoster,
  waitingAddresses,
} from "./unsent-logic.ts";

const RULE = "─".repeat(60);
const screen = (...box: string[]) =>
  ["⏺ The check passed.", "", RULE, ...box, RULE, "  ⏵⏵ auto mode on"].join(
    "\n",
  );

describe("waitingAddresses", () => {
  it("keeps the Claude Code terminals that wait for a prompt", () => {
    expect(
      waitingAddresses([
        { address: "t1", agent: "claude-code", status: "done" },
        { address: "t2", agent: "claude-code", status: "working" },
        { address: "t3", agent: "claude-code", status: "blocked" },
        { address: "t4", agent: "zsh", status: "" },
        { address: "box/t5", agent: "claude-code", status: "idle" },
      ]),
    ).toEqual(["t1", "box/t5"]);
  });
});

describe("inputBoxText", () => {
  it("gives the text that sits in the box", () => {
    expect(inputBoxText(screen("❯\u00A0merge it when green"))).toBe(
      "merge it when green",
    );
  });

  it("gives an empty string for an empty box", () => {
    expect(inputBoxText(screen("❯"))).toBe("");
    expect(inputBoxText(screen("❯\u00A0"))).toBe("");
  });

  it("joins the lines of a long text", () => {
    expect(inputBoxText(screen("❯ yes, option two", "  and tell me"))).toBe(
      "yes, option two and tell me",
    );
  });

  it("takes the last box on the screen, not an older one in the history", () => {
    const older = screen("❯ an older prompt");
    expect(inputBoxText(`${older}\n${screen("❯ the new one")}`)).toBe(
      "the new one",
    );
  });

  it("gives an empty string when the lines between the rules are no box", () => {
    expect(inputBoxText(screen("  Do you want to proceed?", "  1. Yes"))).toBe(
      "",
    );
    expect(inputBoxText("no box here")).toBe("");
    expect(inputBoxText(RULE)).toBe("");
  });

  it("drops colour sequences and cuts a long text", () => {
    expect(inputBoxText(screen("❯ \u001B[2mgo\u001B[0m"))).toBe("go");
    expect(inputBoxText(screen(`❯ ${"a".repeat(50)}`), 10)).toBe(
      `${"a".repeat(10)}…`,
    );
  });
});

describe("unsentRoster", () => {
  const names = ["Portal", "Billing"];
  const detail = (address: string, name: string) => ({
    address,
    foreground: { argv: ["claude", "--name", name] },
  });

  it("lists a roster session that holds text, with its name", () => {
    expect(
      unsentRoster(
        [detail("t1", "Portal"), detail("t2", "Billing")],
        { t1: screen("❯ go ahead"), t2: screen("❯") },
        names,
      ),
    ).toEqual([{ address: "t1", name: "Portal", text: "go ahead" }]);
  });

  it("leaves out a session that is not in the roster", () => {
    expect(
      unsentRoster([detail("t9", "Scratch")], { t9: screen("❯ hi") }, names),
    ).toEqual([]);
  });
});

describe("typedText", () => {
  const GREY = "\u001B[38;2;136;136;136m";
  const styled = (box: string) =>
    `${GREY}${RULE}\u001B[0m\r\n${box}\r\n\u001B[0m${GREY}${RULE}\r\n  auto mode on`;

  it("gives the text a person typed", () => {
    expect(typedText(styled("❯\u00A0yes now"))).toBe("yes now");
  });

  it("leaves out the dim suggestion that Claude Code shows", () => {
    expect(
      typedText(styled('❯\u00A0\u001B[0m\u001B[2mTry "fix the test"\u001B[0m')),
    ).toBe("");
  });

  it("gives an empty string for an empty box, and for no box", () => {
    expect(typedText(styled("❯\u00A0"))).toBe("");
    expect(typedText("no box here")).toBe("");
    expect(typedText(styled("  Do you want to proceed? ❯ Yes"))).toBe("");
  });

  it("keeps a prompt mark that is part of the typed text", () => {
    expect(typedText(styled("❯\u00A0explain ❯"))).toBe("explain ❯");
  });

  it("reads the lines after the first one", () => {
    expect(typedText(styled("❯\u00A0\r\n  explain this"))).toBe("explain this");
    expect(typedText(styled("❯ yes, option two\r\n  and tell me"))).toBe(
      "yes, option two and tell me",
    );
  });

  it("leaves out the cursor, drawn in reverse", () => {
    expect(typedText(styled("❯ ok\u001B[7m \u001B[27m"))).toBe("ok");
    expect(
      typedText(styled("❯ \u001B[7mT\u001B[27m\u001B[2mry this\u001B[22m")),
    ).toBe("");
  });

  it("reads a colour's numbers as a colour, not as dim", () => {
    expect(typedText(styled("❯ \u001B[38;5;2mgo\u001B[0m"))).toBe("go");
    expect(typedText(styled("❯ \u001B[38;2;2;2;2mgo\u001B[0m"))).toBe("go");
  });

  it("keeps typed text that stands before a dim hint", () => {
    expect(typedText(styled("❯ /he\u001B[2mlp\u001B[0m"))).toBe("/he");
  });
});
