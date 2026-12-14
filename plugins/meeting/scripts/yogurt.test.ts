import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  clock,
  type Line,
  localDay,
  type MeetingDetail,
  minutes,
  pick,
  renderTranscript,
  speakers,
} from "./yogurt";

const SCRIPT = join(import.meta.dir, "yogurt.ts");

const DONE: MeetingDetail = {
  app: "Teams",
  attendees: [
    { email: "ada@example.com", name: "Ada" },
    { email: null, name: "Bo" },
  ],
  calendar_event: {
    calendar: "Work",
    end: "2026-12-14T10:30:00Z",
    start: "2026-12-14T10:00:00Z",
    title: "Weekly call",
  },
  end: "2026-12-14T10:31:00Z",
  folders: [],
  id: "m-done",
  myNotes: "Ask about the release.",
  recording: false,
  start: "2026-12-14T10:01:00Z",
  summary: "The team agreed on Friday.",
  title: "Weekly call",
};

const LINES: Line[] = [
  {
    end_ms: 3000,
    is_me: true,
    speaker: "Me",
    start_ms: 1200,
    text: " Hello all. ",
  },
  {
    end_ms: 5000,
    is_me: true,
    speaker: "Me",
    start_ms: 3100,
    text: "Shall we start?",
  },
  {
    end_ms: 66000,
    is_me: false,
    speaker: "Ada",
    start_ms: 65000,
    text: "Release is\nFriday.",
  },
  {
    end_ms: 3727500,
    is_me: false,
    speaker: "Them",
    start_ms: 3725000,
    text: "Thanks.",
  },
];

/** A fake yogurt-mcp: answers initialize and the tools the script calls, and logs every call. */
function fakeServer(meetings: object[], log: string): string {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-fake-"));
  const path = join(dir, "fake.ts");
  writeFileSync(
    path,
    `
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const meetings = ${JSON.stringify(meetings)};
const lines = ${JSON.stringify(LINES)};
const folders = [{ id: "f1", name: "Existing", meetings: 0 }];
const answer = (id, value, isError = false) =>
  console.log(JSON.stringify({ jsonrpc: "2.0", id, result: { isError, content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] } }));
createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l);
  if (m.method === "initialize") return console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { serverInfo: { name: "yogurt" } } }));
  if (m.method !== "tools/call") return;
  const { name, arguments: a } = m.params;
  appendFileSync(${JSON.stringify(log)}, name + " " + JSON.stringify(a) + "\\n");
  if (name === "list_meetings") return answer(m.id, meetings.slice(0, a.limit));
  if (name === "get_meeting") {
    const found = meetings.find((x) => x.id === a.id);
    return found ? answer(m.id, found) : answer(m.id, "No meeting with id " + JSON.stringify(a.id), true);
  }
  if (name === "get_transcript") return answer(m.id, a.id === "m-empty" ? [] : lines);
  if (name === "get_audio") return answer(m.id, { me: "/tmp/me.m4a", them: "/tmp/them.m4a" });
  if (name === "list_folders") return answer(m.id, folders);
  if (name === "create_folder") return answer(m.id, { id: "f2", name: a.name });
  if (name === "add_to_folder")
    return a.folder === "Locked" ? answer(m.id, "Changes are not allowed", true) : answer(m.id, "Filed.");
  answer(m.id, "unknown tool", true);
});
`,
  );
  return `bun ${path}`;
}

