import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Meeting } from "./yogurt";

import {
  type Deps,
  jobCommand,
  localBaseUrl,
  localSessions,
  notedIds,
  pendingLine,
  plist,
  readState,
  readVaultConfig,
  resolveClient,
  route,
  runOnce,
  shellQuote,
  type Terminal,
  type VaultConfig,
  writeState,
} from "./auto";

const NOW = new Date("2026-12-15T12:00:00Z");

const meeting = (id: string, over: Partial<Meeting> = {}): Meeting => ({
  app: "Teams",
  attendees: [],
  end: "2026-12-15T10:30:00Z",
  folders: [],
  id,
  recording: false,
  start: "2026-12-15T10:00:00Z",
  title: "Call",
  ...over,
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "meeting-auto-"));
  const vault = join(dir, "vault");
  mkdirSync(join(vault, "Clients", "Acme", "Meetings", "Transcripts"), {
    recursive: true,
  });
  const config: VaultConfig = {
    clients: ["Acme", "Globex"],
    domains: { "acme.example": "Acme", "globex.example": "Globex" },
    localOnly: ["Globex"],
    vault,
  };
  const files = {
    pending: join(dir, "pending.md"),
    state: join(dir, "state.json"),
  };
  return { config, dir, files, vault };
}

/** Fake outside world: meetings, which have summaries, and the terminals hc lists. */
function fake(
  meetings: Meeting[],
  terminals: Terminal[],
  options: {
    byId?: Meeting[];
    local?: string[];
    sendFails?: boolean;
    summaries?: string[];
    summaryFails?: string[];
  } = {},
) {
  const calls: string[][] = [];
  const logs: string[] = [];
  const summarised = new Set(options.summaries ?? meetings.map((m) => m.id));
  const live = [...terminals];
  const deps: Deps = {
    async hasSummary(id) {
      if (options.summaryFails?.includes(id)) throw new Error("Yogurt failed");
      return summarised.has(id);
    },
    hc(args) {
      calls.push(args);
      if (args[0] === "ls")
        return { ok: true, stdout: JSON.stringify({ terminals: live }) };
      if (args[0] === "run") {
        live.push({
          address: "t99",
          agent: "claude-code",
          name: "meetings",
          state: "live",
          status: "idle",
        });
        return { ok: true, stdout: "" };
      }
      if (args[0] === "send") return { ok: !options.sendFails, stdout: "" };
      return { ok: false, stdout: "" };
    },
    isLocal: (t) => (options.local ?? []).includes(t.address),
    listMeetings: async () => meetings,
    log: (line) => logs.push(line),
    async meeting(id) {
      const m = options.byId?.find((x) => x.id === id);
      if (!m) throw new Error(`no meeting ${id}`);
      return m;
    },
    now: () => NOW,
    pause: async () => {},
  };
  const sends = () => calls.filter((c) => c[0] === "send");
  return { calls, deps, logs, sends };
}

test("the client comes from a Yogurt folder named after it, then from attendee domains", () => {
  const { config } = setup();
  expect(
    resolveClient(meeting("a", { folders: [{ name: "acme" }] }), config),
  ).toBe("Acme");
  expect(resolveClient(meeting("a", { folders: ["Globex"] }), config)).toBe(
    "Globex",
  );
  expect(
    resolveClient(
      meeting("a", {
        attendees: [
          { email: "ada@ACME.example", name: "Ada" },
          { email: "me@own.example", name: "Me" },
        ],
      }),
      config,
    ),
  ).toBe("Acme");
});

test("negative: no client when nothing names one, or when two do", () => {
  const { config } = setup();
  expect(resolveClient(meeting("a"), config)).toBeNull();
  expect(
    resolveClient(meeting("a", { folders: ["Acme", "Globex"] }), config),
  ).toBeNull();
  expect(
    resolveClient(
      meeting("a", {
        attendees: [
          { email: "a@acme.example", name: "A" },
          { email: "g@globex.example", name: "G" },
        ],
      }),
      config,
    ),
  ).toBeNull();
});

test("a local-only client is routed to a local session, others to the hosted one, none waits", () => {
  const { config } = setup();
  expect(route("Acme", config)).toEqual({ client: "Acme", kind: "hosted" });
  expect(route("globex", config)).toEqual({ client: "globex", kind: "local" });
  expect(route(null, config).kind).toBe("wait");
});

test("a note's yogurt_id marks the meeting as written up; a transcript does not", () => {
  const { vault } = setup();
  const meetings = join(vault, "Clients", "Acme", "Meetings");
  writeFileSync(
    join(meetings, "2026-12-15 Call.md"),
    '---\ntype: meeting\nyogurt_id: "m-noted"\n---\n# Call\n',
  );
  writeFileSync(
    join(meetings, "Transcripts", "2026-12-15 Other — transcript.md"),
    '---\nyogurt_id: "m-transcript"\n---\n',
  );
  const ids = notedIds(vault);
  expect(ids.has("m-noted")).toBe(true);
  expect(ids.has("m-transcript")).toBe(false);
});

