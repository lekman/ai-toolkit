import { afterAll, beforeEach, describe, expect, it } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { stopVerdict, toEvent } from "./events-logic.ts";

const received: { arguments: Record<string, unknown>; name: string }[] = [];
let failing = false;
const server = Bun.serve({
  async fetch(request) {
    if (failing) return new Response("down", { status: 503 });
    const body = (await request.json()) as {
      params: { arguments: Record<string, unknown>; name: string };
    };
    received.push(body.params);
    return Response.json({
      id: 1,
      jsonrpc: "2.0",
      result: { content: [{ text: '{"id":"m1"}', type: "text" }] },
    });
  },
  port: 0,
});

const config = mkdtempSync(join(tmpdir(), "events-"));
process.env.CLAUDE_CONFIG_DIR = config;
process.env.TASKS_MCP_URL = `http://127.0.0.1:${server.port}/tasks`;
process.env.TASKS_MCP_TOKEN = "test-token";
await Bun.write(
  join(config, "commander", "events.json"),
  JSON.stringify({ clientId: "home", machine: "hub" }),
);

const { alert, handOver, onSeen, readConfig, retryPending, snapshotLines } =
  await import("./events.ts");

afterAll(() => {
  server.stop(true);
  rmSync(config, { force: true, recursive: true });
});
beforeEach(() => {
  received.length = 0;
  failing = false;
});