async function run(server: string, ...args: string[]) {
  const proc = Bun.spawn(["bun", SCRIPT, ...args], {
    env: { ...process.env, YOGURT_MCP: server },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { code: await proc.exited, stderr, stdout };
}

test("clock formats minutes, and hours only when needed", () => {
  expect(clock(125_300)).toBe("02:05");
  expect(clock(3_725_000)).toBe("1:02:05");
});

test("localDay uses the time zone, not the UTC date", () => {
  expect(localDay("2026-12-15T02:00:00Z", "America/Los_Angeles")).toBe(
    "2026-12-14",
  );
  expect(localDay("2026-12-15T02:00:00Z", "Europe/Stockholm")).toBe(
    "2026-12-15",
  );
});

test("renderTranscript escapes quotes in frontmatter values", () => {
  const md = renderTranscript({ ...DONE, id: 'a"b' }, LINES, {
    client: 'ACME "North"',
  });
  expect(md).toContain('client: "ACME \\"North\\""');
  expect(md).toContain('yogurt_id: "a\\"b"');
});

test("minutes is null while the meeting has no end", () => {
  expect(minutes("2026-12-14T10:01:00Z", "2026-12-14T10:31:00Z")).toBe(30);
  expect(minutes("2026-12-14T10:01:00Z", null)).toBeNull();
});

test("speakers lists each name once, in speaking order", () => {
  expect(speakers(LINES)).toEqual(["Me", "Ada", "Them"]);
});

test("pick takes the newest for latest, and names a missing id", () => {
  expect(pick([DONE], "latest").id).toBe("m-done");
  expect(() => pick([], "latest")).toThrow("no meetings yet");
  expect(() => pick([DONE], "nope")).toThrow("No meeting with id nope");
});

test("renderTranscript joins one speaker's lines and keeps each paragraph on one line", () => {
  const md = renderTranscript(DONE, LINES, {
    client: "Globex",
    today: "2026-12-15",
  });
  expect(md).toContain('yogurt_id: "m-done"');
  expect(md).toContain('client: "Globex"');
  expect(md).toContain("created: 2026-12-15");
  expect(md).toContain("date: 2026-12-14");
  expect(md).toContain("Invited: Ada <ada@example.com>, Bo.");
  expect(md).toContain("## My Notes\n\nAsk about the release.");
  expect(md).toContain("## Yogurt's Summary\n\nThe team agreed on Friday.");
  expect(md).toContain("**[00:01] Me:** Hello all. Shall we start?");
  expect(md).toContain("**[01:05] Ada:** Release is Friday.");
  expect(md).toContain("**[1:02:05] Them:** Thanks.");
});

test("renderTranscript leaves out empty notes and summary", () => {
  const md = renderTranscript({ ...DONE, myNotes: "", summary: null }, LINES);
  expect(md).not.toContain("## My Notes");
  expect(md).not.toContain("## Yogurt's Summary");
});

test("--list prints metadata only", async () => {
  const log = join(mkdtempSync(join(tmpdir(), "yogurt-log-")), "calls.log");
  const { code, stdout } = await run(
    fakeServer([DONE], log),
    "--list",
    "--limit",
    "3",
  );
  expect(code).toBe(0);
  const [m] = JSON.parse(stdout);
  expect(m).toMatchObject({
    id: "m-done",
    minutes: 30,
    recording: false,
    title: "Weekly call",
  });
  expect(stdout).not.toContain("agreed on Friday");
  expect(stdout).not.toContain("Ask about the release");
  expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([
    'list_meetings {"limit":3}',
  ]);
});

test("--meeting writes the transcript to the file and keeps it off stdout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-out-"));
  const out = join(dir, "Transcripts", "call.md");
  const { code, stdout } = await run(
    fakeServer([DONE], join(dir, "log")),
    "--meeting",
    "latest",
    "--out",
    out,
  );
  expect(code).toBe(0);
  const meta = JSON.parse(stdout);
  expect(meta).toMatchObject({
    lines: 4,
    out,
    speakers: ["Me", "Ada", "Them"],
  });
  expect(meta.audio).toEqual({ me: "/tmp/me.m4a", them: "/tmp/them.m4a" });
  expect(stdout).not.toContain("Release is");
  expect(stdout).not.toContain("agreed on Friday");
  expect(readFileSync(out, "utf8")).toContain("Release is Friday.");
});