test("only a localhost base URL counts as a local model", () => {
  expect(
    localBaseUrl(
      "claude --name X HOME=/u ANTHROPIC_BASE_URL=http://localhost:1234 TERM=x",
    ),
  ).toBe(true);
  expect(
    localBaseUrl("claude ANTHROPIC_BASE_URL=http://127.0.0.1:8080/v1"),
  ).toBe(true);
  expect(
    localBaseUrl("claude ANTHROPIC_BASE_URL=https://api.anthropic.com"),
  ).toBe(false);
  expect(
    localBaseUrl("claude ANTHROPIC_BASE_URL=http://localhost.evil.example"),
  ).toBe(false);
  expect(localBaseUrl("claude HOME=/u")).toBe(false);
});

test("local sessions are live Claude Code terminals on this Mac, free ones first, none with a dialog", () => {
  const ts: Terminal[] = [
    { address: "t1", agent: "claude-code", state: "live", status: "working" },
    { address: "t2", agent: "claude-code", state: "live", status: "blocked" },
    { address: "t3", agent: "claude-code", state: "live", status: "idle" },
    {
      address: "server/t4",
      agent: "claude-code",
      state: "live",
      status: "idle",
    },
    { address: "t5", agent: "zsh", state: "live" },
  ];
  const all = () => true;
  expect(localSessions(ts, all).map((t) => t.address)).toEqual(["t3", "t1"]);
  expect(
    localSessions(ts, (t) => t.address === "t1").map((t) => t.address),
  ).toEqual(["t1"]);
});

test("a hosted client's meeting goes to the meetings session, once", async () => {
  const { config, files } = setup();
  const m = meeting("m1", { folders: ["Acme"] });
  const meetingsT: Terminal = {
    address: "t7",
    agent: "claude-code",
    name: "meetings",
    state: "live",
    status: "idle",
  };
  const f = fake([m], [meetingsT]);
  expect((await runOnce(f.deps, config, files)).sent).toBe(1);
  expect(f.sends()).toEqual([["send", "t7", "/meeting:notes m1 Acme"]]);
  expect(readState(files.state).done.m1?.to).toBe("t7");

  const again = fake([m], [meetingsT]);
  await runOnce(again.deps, config, files);
  expect(again.sends()).toEqual([]);
});

test("the meetings session is started when it is missing", async () => {
  const { config, files, vault } = setup();
  const f = fake([meeting("m1", { folders: ["Acme"] })], []);
  await runOnce(f.deps, config, files);
  const run = f.calls.find((c) => c[0] === "run")!;
  expect(run).toContain("meetings");
  expect(run).toContain(vault);
  expect(run.at(-1)).toContain('claude --name "Meetings"');
  expect(f.sends()).toEqual([["send", "t99", "/meeting:notes m1 Acme"]]);
});

test("a local-only client's meeting goes only to a claude-local session", async () => {
  const { config, files } = setup();
  const ts: Terminal[] = [
    {
      address: "t7",
      agent: "claude-code",
      name: "meetings",
      state: "live",
      status: "idle",
    },
    { address: "t8", agent: "claude-code", state: "live", status: "idle" },
  ];
  const f = fake([meeting("m2", { folders: ["Globex"] })], ts, {
    local: ["t8"],
  });
  await runOnce(f.deps, config, files);
  expect(f.sends()).toEqual([["send", "t8", "/meeting:notes m2 Globex"]]);
  expect(f.calls.some((c) => c[0] === "run")).toBe(false);
});

test("negative: with no claude-local session, a local-only meeting gets one pending line and is not sent", async () => {
  const { config, files } = setup();
  const ts: Terminal[] = [
    {
      address: "t7",
      agent: "claude-code",
      name: "meetings",
      state: "live",
      status: "idle",
    },
  ];
  const m = meeting("m2", { folders: ["Globex"] });
  const f = fake([m], ts);
  expect((await runOnce(f.deps, config, files)).waiting).toBe(1);
  expect(f.sends()).toEqual([]);
  expect(f.calls.some((c) => c[0] === "run")).toBe(false);
  const first = readFileSync(files.pending, "utf8");
  expect(first).toContain("m2");
  expect(first).toContain("/meeting:notes m2 Globex");

  // The next run writes no second line, and sends once a local session runs.
  await runOnce(fake([m], ts).deps, config, files);
  expect(readFileSync(files.pending, "utf8")).toBe(first);
  const later = fake(
    [m],
    [
      ...ts,
      { address: "t8", agent: "claude-code", state: "live", status: "idle" },
    ],
    { local: ["t8"] },
  );
  await runOnce(later.deps, config, files);
  expect(later.sends()).toEqual([["send", "t8", "/meeting:notes m2 Globex"]]);
  expect(readState(files.state).pending.m2).toBeUndefined();
});

