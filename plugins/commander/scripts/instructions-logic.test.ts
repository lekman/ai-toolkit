import { describe, expect, it } from "bun:test";

import {
  blocksStop,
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

  it("skips a setting with the wrong shape and reads the next", () => {
    const wrong = [null, "x", { session: "Builder" }, config.instructions[0]];
    const instructions = wrong as typeof config.instructions;
    expect(folderFor({ instructions }, ["builder"])).toBe("/notes/builder");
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
    const blocked = told(null, 2, 0, "block");
    expect(blocksStop(now, blocked)).toBe(false);
    const more = standing(entries(1, 2, 3), readTo(1));
    expect(blocksStop(more, blocked)).toBe(true);
  });

  it("still blocks once for an entry that was only shown as context, or in a wake", () => {
    const now = standing(entries(1, 2), readTo(1));
    expect(blocksStop(now, told(null, 2, 0, "context"))).toBe(true);
    expect(blocksStop(now, told(null, 2, 0, "wake"))).toBe(true);
    const blocked = told(null, 2, 0, "block");
    expect(blocksStop(now, told(blocked, 2, 1, "wake"))).toBe(false);
  });

  it("never blocks when everything is read", () => {
    expect(blocksStop(standing(entries(1, 2), readTo(2)), null)).toBe(false);
  });
});

describe("wakeDue", () => {
  const now = standing(entries(1, 2), readTo(1));

  it("wakes at once for a new top entry", () => {
    expect(wakeDue(now, null, 0)).toBe(true);
    const spent = { ...told(null, 1, 0, "wake"), wakes: MOST_WAKES };
    expect(wakeDue(now, spent, 0)).toBe(true);
  });

  /** The minutes between wakes while the entry stays unread. */
  const gaps = (how: "block" | "wake") => {
    const out: number[] = [];
    let notice = told(null, 2, 0, how);
    for (let minute = 0; minute < 24 * 60; minute++) {
      const time = minute * 60_000;
      if (!wakeDue(now, notice, time)) continue;
      out.push((time - notice.at) / 60_000);
      notice = told(notice, 2, time, "wake");
    }
    return out;
  };

  it("wakes again after 5, 10, 20 and 40 minutes, then every hour, 8 times in all", () => {
    expect(gaps("block")).toEqual([5, 10, 20, 40, 60, 60, 60, 60]);
    // The first wake of these 8 came when the entry arrived.
    expect(gaps("wake")).toEqual([5, 10, 20, 40, 60, 60, 60]);
  });

  it("stops after the most wakes, and when the entry is read", () => {
    const spent = { ...told(null, 2, 0, "wake"), wakes: MOST_WAKES };
    expect(wakeDue(now, spent, LONGEST_GAP_MS * 10)).toBe(false);
    expect(wakeDue(standing(entries(1, 2), readTo(2)), null, 0)).toBe(false);
  });
});

describe("told", () => {
  it("counts wakes for one top entry and starts again for the next", () => {
    const first = told(null, 2, 100, "block");
    expect(first).toMatchObject({ at: 100, blocked: 2, top: 2, wakes: 0 });
    const second = told(first, 2, 200, "wake");
    expect(second).toMatchObject({ at: 200, blocked: 2, top: 2, wakes: 1 });
    const third = told(second, 3, 300, "context");
    expect(third).toMatchObject({ at: 300, blocked: 2, top: 3, wakes: 0 });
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