test("--meeting refuses to overwrite an existing file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-out-"));
  const out = join(dir, "call.md");
  writeFileSync(out, "prep notes");
  const { code, stderr } = await run(
    fakeServer([DONE], join(dir, "log")),
    "--meeting",
    "m-done",
    "--out",
    out,
  );
  expect(code).toBe(1);
  expect(stderr).toContain("Refusing to overwrite");
  expect(readFileSync(out, "utf8")).toBe("prep notes");
});

test("--meeting refuses a meeting that is still recording", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-out-"));
  const out = join(dir, "call.md");
  const live = { ...DONE, end: null, id: "m-live", recording: true };
  const { code, stderr } = await run(
    fakeServer([live], join(dir, "log")),
    "--meeting",
    "latest",
    "--out",
    out,
  );
  expect(code).toBe(1);
  expect(stderr).toContain("still recording");
  expect(existsSync(out)).toBe(false);
});

test("--meeting refuses a meeting with no transcript", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-out-"));
  const out = join(dir, "call.md");
  const empty = { ...DONE, id: "m-empty" };
  const { code, stderr } = await run(
    fakeServer([empty], join(dir, "log")),
    "--meeting",
    "m-empty",
    "--out",
    out,
  );
  expect(code).toBe(1);
  expect(stderr).toContain("no transcript lines");
  expect(existsSync(out)).toBe(false);
});

test("--file makes a missing folder, then files the meeting", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-log-"));
  const log = join(dir, "calls.log");
  const { code, stdout } = await run(
    fakeServer([DONE], log),
    "--file",
    "m-done",
    "--folder",
    "Globex",
  );
  expect(code).toBe(0);
  expect(JSON.parse(stdout)).toEqual({
    folder: "Globex",
    id: "m-done",
    made: true,
  });
  expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([
    "list_folders {}",
    'create_folder {"name":"Globex"}',
    'add_to_folder {"folder":"Globex","id":"m-done"}',
  ]);
});

test("--meeting reads an explicit id directly, not from the recent list", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-out-"));
  const log = join(dir, "log");
  const out = join(dir, "call.md");
  const { code } = await run(
    fakeServer([DONE], log),
    "--meeting",
    "m-done",
    "--out",
    out,
  );
  expect(code).toBe(0);
  expect(readFileSync(log, "utf8")).not.toContain("list_meetings");
});

test("--meeting names an unknown id", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-out-"));
  const { code, stderr } = await run(
    fakeServer([DONE], join(dir, "log")),
    "--meeting",
    "m-gone",
    "--out",
    join(dir, "x.md"),
  );
  expect(code).toBe(1);
  expect(stderr).toContain("No meeting with id");
});

test("--file says that filing needs changes allowed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-log-"));
  const { code, stderr } = await run(
    fakeServer([DONE], join(dir, "log")),
    "--file",
    "m-done",
    "--folder",
    "Locked",
  );
  expect(code).toBe(1);
  expect(stderr).toContain("Filing needs changes allowed in Yogurt's Settings");
});

test("a server that ends without answering is reported, not hung on", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-exit-"));
  const path = join(dir, "exit.ts");
  writeFileSync(path, "process.exit(3);\n");
  const { code, stderr } = await run(`bun ${path}`, "--list");
  expect(code).toBe(1);
  expect(stderr).toMatch(/ended before it answered|closed its output/);
});

test("--file reuses a folder that exists", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yogurt-log-"));
  const { stdout } = await run(
    fakeServer([DONE], join(dir, "log")),
    "--file",
    "m-done",
    "--folder",
    "Existing",
  );
  expect(JSON.parse(stdout).made).toBe(false);
});

test("a missing server is reported, not hung on", async () => {
  const { code, stderr } = await run("/nonexistent/yogurt-mcp", "--list");
  expect(code).toBe(1);
  expect(stderr).toContain("did not start");
});