test("negative: a meeting with no client waits and never goes to a hosted session", async () => {
  const { config, files } = setup();
  const f = fake(
    [meeting("m3")],
    [
      {
        address: "t7",
        agent: "claude-code",
        name: "meetings",
        state: "live",
        status: "idle",
      },
    ],
  );
  await runOnce(f.deps, config, files);
  expect(f.sends()).toEqual([]);
  expect(readFileSync(files.pending, "utf8")).toContain("no client found");
});

test("negative: skipped are meetings recording, without a summary, too old, or with a note", async () => {
  const { config, files, vault } = setup();
  writeFileSync(
    join(vault, "Clients", "Acme", "Meetings", "n.md"),
    '---\nyogurt_id: "noted"\n---\n',
  );
  const acme = { folders: ["Acme"] };
  const f = fake(
    [
      meeting("rec", { ...acme, end: null, recording: true }),
      meeting("nosum", acme),
      meeting("old", { ...acme, end: "2026-12-01T10:00:00Z" }),
      meeting("noted", acme),
    ],
    [
      {
        address: "t7",
        agent: "claude-code",
        name: "meetings",
        state: "live",
        status: "idle",
      },
    ],
    { summaries: ["rec", "old", "noted"] },
  );
  await runOnce(f.deps, config, files);
  expect(f.sends()).toEqual([]);
});

test("negative: a failed send is not marked done, so the next run tries again", async () => {
  const { config, files } = setup();
  const ts: Terminal[] = [
    {
      address: "t7",
      agent: "claude-code",
      name: "meetings",
      state: "live",
      status: "idle",
    },
  ];
  const m = meeting("m1", { folders: ["Acme"] });
  await runOnce(fake([m], ts, { sendFails: true }).deps, config, files);
  expect(readState(files.state).done.m1).toBeUndefined();
  const again = fake([m], ts);
  await runOnce(again.deps, config, files);
  expect(again.sends()).toHaveLength(1);
});

test("negative: a meetings session with a dialog open gets nothing this run", async () => {
  const { config, files } = setup();
  const f = fake(
    [meeting("m1", { folders: ["Acme"] })],
    [
      {
        address: "t7",
        agent: "claude-code",
        name: "meetings",
        state: "live",
        status: "blocked",
      },
    ],
  );
  await runOnce(f.deps, config, files);
  expect(f.sends()).toEqual([]);
  expect(readState(files.state).done.m1).toBeUndefined();
});

test("a dry run sends nothing and writes no state", async () => {
  const { config, files } = setup();
  const f = fake(
    [
      meeting("m1", { folders: ["Acme"] }),
      meeting("m2", { folders: ["Globex"] }),
    ],
    [],
  );
  const counts = await runOnce(f.deps, config, files, { dryRun: true });
  expect(counts).toMatchObject({ sent: 1, waiting: 1 });
  expect(f.sends()).toEqual([]);
  expect(f.calls.some((c) => c[0] === "run")).toBe(false);
  expect(existsSync(files.state)).toBe(false);
  expect(existsSync(files.pending)).toBe(false);
});

test("obsidian.json gives client names from either shape, and the meeting rules", () => {
  const { dir } = setup();
  const path = join(dir, "obsidian.json");
  writeFileSync(
    path,
    JSON.stringify({
      clients: { "/r/a": "Acme", "/r/b": { name: "Globex" }, "/r/c": "Acme" },
      meetings: { local_only: ["Globex"] },
      vault: "/v",
    }),
  );
  expect(readVaultConfig(path)).toEqual({
    clients: ["Acme", "Globex"],
    domains: {},
    localOnly: ["Globex"],
    vault: "/v",
  });
});

test("the job runs the newest installed plugin version, or this file when pinned", () => {
  const cached =
    "/u/.claude/plugins/cache/ai-toolkit/meeting/0.5.0/scripts/auto.ts";
  expect(jobCommand(cached, false)).toBe(
    `exec bun "$(ls -d '/u/.claude/plugins/cache/ai-toolkit/meeting'/*/ | sort -V | tail -1)scripts/auto.ts" run`,
  );
  expect(jobCommand(cached, true)).toBe(`exec bun '${cached}' run`);
  expect(
    jobCommand("/r/ai-toolkit/plugins/meeting/scripts/auto.ts", false),
  ).toBe("exec bun '/r/ai-toolkit/plugins/meeting/scripts/auto.ts' run");
});

