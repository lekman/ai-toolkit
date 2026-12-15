import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { MeetingDetail } from "./yogurt";

import {
  clearPending,
  type Deps,
  folderFor,
  jobCommand,
  type NewTask,
  notedIds,
  pendingLine,
  plist,
  readState,
  readVaultConfig,
  resolveClient,
  route,
  runOnce,
  shellQuote,
  taskClientId,
  type Terminal,
  type VaultConfig,
  writeState,
} from "./auto";

const NOW = new Date("2026-12-15T12:00:00Z");

const meeting = (
  id: string,
  over: Partial<MeetingDetail> = {},
): MeetingDetail => ({
  calendar_event: null,
  myNotes: null,
  summary: null,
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
    calendars: { "Globex work": "Globex" },
    clients: ["Acme", "Globex", "Initech Security"],
    domains: { "acme.example": "Acme", "globex.example": "Globex" },
    folders: { Initech: "Initech Security" },
    localOnly: ["Globex"],
    vault,
  };
  const files = {
    pending: join(dir, "pending.md"),
    state: join(dir, "state.json"),
  };
  const globexNotes = join(vault, "Clients", "Globex", "Meetings");
  return { config, dir, files, globexNotes, vault };
}

/** Fake outside world: meetings, which have summaries, and the terminals hc lists. */
function fake(
  meetings: MeetingDetail[],
  terminals: Terminal[],
  options: {
    byId?: MeetingDetail[];
    fileFails?: boolean;
    sendFails?: boolean;
    summaries?: string[];
    summaryFails?: string[];
    /** The summary Yogurt gives each meeting that has one. */
    summaryText?: string;
    taskFails?: boolean;
  } = {},
) {
  const calls: string[][] = [];
  const logs: string[] = [];
  const summarised = new Set(options.summaries ?? meetings.map((m) => m.id));
  const live = [...terminals];
  const filed: [string, string][] = [];
  const tasks: NewTask[] = [];
  const deps: Deps = {
    async addTask(task) {
      if (options.taskFails) throw new Error("tasks add: server not reachable");
      tasks.push(task);
      return `task-${tasks.length}`;
    },
    audio: async () => [{ path: "/a/me.m4a", track: "me" }],
    async file(id, folder) {
      if (options.fileFails) throw new Error("changes not allowed");
      filed.push([id, folder]);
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
    listMeetings: async () => meetings,
    log: (line) => logs.push(line),
    async meeting(id) {
      if (options.summaryFails?.includes(id)) throw new Error("Yogurt failed");
      const m = [...meetings, ...(options.byId ?? [])].find((x) => x.id === id);
      if (!m) throw new Error(`no meeting ${id}`);
      return {
        ...m,
        summary: summarised.has(id) ? (options.summaryText ?? "written") : null,
      };
    },
    now: () => NOW,
    pause: async () => {},
  };
  const sends = () => calls.filter((c) => c[0] === "send");
  return { calls, deps, filed, logs, sends, tasks };
}

const SUMMARY = [
  "## Release plan",
  "- The release moves to Friday.",
  "",
  "## Next steps",
  "- **Dana:** send the test report.",
  "- **Lee:** book the review.",
].join("\n");

/** The one note in a folder, and its text. */
function onlyNote(dir: string) {
  const names = readdirSync(dir).filter((f) => f.endsWith(".md"));
  expect(names).toHaveLength(1);
  return { name: names[0]!, text: readFileSync(join(dir, names[0]!), "utf8") };
}

test("each clue alone names the client: folder, calendar, domain, suggested folder, title", () => {
  const { config } = setup();
  const client = (over: Partial<MeetingDetail>) =>
    resolveClient(meeting("a", over), config).client;
  expect(client({ folders: [{ name: "acme" }] })).toBe("Acme");
  expect(client({ folders: ["Initech"] })).toBe("Initech Security");
  const event = (calendar: string) => ({
    calendar,
    end: "",
    start: "",
    title: "Standup",
  });
  expect(client({ calendar_event: event("Acme") })).toBe("Acme");
  expect(client({ calendar_event: event("Globex work") })).toBe("Globex");
  expect(
    client({
      attendees: [
        { email: "ada@ACME.example", name: "Ada" },
        { email: "me@own.example", name: "Me" },
      ],
    }),
  ).toBe("Acme");
  expect(client({ suggested_folder: "Globex" })).toBe("Globex");
  expect(client({ suggested_folder: { name: "Initech" } })).toBe(
    "Initech Security",
  );
  expect(client({ title: "Weekly sync with Initech" })).toBe(
    "Initech Security",
  );
  expect(client({ title: "acme: planning" })).toBe("Acme");
});

test("clues that agree give the client with every reason", () => {
  const { config } = setup();
  const found = resolveClient(
    meeting("a", {
      calendar_event: {
        calendar: "Globex work",
        end: "",
        start: "",
        title: "",
      },
      folders: ["Globex"],
      title: "Globex standup",
    }),
    config,
  );
  expect(found.client).toBe("Globex");
  expect(found.reasons).toEqual([
    'folder "Globex" says Globex',
    'calendar "Globex work" says Globex',
    'title word "Globex" says Globex',
  ]);
});

test("negative: no client when nothing names one, or when two clues disagree", () => {
  const { config } = setup();
  expect(resolveClient(meeting("a"), config)).toEqual({
    client: null,
    reasons: [],
  });
  expect(
    resolveClient(meeting("a", { folders: ["Acme", "Globex"] }), config).client,
  ).toBeNull();
  const split = resolveClient(
    meeting("a", {
      calendar_event: { calendar: "Acme", end: "", start: "", title: "" },
      title: "Globex review",
    }),
    config,
  );
  expect(split.client).toBeNull();
  expect(split.reasons).toEqual([
    'calendar "Acme" says Acme',
    'title word "Globex" says Globex',
  ]);
  // A client name inside another word is not a title clue.
  expect(
    resolveClient(meeting("a", { title: "Acmeville" }), config).client,
  ).toBeNull();
});

test("negative: two spellings of one client in the config do not conflict", () => {
  const { config } = setup();
  const found = resolveClient(meeting("a", { title: "Acme standup" }), {
    ...config,
    clients: [...config.clients, "acme"],
  });
  expect(found.client).toBe("Acme");
});

test("a client's Yogurt folder is its alias in meetings.folders, or its name", () => {
  const { config } = setup();
  expect(folderFor("Initech Security", config)).toBe("Initech");
  expect(folderFor("Acme", config)).toBe("Acme");
});

test("a local-only client is routed to a local session, others to the hosted one, none waits", () => {
  const { config } = setup();
  const of = (client: null | string, reasons: string[] = []) =>
    route({ client, reasons }, config);
  expect(of("Acme")).toEqual({ client: "Acme", kind: "hosted" });
  expect(of("globex")).toEqual({ client: "globex", kind: "local" });
  expect(of(null)).toMatchObject({ kind: "wait" });
  const split = of(null, ["a says Acme", "b says Globex"]);
  expect(split.kind === "wait" && split.reason).toContain(
    "a says Acme; b says Globex",
  );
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

test("a local-only client's note is written from Yogurt's summary, its actions become tasks, and nothing is sent", async () => {
  const { config, files, globexNotes } = setup();
  const meetingsT: Terminal = {
    address: "t7",
    agent: "claude-code",
    name: "meetings",
    state: "live",
    status: "idle",
  };
  const m = meeting("m2", { folders: ["Globex"], title: "Standup" });
  const f = fake([m], [meetingsT], { summaryText: SUMMARY });
  expect((await runOnce(f.deps, config, files)).written).toBe(1);
  expect(f.sends()).toEqual([]);
  expect(f.calls.some((c) => c[0] === "run")).toBe(false);

  const note = onlyNote(globexNotes);
  expect(note.name).toBe("2026-12-15 Standup.md");
  expect(note.text).toContain('yogurt_id: "m2"');
  expect(note.text).toContain("#### Release plan");
  expect(note.text).toContain("- [ ] Dana: send the test report.");
  expect(note.text).toContain("- Dana: send the test report. Task task-1.");
  expect(note.text).toContain("- Lee: book the review. Task task-2.");
  expect(f.tasks).toEqual([
    {
      client: "Globex",
      summary:
        'Owner: Dana. From the meeting "Standup" on 2026-12-15; note Clients/Globex/Meetings/2026-12-15 Standup.md.',
      title: "send the test report.",
    },
    expect.objectContaining({ client: "Globex", title: "book the review." }),
  ]);
  expect(readState(files.state).done.m2?.to).toBe(
    "Clients/Globex/Meetings/2026-12-15 Standup.md",
  );
  // Nothing the summary says reaches the log.
  expect(f.logs.join("\n")).not.toContain("test report");

  // The next run finds the note and adds no task twice.
  const again = fake([m], [meetingsT], { summaryText: SUMMARY });
  await runOnce(again.deps, config, files);
  expect(again.tasks).toEqual([]);
});

test("negative: a local-only meeting without a summary waits an hour silently, then gets one pending line, and is written once the summary comes", async () => {
  const { config, files, globexNotes } = setup();
  const recent = meeting("m2", {
    end: "2026-12-15T11:30:00Z",
    folders: ["Globex"],
  });
  const quiet = fake([recent], [], { summaries: [] });
  expect((await runOnce(quiet.deps, config, files)).waiting).toBe(0);
  expect(existsSync(files.pending)).toBe(false);

  const m = meeting("m2", { folders: ["Globex"] });
  expect(
    (await runOnce(fake([m], [], { summaries: [] }).deps, config, files))
      .waiting,
  ).toBe(1);
  const first = readFileSync(files.pending, "utf8");
  expect(first).toContain("m2");
  expect(first).toContain("Yogurt has written no summary");
  expect(existsSync(globexNotes)).toBe(false);

  // The next run writes no second line, and writes the note once Yogurt has a summary.
  await runOnce(fake([m], [], { summaries: [] }).deps, config, files);
  expect(readFileSync(files.pending, "utf8")).toBe(first);
  const later = fake([m], [], { summaryText: SUMMARY });
  await runOnce(later.deps, config, files);
  expect(onlyNote(globexNotes).name).toBe("2026-12-15 Call.md");
  expect(readState(files.state).pending.m2).toBeUndefined();
  expect(readFileSync(files.pending, "utf8")).not.toContain("m2");
});

test("a run cut off while adding tasks is finished by the next run, with no task added twice", async () => {
  const { config, files, globexNotes } = setup();
  const m = meeting("m2", { folders: ["Globex"], title: "Standup" });
  const first = fake([m], [], { summaryText: SUMMARY });
  // The first task is added, then the second fails.
  first.deps.addTask = async (task) => {
    if (first.tasks.length) throw new Error("stopped");
    first.tasks.push(task);
    return "task-1";
  };
  await runOnce(first.deps, config, files);
  // Turn that into a run stopped before the second task: still pending, no word on the second.
  const path = join(globexNotes, "2026-12-15 Standup.md");
  writeFileSync(
    path,
    readFileSync(path, "utf8")
      .replace("tasks: added", "tasks: pending")
      .replace(" No task: stopped.", ""),
  );
  writeState(files.state, { done: {}, pending: {} }, NOW);

  const next = fake([m], [], { summaryText: SUMMARY });
  await runOnce(next.deps, config, files);
  expect(next.tasks.map((t) => t.title)).toEqual(["book the review."]);
  const text = readFileSync(path, "utf8");
  expect(text).toContain("- Dana: send the test report. Task task-1.");
  expect(text).toContain("- Lee: book the review. Task task-1.");
  expect(text).toContain("tasks: added");
  expect(notedIds(config.vault).has("m2")).toBe(true);
});

test("negative: when the task database fails, the note is still written and says which actions have no task", async () => {
  const { config, files, globexNotes } = setup();
  const f = fake([meeting("m2", { folders: ["Globex"] })], [], {
    summaryText: SUMMARY,
    taskFails: true,
  });
  expect((await runOnce(f.deps, config, files)).written).toBe(1);
  expect(onlyNote(globexNotes).text).toContain(
    "- Dana: send the test report. No task: tasks add: server not reachable.",
  );
  expect(f.logs.join("\n")).toContain("2 of 2 actions got no task");
  expect(readState(files.state).done.m2).toBeDefined();
});

test("a dry run of a local-only meeting writes no note and adds no task", async () => {
  const { config, files, globexNotes } = setup();
  const f = fake([meeting("m2", { folders: ["Globex"] })], [], {
    summaryText: SUMMARY,
  });
  expect((await runOnce(f.deps, config, files, { dryRun: true })).written).toBe(
    1,
  );
  expect(existsSync(globexNotes)).toBe(false);
  expect(f.tasks).toEqual([]);
  expect(f.logs.join("\n")).toContain(
    "would write Clients/Globex/Meetings/2026-12-15 Call.md with 2 actions as tasks",
  );
});

test("a meeting's lines leave the pending file, and other meetings' lines stay", () => {
  const { files } = setup();
  writeFileSync(
    files.pending,
    "- 10:00Z meeting m1 of 2026-12-15: x.\n- 10:00Z meeting m10 of 2026-12-15: y.\n- 11:00Z meeting m1 of 2026-12-15: z.\n",
  );
  clearPending(files.pending, "m1");
  expect(readFileSync(files.pending, "utf8")).toBe(
    "- 10:00Z meeting m10 of 2026-12-15: y.\n",
  );
  clearPending(join(files.pending, "missing"), "m1");
});

test("a client's task database id is matched by name or id in any case", () => {
  const clients = [
    { id: "globex", name: "Globex" },
    { id: "initech-security", name: "Initech Security" },
  ];
  expect(taskClientId("globex", clients)).toBe("globex");
  expect(taskClientId("initech security", clients)).toBe("initech-security");
  expect(() => taskClientId("Acme", clients)).toThrow('no client "Acme"');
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

test("a dry run sends nothing, writes no note and writes no state", async () => {
  const { config, files, globexNotes } = setup();
  const f = fake(
    [
      meeting("m1", { folders: ["Acme"] }),
      meeting("m2", { folders: ["Globex"] }),
      meeting("m3"),
    ],
    [],
  );
  const counts = await runOnce(f.deps, config, files, { dryRun: true });
  expect(counts).toMatchObject({ sent: 1, waiting: 1, written: 1 });
  expect(existsSync(globexNotes)).toBe(false);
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
      meetings: {
        calendars: { Work: "Acme" },
        folders: { Initech: "Initech Security" },
        local_only: ["Globex"],
      },
      vault: join(dir, "vault"),
    }),
  );
  // The vault's Clients folders are clients too: setup made Acme, and here Initech Security.
  // A folder spelled like a configured client in another case is the same client.
  mkdirSync(join(dir, "vault", "Clients", "Initech Security"));
  mkdirSync(join(dir, "vault", "Clients", "globex"));
  expect(readVaultConfig(path)).toEqual({
    calendars: { Work: "Acme" },
    clients: ["Acme", "Globex", "Initech Security"],
    domains: {},
    folders: { Initech: "Initech Security" },
    localOnly: ["Globex"],
    vault: join(dir, "vault"),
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

test("a waiting meeting older than the listed ones is read by id and written", async () => {
  const { config, files, globexNotes } = setup();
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
  const f = fake([], [], { byId: [old], summaries: ["old"] });
  await runOnce(f.deps, config, files);
  expect(onlyNote(globexNotes).name).toBe("2026-10-01 Call.md");
  expect(readState(files.state).pending.old).toBeUndefined();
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

test("a meeting whose client is found is filed in its folder, then handed over", async () => {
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
  const m = meeting("m1", { title: "Initech kickoff" });
  const f = fake([m], ts);
  await runOnce(f.deps, config, files);
  expect(f.filed).toEqual([["m1", "Initech"]]);
  expect(f.sends()).toEqual([
    ["send", "t7", "/meeting:notes m1 Initech Security"],
  ]);
});

test("a local-only meeting is filed in its folder and written", async () => {
  const { config, files, globexNotes } = setup();
  const m = meeting("m2", {
    calendar_event: {
      calendar: "Globex work",
      end: "",
      start: "",
      title: "Standup",
    },
  });
  const f = fake([m], []);
  await runOnce(f.deps, config, files);
  expect(f.filed).toEqual([["m2", "Globex"]]);
  expect(f.sends()).toEqual([]);
  expect(onlyNote(globexNotes).text).toContain('client: "Globex"');
});

test("negative: a meeting already in its folder is not filed again, and a failed filing does not stop the handoff", async () => {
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
  const inFolder = fake([meeting("m1", { folders: ["Acme"] })], ts);
  await runOnce(inFolder.deps, config, files);
  expect(inFolder.filed).toEqual([]);

  const other = setup();
  const failing = fake([meeting("m3", { title: "Acme review" })], ts, {
    fileFails: true,
  });
  await runOnce(failing.deps, other.config, other.files);
  expect(failing.logs.join("\n")).toContain('filing in "Acme" failed');
  expect(failing.sends()).toHaveLength(1);
});

test("negative: clues that disagree send nothing, file nothing, and give both reasons in pending.md", async () => {
  const { config, files } = setup();
  const m = meeting("m4", {
    calendar_event: { calendar: "Acme", end: "", start: "", title: "" },
    folders: ["Globex"],
  });
  const f = fake(
    [m],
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
  expect(f.filed).toEqual([]);
  const pending = readFileSync(files.pending, "utf8");
  expect(pending).toContain('folder "Globex" says Globex');
  expect(pending).toContain('calendar "Acme" says Acme');
});
