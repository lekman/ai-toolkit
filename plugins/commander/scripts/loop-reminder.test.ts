import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loopReminder } from "./loop-reminder.ts";

describe("loopReminder", () => {
  it("speaks to the commander session only", () => {
    expect(loopReminder("Commander", "Commander")).toContain("CronList");
    expect(loopReminder("Commander", "commander")).toContain(
      "/commander:nudge",
    );
    expect(loopReminder("Commander", "Halcyon")).toBeNull();
    expect(loopReminder("Commander", "commander-2")).toBeNull();
    expect(loopReminder("Commander", null)).toBeNull();
    expect(loopReminder(null, "Commander")).toBeNull();
  });
});

describe("the hook", () => {
  const dir = mkdtempSync(join(tmpdir(), "loop-reminder-"));
  const roster = join(dir, "commander.json");
  writeFileSync(roster, JSON.stringify({ commander: "Commander", agents: [] }));
  const sessions = join(dir, "config", "sessions");
  mkdirSync(sessions, { recursive: true });
  writeFileSync(
    join(sessions, "1.json"),
    JSON.stringify({ sessionId: "s-commander", name: "Commander" }),
  );
  writeFileSync(
    join(sessions, "2.json"),
    JSON.stringify({ sessionId: "s-worker", name: "Halcyon" }),
  );

  const run = (input: object, env: Record<string, string> = {}) =>
    spawnSync("bun", [join(import.meta.dir, "loop-reminder.ts")], {
      encoding: "utf8",
      env: {
        ...process.env,
        CLAUDE_CONFIG_DIR: join(dir, "config"),
        COMMANDER_ROSTER: roster,
        HOME: dir,
        NO_ASK_SKIP_PROCESS: "1",
        ...env,
      },
      input: JSON.stringify(input),
    });

  it("adds context in the commander session", () => {
    const r = run({
      hook_event_name: "SessionStart",
      session_id: "s-commander",
    });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.hookSpecificOutput.hookEventName).toBe("SessionStart");
    expect(out.hookSpecificOutput.additionalContext).toContain("CronList");
  });

  it("adds context when only the start command names the commander", () => {
    const r = spawnSync(
      "bash",
      [
        "-c",
        // A stand-in "claude" process above the hook, started with --name.
        `exec -a claude bash -c 'bun "$0" <<<"$1"; exit 0' "$SCRIPT" "$INPUT" --name Commander`,
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          CLAUDE_CONFIG_DIR: join(dir, "config"),
          COMMANDER_ROSTER: roster,
          HOME: dir,
          INPUT: JSON.stringify({
            hook_event_name: "SessionStart",
            session_id: "s-untitled",
          }),
          SCRIPT: join(import.meta.dir, "loop-reminder.ts"),
        },
      },
    );
    expect(r.stdout).toContain("CronList");
  });

  it("prints nothing in a worker session", () => {
    const r = run({ hook_event_name: "SessionStart", session_id: "s-worker" });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
  });

  it("prints nothing with no roster, and on another event", () => {
    expect(
      run(
        { hook_event_name: "SessionStart", session_id: "s-commander" },
        { COMMANDER_ROSTER: join(dir, "none.json") },
      ).stdout,
    ).toBe("");
    expect(
      run({ hook_event_name: "Stop", session_id: "s-commander" }).stdout,
    ).toBe("");
  });
});
