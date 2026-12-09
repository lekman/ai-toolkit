import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { nameFromArgs } from "./ask.system.ts";
import { rosterMatch, rosterNames, sessionName } from "./roster.ts";

const dir = mkdtempSync(join(tmpdir(), "roster-"));
const roster = join(dir, "commander.json");
writeFileSync(
  roster,
  JSON.stringify({
    commander: "Commander",
    agents: [{ name: "Halcyon" }, { name: "Ops Portal" }],
  }),
);
const sessions = join(dir, "sessions");
mkdirSync(sessions);
writeFileSync(
  join(sessions, "1.json"),
  JSON.stringify({ sessionId: "s-1", name: "halcyon-69" }),
);
writeFileSync(
  join(sessions, "2.json"),
  JSON.stringify({ sessionId: "s-2", name: "Atlas" }),
);

describe("the roster", () => {
  it("reads the commander and agents from the roster", () => {
    expect(rosterNames(roster)).toEqual({
      commander: "Commander",
      names: ["Commander", "Halcyon", "Ops Portal"],
    });
    expect(rosterNames(join(dir, "missing.json"))).toEqual({
      commander: null,
      names: [],
    });
  });
  it("matches roster names as a prefix, without case, spaces as hyphens", () => {
    const { names } = rosterNames(roster);
    expect(rosterMatch("halcyon-69", names)).toBe("Halcyon");
    expect(rosterMatch("Ops Portal", names)).toBe("Ops Portal");
    expect(rosterMatch("ops-portal", names)).toBe("Ops Portal");
    expect(rosterMatch("Commander", names)).toBe("Commander");
    expect(rosterMatch("Atlas", names)).toBeNull();
    expect(rosterMatch("halcyonx", names)).toBeNull();
  });
  it("finds a session's name by its id", () => {
    expect(sessionName(sessions, "s-1")).toBe("halcyon-69");
    expect(sessionName(sessions, "nope")).toBeNull();
  });
  it("reads the name from a claude command line", () => {
    expect(
      nameFromArgs("claude --resume abc --remote-control Ops Portal"),
    ).toBe("Ops Portal");
    expect(
      nameFromArgs(
        "claude --agent commander:commander --remote-control Commander",
      ),
    ).toBe("Commander");
    expect(nameFromArgs("claude --remote-control 'Gaps'")).toBe("Gaps");
    expect(nameFromArgs("claude --name Atlas --model x")).toBe("Atlas");
    expect(nameFromArgs("claude --resume abc")).toBeNull();
  });
});