const records = () =>
  readFileSync(join(config, "commander", "decisions", "events.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { outcome: string; rule: string });

function seen(kind: "idle" | "waiting", at: Date) {
  const reply = kind === "waiting" ? "Done.\n\nTo do\n1. Approve it." : "Done.";
  const event = toEvent(
    stopVerdict(reply, "\\bH-\\d{4}-\\d+\\b").draft,
    { machine: "laptop", session: "Portal", terminal: "t2" },
    { cardOnly: false, mode: "full", now: at },
  );
  return {
    ...event,
    address: "laptop/t2",
    space: "sp1",
    tab: "tb1",
    where: "Portal / 1",
  };
}

describe("onSeen", () => {
  it("sends a waiting event to Commander once", async () => {
    const event = seen("waiting", new Date());
    expect(await onSeen(event, readConfig())).toBe(true);
    expect(await onSeen(event, readConfig())).toBe(false);
    expect(received).toHaveLength(1);
    expect(received[0]?.name).toBe("message_send");
    expect(received[0]?.arguments.to).toBe("commander");
    expect(received[0]?.arguments.clientId).toBe("home");
    expect(String(received[0]?.arguments.text)).toContain(
      '"address":"laptop/t2"',
    );
    expect(records().at(-1)?.outcome).toBe("sent to Commander");
  });

  it("sends nothing for the commander's own turn, by its address or its roster name", async () => {
    const own = {
      ...seen("waiting", new Date()),
      id: "own-1",
      session: "Commander",
    };
    expect(await onSeen(own, readConfig())).toBe(true);
    expect(await onSeen(own, readConfig())).toBe(false);
    expect(records().at(-1)?.outcome).toBe("seen, from the commander itself");

    const roster = join(config, "roster.json");
    writeFileSync(
      roster,
      JSON.stringify({ agents: [{ name: "Chief-api" }], commander: "Chief" }),
    );
    process.env.COMMANDER_ROSTER = roster;
    try {
      const from = (id: string, session: string) => ({
        ...seen("waiting", new Date()),
        id,
        session,
      });
      for (const [id, session] of [
        ["chief-1", "Chief"],
        ["chief-2", "Chief-2"],
      ] as const) {
        expect(await onSeen(from(id, session), readConfig())).toBe(true);
        expect(records().at(-1)?.outcome).toBe(
          "seen, from the commander itself",
        );
      }
      expect(received).toHaveLength(0);
      // A worker is still sent on, also one whose name starts with the commander's.
      await onSeen(from("worker-1", "Portal"), readConfig());
      await onSeen(from("worker-2", "Chief-api"), readConfig());
      expect(received).toHaveLength(2);
    } finally {
      delete process.env.COMMANDER_ROSTER;
    }
  });

  it("records an idle event and sends nothing", async () => {
    await onSeen(seen("idle", new Date()), readConfig());
    expect(received).toHaveLength(0);
    expect(records().at(-1)?.outcome).toBe("seen, wakes nobody");
  });

  it("does not send an event from before the stream started", async () => {
    await onSeen(
      seen("waiting", new Date(Date.now() - 2 * 60 * 60 * 1000)),
      readConfig(),
    );
    expect(received).toHaveLength(0);
    expect(records().at(-1)?.outcome).toBe("seen, too old to send");
  });
});

describe("a failed send", () => {
  it("stays pending and goes out when the server is back", async () => {
    const event = seen("waiting", new Date());
    failing = true;
    await onSeen(event, readConfig());
    expect(records().at(-1)?.outcome).toStartWith("not sent");
    failing = false;
    await retryPending(readConfig(), new Date(Date.now() + 1000));
    expect(received).toHaveLength(0);
    await retryPending(readConfig(), new Date(Date.now() + 61_000));
    expect(received).toHaveLength(1);
    expect(await onSeen(event, readConfig())).toBe(false);
    await retryPending(readConfig(), new Date(Date.now() + 200_000));
    expect(received).toHaveLength(1);
  });
});

describe("handOver", () => {
  it("gives the child the whole input after the caller has gone on", async () => {
    // The child stands in for `events.ts run`: it copies its input to a file.
    const out = join(config, "handed-over.txt");
    const child = join(config, "child.ts");
    await Bun.write(
      child,
      `await Bun.write(${JSON.stringify(out)}, await Bun.stdin.text());`,
    );
    const input = JSON.stringify({ text: "x".repeat(200_000) });
    handOver(input, child);
    for (let tries = 0; tries < 100 && !existsSync(out); tries++)
      await Bun.sleep(50);
    expect(readFileSync(out, "utf8")).toBe(input);
  });
});

describe("the hook command", () => {
  it("returns at once, and its child records the stop it was given", async () => {
    // Outside a Herdr terminal the child sends a waiting event to the tasks
    // server itself, so the message shows that it read the hook's input.
    const folder = mkdtempSync(join(tmpdir(), "events-hook-"));
    await Bun.write(
      join(folder, "commander", "events.json"),
      JSON.stringify({ clientId: "home" }),
    );
    const run = Bun.spawn(
      [process.execPath, join(import.meta.dir, "events.ts"), "hook"],
      {
        env: {
          ...process.env,
          CLAUDE_CONFIG_DIR: folder,
          HC_TERMINAL_ID: "",
          HOME: folder,
        },
        stdin: new Blob([
          JSON.stringify({
            hook_event_name: "Stop",
            last_assistant_message: "Done.\n\nTo do\n1. Approve it. (identity)",
            session_id: "s1",
          }),
        ]),
      },
    );
    expect(await run.exited).toBe(0);
    const file = join(folder, "commander", "decisions", "events.jsonl");
    for (let tries = 0; tries < 100 && !existsSync(file); tries++)
      await Bun.sleep(50);
    for (let tries = 0; tries < 100 && received.length === 0; tries++)
      await Bun.sleep(50);
    const line = readFileSync(file, "utf8");
    rmSync(folder, { force: true, recursive: true });
    expect(line).not.toContain("JSON Parse error");
    expect(line).toContain('"event":"stop"');
    expect(JSON.stringify(received)).toContain("Approve it.");
  });
});

describe("snapshotLines", () => {
  it("turns Herdr's opening list into one labels line per terminal", () => {
    const lines = snapshotLines(
      JSON.stringify({
        terminals: [{ address: "t1", labels: { a: "1" } }, { address: "t2" }],
      }),
    );
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!).params.terminal).toBe("t1");
  });
});

describe("alert", () => {
  it("sends once, holds a small change, and sends a material one", async () => {
    const start = new Date("2026-12-12T10:00:00Z");
    expect(
      await alert("watchdog", "Disk", "fseventsd holds 10.5 GB", 10.5, start),
    ).toBe("sent to Commander");
    const later = new Date(start.getTime() + 60_000);
    expect(
      await alert("watchdog", "Disk", "fseventsd holds 10.3 GB", 10.3, later),
    ).toBe("skipped: repeat");
    expect(
      await alert("watchdog", "Disk", "fseventsd holds 14 GB", 14, later),
    ).toBe("sent to Commander");
    expect(received).toHaveLength(2);
    expect(records().at(-2)?.rule).toBe("alert-repeat");
  });

  it("sends no title or message in kind mode", async () => {
    const file = join(config, "commander", "events.json");
    await Bun.write(
      file,
      JSON.stringify({ clientId: "home", machine: "hub", payload: "kind" }),
    );
    await alert("backup", "Backup", "Customer folder copy failed", null);
    await Bun.write(file, JSON.stringify({ clientId: "home", machine: "hub" }));
    expect(received).toHaveLength(1);
    expect(String(received[0]?.arguments.text)).not.toContain("Customer");
  });
});