test("the plist runs every interval with a PATH and escapes its values", () => {
  const body = plist({
    command: "exec bun 'a&b' run",
    interval: 600,
    log: "/l/auto.log",
    path: "/b:/usr/bin",
  });
  expect(body).toContain("<integer>600</integer>");
  expect(body).toContain("exec bun 'a&amp;b' run");
  expect(body).toContain("<string>/b:/usr/bin</string>");
  expect(body).toContain("com.lekman.meeting-auto");
});

test("the pending line names the meeting, the reason and what to run", () => {
  expect(
    pendingLine("2026-12-15T12:00Z", meeting("m2"), "Globex", "no session"),
  ).toBe(
    "- 2026-12-15T12:00Z meeting m2 of 2026-12-15 (Globex): no session; run `/meeting:notes m2 Globex` in claude-local.",
  );
});

test("install writes the job and uninstall removes it, with launchctl left alone", () => {
  const { dir } = setup();
  // install looks up hc on the PATH; CI has none, so a stub stands in.
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "hc"), "#!/bin/sh\n", { mode: 0o755 });
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    LAUNCH_AGENTS_DIR: join(dir, "agents"),
    MEETING_AUTO_HOME: join(dir, "home"),
    MEETING_AUTO_NO_LAUNCHCTL: "1",
  };
  const script = join(import.meta.dir, "auto.ts");
  const file = join(dir, "agents", "com.lekman.meeting-auto.plist");
  const installed = Bun.spawnSync(
    ["bun", script, "install", "--interval", "300"],
    { env },
  );
  expect(installed.exitCode).toBe(0);
  const body = readFileSync(file, "utf8");
  expect(body).toContain("<integer>300</integer>");
  expect(body).toContain(join(dir, "home", "auto.log"));
  expect(existsSync(join(dir, "home"))).toBe(true);
  const removed = Bun.spawnSync(["bun", script, "uninstall"], { env });
  expect(removed.exitCode).toBe(0);
  expect(existsSync(file)).toBe(false);
});

test("a successful send is saved before a later meeting can fail the run", async () => {
  const { config, files } = setup();
  const ts: Terminal[] = [
    {
      address: "t7",
      agent: "claude-code",
      name: "meetings",
      state: "live",
      status: "idle",
    },
  ];
  const f = fake(
    [meeting("a", { folders: ["Acme"] }), meeting("b", { folders: ["Acme"] })],
    ts,
    { summaryFails: ["b"] },
  );
  await expect(runOnce(f.deps, config, files)).rejects.toThrow("Yogurt failed");
  expect(readState(files.state).done.a?.to).toBe("t7");
});

test("a waiting meeting older than the listed ones is read by id and sent", async () => {
  const { config, files } = setup();
  const old = meeting("old", {
    end: "2026-10-01T10:30:00Z",
    folders: ["Globex"],
    start: "2026-10-01T10:00:00Z",
  });
  writeState(
    files.state,
    { done: {}, pending: { old: { at: "2026-10-01T11:00Z", reason: "x" } } },
    NOW,
  );
  const f = fake(
    [],
    [{ address: "t8", agent: "claude-code", state: "live", status: "idle" }],
    {
      byId: [old],
      local: ["t8"],
      summaries: ["old"],
    },
  );
  await runOnce(f.deps, config, files);
  expect(f.sends()).toEqual([["send", "t8", "/meeting:notes old Globex"]]);
});

test("negative: a waiting meeting Yogurt cannot read keeps waiting", async () => {
  const { config, files } = setup();
  writeState(
    files.state,
    { done: {}, pending: { gone: { at: "2026-10-01T11:00Z", reason: "x" } } },
    NOW,
  );
  const f = fake([], []);
  await runOnce(f.deps, config, files);
  expect(readState(files.state).pending.gone).toBeDefined();
  expect(f.logs.join("\n")).toContain("keeps waiting");
});

test("waiting entries never expire, done entries do after 30 days", () => {
  const { files } = setup();
  writeState(
    files.state,
    {
      done: {
        new: { at: "2026-12-10T00:00Z", client: "Acme", to: "t7" },
        old: { at: "2026-10-01T00:00Z", client: "Acme", to: "t7" },
      },
      pending: { long: { at: "2026-09-01T00:00Z", reason: "x" } },
    },
    NOW,
  );
  const state = readState(files.state);
  expect(Object.keys(state.done)).toEqual(["new"]);
  expect(Object.keys(state.pending)).toEqual(["long"]);
});

test("a path with a single quote stays one word in the job command", () => {
  expect(shellQuote("/u/Bob's tools/auto.ts")).toBe(
    `'/u/Bob'\\''s tools/auto.ts'`,
  );
  const run = Bun.spawnSync([
    "/bin/sh",
    "-c",
    `printf %s ${shellQuote("a'b c")}`,
  ]);
  expect(run.stdout.toString()).toBe("a'b c");
  expect(jobCommand("/u/Bob's/auto.ts", true)).toBe(
    `exec bun '/u/Bob'\\''s/auto.ts' run`,
  );
});
