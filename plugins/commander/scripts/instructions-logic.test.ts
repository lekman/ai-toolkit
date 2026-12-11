import { describe, expect, it } from "bun:test";

import {
  blocksStop,
  FIRST_GAP_MS,
  folderFor,
  instructionsText,
  LONGEST_GAP_MS,
  MOST_WAKES,
  standing,
  told,
  wakeDue,
} from "./instructions-logic.ts";

const entries = (...ns: number[]) =>
  ns.map((n) => JSON.stringify({ body: `Secret plan ${n}`, n })).join("\n");
const readTo = (n: number) => JSON.stringify({ read_to: n });

describe("folderFor", () => {
  const config = {
    instructions: [
      { folder: "/notes/builder", session: "Builder" },
      { folder: "/notes/ops", session: "Ops Portal" },
    ],
  };

  it("finds the folder by the session's name, in the tasks server's form", () => {
    expect(folderFor(config, ["ops-portal", "session-ab12"])).toBe(
      "/notes/ops",
    );
  });

  it("finds none for a session that is not named, or with no setting", () => {
    expect(folderFor(config, ["website"])).toBeNull();
    expect(folderFor({}, ["builder"])).toBeNull();
  });

  it("skips a setting with the wrong shape", () => {
    const wrong = [{ session: "Builder" }] as unknown as {
      folder: string;
      session: string;
    }[];
    expect(folderFor({ instructions: wrong }, ["builder"])).toBeNull();
  });
});

describe("standing", () => {
  it("counts entries above the read-to number as unread, in order", () => {
    expect(standing(entries(3, 1, 2, 3), readTo(1))).toEqual({
      error: null,
      readTo: 1,
      top: 3,
      unread: [2, 3],
    });
  });

  it("counts everything as unread when the agent has no file yet", () => {
    expect(standing(entries(1, 2), null).unread).toEqual([1, 2]);
  });

  it("reads the good lines of a half-synced file and says what is wrong", () => {
    const now = standing(`${entries(1, 2)}\n{"n": 3, "bo`, readTo(0));
    expect(now.unread).toEqual([1, 2]);
    expect(now.error).toBe("instructions.jsonl line 3 has no number");
  });

  it("says when a file is missing or the read-to number is", () => {
    expect(standing(null, null)).toEqual({
      error: "instructions.jsonl is missing",
      readTo: 0,
      top: 0,
      unread: [],
    });
    expect(standing(entries(1), "{}").error).toBe(
      "agent.json has no read_to number",
    );
  });
});

describe("blocksStop", () => {
  it("blocks once for each new top entry", () => {
    const now = standing(entries(1, 2), readTo(1));
    expect(blocksStop(now, null)).toBe(true);
    expect(blocksStop(now, { at: 0, top: 2, wakes: 0 })).toBe(false);
    const more = standing(entries(1, 2, 3), readTo(1));
    expect(blocksStop(more, { at: 0, top: 2, wakes: 0 })).toBe(true);
  });

  it("never blocks when everything is read", () => {
    expect(blocksStop(standing(entries(1, 2), readTo(2)), null)).toBe(false);
  });
});

describe("wakeDue", () => {
  const now = standing(entries(1, 2), readTo(1));

  it("wakes at once for a new top entry", () => {
    expect(wakeDue(now, null, 0)).toBe(true);
    expect(wakeDue(now, { at: 0, top: 1, wakes: MOST_WAKES }, 0)).toBe(true);
  });

  it("wakes again while the entry stays unread, with growing gaps", () => {
    const first = { at: 0, top: 2, wakes: 0 };
    expect(wakeDue(now, first, FIRST_GAP_MS - 1)).toBe(false);
    expect(wakeDue(now, first, FIRST_GAP_MS)).toBe(true);
    const second = { at: 0, top: 2, wakes: 1 };
    expect(wakeDue(now, second, FIRST_GAP_MS)).toBe(false);
    expect(wakeDue(now, second, FIRST_GAP_MS * 2)).toBe(true);
    const sixth = { at: 0, top: 2, wakes: 6 };
    expect(wakeDue(now, sixth, LONGEST_GAP_MS)).toBe(true);
  });

  it("stops after the most wakes, and when the entry is read", () => {
    const spent = { at: 0, top: 2, wakes: MOST_WAKES };
    expect(wakeDue(now, spent, LONGEST_GAP_MS * 10)).toBe(false);
    expect(wakeDue(standing(entries(1, 2), readTo(2)), null, 0)).toBe(false);
  });
});

describe("told", () => {
  it("counts wakes for one top entry and starts again for the next", () => {
    const first = told(null, 2, 100, false);
    expect(first).toEqual({ at: 100, top: 2, wakes: 0 });
    const second = told(first, 2, 200, true);
    expect(second).toEqual({ at: 200, top: 2, wakes: 1 });
    expect(told(second, 3, 300, false)).toEqual({ at: 300, top: 3, wakes: 0 });
  });
});

describe("instructionsText", () => {
  it("names the entries and the files, and never an entry's text", () => {
    const now = standing(entries(1, 2, 3), readTo(1));
    const text = instructionsText(now, "/notes/builder");
    expect(text).toContain("Entries 2, 3 are unread");
    expect(text).toContain("/notes/builder/instructions.jsonl");
    expect(text).toContain('Set "read_to" to 3');
    expect(text).not.toContain("Secret");
  });

  it("gives a range when there are many", () => {
    const many = standing(
      entries(...Array.from({ length: 19 }, (_, i) => i + 1)),
      null,
    );
    expect(instructionsText(many, "/n")).toContain("19 entries, 1 to 19, are");
  });
});
