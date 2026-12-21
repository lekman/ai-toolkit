import { afterAll, beforeAll, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// `tasks unblock` against a local stand-in for the tasks MCP server.

const calls: { arguments: Record<string, unknown>; name: string }[] = [];
let home: string;
let server: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "tasks-unblock-"));
  server = Bun.serve({
    async fetch(req) {
      const { params } = (await req.json()) as {
        params: (typeof calls)[number];
      };
      calls.push(params);
      const text = JSON.stringify({ id: "t1", revision: 4 });
      return Response.json({
        id: 1,
        jsonrpc: "2.0",
        result: { content: [{ text, type: "text" }] },
      });
    },
    port: 0,
  });
});
afterAll(() => {
  server.stop(true);
  rmSync(home, { recursive: true, force: true });
});

it("takes the block off at the revision it read, and logs the note", async () => {
  const proc = Bun.spawn(
    [
      "python3",
      join(import.meta.dir, "tasks"),
      "--by",
      "builder",
      "unblock",
      "--note",
      "Decision: go on",
      "t1",
    ],
    {
      env: {
        HOME: home,
        PATH: process.env.PATH ?? "",
        TASKS_MCP_TOKEN: "test-token",
        TASKS_MCP_URL: `http://127.0.0.1:${server.port}/mcp`,
      },
      stderr: "pipe",
      stdout: "pipe",
    },
  );
  expect(await proc.exited).toBe(0);
  expect(calls.map((c) => c.name)).toEqual(["task_get", "task_update"]);
  expect(calls[1]!.arguments).toEqual({
    blocked: false,
    by: "builder",
    id: "t1",
    note: "Decision: go on",
    revision: 4,
  });
});

it("moves the block to another person at the revision it read", async () => {
  calls.length = 0;
  const proc = Bun.spawn(
    [
      "python3",
      join(import.meta.dir, "tasks"),
      "--by",
      "builder",
      "wait",
      "t1",
      "--on",
      "Robin",
      "--note",
      "Waits on Robin, as the decision says.",
    ],
    {
      env: {
        HOME: home,
        PATH: process.env.PATH ?? "",
        TASKS_MCP_TOKEN: "test-token",
        TASKS_MCP_URL: `http://127.0.0.1:${server.port}/mcp`,
      },
      stderr: "pipe",
      stdout: "pipe",
    },
  );
  expect(await proc.exited).toBe(0);
  expect(calls.map((c) => c.name)).toEqual(["task_get", "task_update"]);
  expect(calls[1]!.arguments).toMatchObject({
    blocked: true,
    blockedOn: { waitingFor: "Robin" },
    by: "builder",
    id: "t1",
    note: "Waits on Robin, as the decision says.",
    revision: 4,
  });
});
