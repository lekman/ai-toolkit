import { afterAll, describe, expect, it } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type Gh, type Landed, landedReader } from "./prs-io.ts";
import {
  answered,
  asksFor,
  byAgent,
  decisionNote,
  githubRefs,
  NOTE_MAX,
  type OpenAsk,
  openAsk,
  putOffNote,
  ranSince,
  rollCallText,
  split,
} from "./respond-rules.ts";
import { type Full } from "./waiting-io.ts";

const DAY = "2026-03-12";

/** A to-do that waits on Sam since 10 March. */
const ask = (id: string, title: string, rest: Partial<Full> = {}): Full => ({
  id,
  title,
  clientId: "acme",
  state: "todo",
  summary: "A to-do for Sam, raised by Builder at the end of a reply.",
  blocked: true,
  blockedOn: { since: "2026-03-10", waitingFor: "Sam" },
  createdAt: "2026-03-10T09:00:00Z",
  scheduledFor: DAY,
  history: [{ by: "Builder" }],
  ...rest,
});

const merged = (at: string): Landed => ({ kind: "pull request", at });
const nothing = () => null;

describe("asks the evidence answers", () => {
  it("closes an ask whose pull request merged since it began", () => {
    const landed = (ref: string) =>
      ref === "acme/app#41" ? merged("2026-03-11T10:00:00Z") : null;
    expect(
      answered([ask("a", "Merge acme/app#41 when green")], "sam", landed),
    ).toEqual([
      {
        id: "a",
        title: "Merge acme/app#41 when green",
        clientId: "acme",
        action: "done",
        note: "Decision: acme/app#41 was merged on 2026-03-11.",
      },
    ]);
    expect(
      answered(
        [ask("b", "Approve the change", { pullRequests: ["Acme/App#41"] })],
        "Sam",
        landed,
      ),
    ).toHaveLength(1);
  });

  it("closes an ask whose issue closed", () => {
    const [closed] = answered(
      [ask("a", "Answer https://github.com/acme/app/issues/7")],
      "Sam",
      () => ({ kind: "issue", at: "2026-03-12T08:00:00Z" }),
    );
    expect(closed!.note).toBe("Decision: acme/app#7 was closed on 2026-03-12.");
  });

  it("leaves an ask open when the merge does not answer it", () => {
    const early = () => merged("2026-03-09T10:00:00Z");
    const now = () => merged("2026-03-11T10:00:00Z");
    // It merged before the ask was raised.
    expect(answered([ask("a", "Look at acme/app#41")], "Sam", early)).toEqual(
      [],
    );
    // The ask is about a step after the merge.
    for (const title of [
      "Deploy acme/app#41 to production",
      "Confirm the totals from acme/app#41",
      "After acme/app#41, switch the flag on",
    ])
      expect(answered([ask("a", title)], "Sam", now)).toEqual([]);
    // One of two is still open.
    expect(
      answered([ask("a", "Merge acme/app#41 and acme/app#42")], "Sam", (ref) =>
        ref.endsWith("41") ? now() : null,
      ),
    ).toEqual([]);
    // A short name says no repository, so nothing can look it up.
    expect(
      answered(
        [ask("a", "Merge #41")],
        "Sam",
        landedReader([], () => null),
      ),
    ).toEqual([]);
  });

  it("looks past a word that only describes the pull request", () => {
    const now = () => merged("2026-03-11T10:00:00Z");
    expect(
      answered(
        [ask("a", "Merge acme/app#41, which is the release pull request")],
        "Sam",
        now,
      ),
    ).toHaveLength(1);
    for (const title of [
      "Merge acme/app#41, then tell the team",
      "Merge acme/app#41 and deploy it",
      "Merge acme/app#41; deploy it to production",
      "Merge acme/app#41, deploy it to production",
      "Merge acme/app#41. Please tell the team",
    ])
      expect(answered([ask("a", title)], "Sam", now)).toEqual([]);
  });

  it("does not take another repository's name for a short one", () => {
    const task = ask("a", "Merge app#41 and acme/otherapp#41");
    expect(githubRefs(task).sort()).toEqual(["acme/otherapp#41", "app#41"]);
    expect(
      answered([task], "Sam", (ref) =>
        ref === "acme/otherapp#41" ? merged("2026-03-11T10:00:00Z") : null,
      ),
    ).toEqual([]);
  });

  it("finds the owner of a repository that only one known name fits", () => {
    const task = ask("a", "Merge app#41");
    expect(githubRefs(task, ["Acme/App", "acme/infra"])).toEqual([
      "acme/app#41",
    ]);
    expect(githubRefs(task, ["acme/app", "globex/app"])).toEqual(["app#41"]);
    expect(githubRefs(task)).toEqual(["app#41"]);
  });

  it("reads a short name beside the full one as the same pull request", () => {
    expect(
      githubRefs(ask("a", "Merge #41", { pullRequests: ["acme/app#41"] })),
    ).toEqual(["acme/app#41"]);
  });

  it("closes an ask with a decision logged since it began", () => {
    const log = [
      { note: "Decision: use the west region", at: "2026-03-11T09:00:00Z" },
      { note: "started on it", at: "2026-03-11T10:00:00Z" },
    ];
    expect(
      answered([ask("a", "Which region?", { log })], "Sam", nothing)[0],
    ).toMatchObject({
      action: "done",
      note: "Decision: use the west region",
    });
    // Work that waited goes on, so only its block goes.
    expect(
      answered(
        [ask("a", "Move the data", { log, summary: "Copy it over." })],
        "Sam",
        nothing,
      )[0]!.action,
    ).toBe("unblock");
  });

  it("keeps an ask whose decision is older than it, or only puts it off", () => {
    const entry = (note: string, at: string) => [{ note, at }];
    for (const log of [
      entry("Decision: use the west region", "2026-03-01T09:00:00Z"),
      entry("Decision: moved to Thursday", "2026-03-11T09:00:00Z"),
      entry("Decision: wait for the audit", "2026-03-11T09:00:00Z"),
      entry(
        "Decision: waits on Robin until he is back",
        "2026-03-11T09:00:00Z",
      ),
      entry("Decision: move it to 16 Mar", "2026-03-11T09:00:00Z"),
      entry(
        putOffNote("2026-03-12", "the west region"),
        "2026-03-11T09:00:00Z",
      ),
    ])
      expect(
        answered([ask("a", "Which region?", { log })], "Sam", nothing),
      ).toEqual([]);
  });

  it("takes a choice to keep or move something as an answer", () => {
    for (const note of [
      "Decision: keep the west region",
      "Decision: move the data to the west region",
    ])
      expect(
        answered(
          [
            ask("a", "Which region?", {
              log: [{ note, at: "2026-03-11T09:00:00Z" }],
            }),
          ],
          "Sam",
          nothing,
        ),
      ).toHaveLength(1);
  });

  it("drops a later copy of the same text and names its agent on the first", () => {
    const first = ask("a", "Choose the report format");
    const copy = ask("b", "Choose the report format.", {
      createdAt: "2026-03-11T09:00:00Z",
      history: [{ by: "Reporter" }],
    });
    expect(answered([copy, first], "Sam", nothing)).toEqual([
      {
        id: "b",
        title: "Choose the report format.",
        clientId: "acme",
        action: "dropped",
        note: "Decision: same ask as a, which stays open.",
        keep: { id: "a", notes: ["Also raised by Reporter."] },
      },
    ]);
  });

  it("drops a long text filed under two clients, with one word more", () => {
    const text =
      "Grant the reporting app read access to the shared calendar of every team";
    const first = ask("a", text);
    const copy = (words: string) =>
      ask("b", words, {
        clientId: "globex",
        createdAt: "2026-03-11T09:00:00Z",
      });
    expect(answered([first, copy(`${text} today`)], "Sam", nothing)).toEqual([
      expect.objectContaining({ id: "b", action: "dropped" }),
    ]);
    // One word that differs makes another ask, and so does a word that turns it round.
    for (const other of [
      text.replace("read", "write"),
      text.replace("Grant", "Do not grant"),
      `Never ${text}`,
      `${text} 2027`,
    ])
      expect(answered([first, copy(other)], "Sam", nothing)).toEqual([]);
  });

  it("keeps asks apart by their amounts and by the order of their words", () => {
    const pair = (a: string, b: string) =>
      answered(
        [ask("a", a), ask("b", b, { createdAt: "2026-03-11T09:00:00Z" })],
        "Sam",
        nothing,
      );
    expect(pair("Approve payment of $500", "Approve payment of €500")).toEqual(
      [],
    );
    expect(pair("Move west to east", "Move east to west")).toEqual([]);
    expect(
      pair("Approve payment of $500", "approve payment of $500."),
    ).toHaveLength(1);
  });

  it("never drops alike words, another client's ask or a task in progress", () => {
    const first = ask("a", "Choose the report format");
    const later = { createdAt: "2026-03-11T09:00:00Z" };
    for (const other of [
      ask("b", "Choose the report colour", later),
      ask("b", "Choose the report format", { ...later, clientId: "globex" }),
      ask("b", "Choose the report format", { ...later, state: "doing" }),
      ask("b", "Choose the report format", { ...later, claimedBy: "Builder" }),
    ])
      expect(answered([first, other], "Sam", nothing)).toEqual([]);
  });

  it("leaves out a task that waits on somebody else", () => {
    const log = [{ note: "Decision: yes", at: "2026-03-11T09:00:00Z" }];
    expect(
      answered(
        [
          ask("a", "x", {
            log,
            blockedOn: { since: "2026-03-10", waitingFor: "Robin" },
          }),
        ],
        "Sam",
        nothing,
      ),
    ).toEqual([]);
  });
});

describe("a decision note", () => {
  it("says who answered, and fits what the database takes", () => {
    expect(decisionNote("yes, go", "Builder")).toBe(
      "Decision: yes, go (says Builder)",
    );
    const long = decisionNote("word ".repeat(80), "Builder");
    expect(long.length).toBeLessThanOrEqual(NOTE_MAX);
    expect(long).toEndWith("… (says Builder)");
  });
});

describe("what landed on GitHub", () => {
  const reader = (answers: Record<string, unknown>) => {
    const asked: string[] = [];
    const gh: Gh = (args) => {
      asked.push(args.join(" "));
      const found = answers[args[1]!];
      return found ? JSON.stringify(found) : null;
    };
    return { read: landedReader([], gh, null), asked };
  };

  it("tells a merge from a close, and asks once for each", () => {
    const { read, asked } = reader({
      "repos/acme/app/issues/1": {
        number: 1,
        closed_at: "2026-03-11T00:00:00Z",
        pull_request: { merged_at: "2026-03-11T00:00:00Z" },
      },
      "repos/acme/app/issues/2": {
        number: 2,
        closed_at: "2026-03-11T00:00:00Z",
        pull_request: { merged_at: null },
      },
      "repos/acme/app/issues/3": {
        number: 3,
        closed_at: "2026-03-11T00:00:00Z",
      },
      "repos/acme/app/issues/4": { message: "Not Found" },
    });
    expect(read("acme/app#1")?.kind).toBe("pull request");
    expect(read("acme/app#1")?.kind).toBe("pull request");
    expect(read("acme/app#2")).toBeNull();
    expect(read("acme/app#3")?.kind).toBe("issue");
    expect(read("acme/app#4")).toBeNull();
    expect(read("app#5")).toBeNull();
    expect(asked).toHaveLength(4);
  });
});

const open = (id: string, rest: Partial<OpenAsk> = {}): OpenAsk => ({
  ids: [id],
  title: `Ask ${id}`,
  clientIds: ["acme"],
  client: "Acme",
  since: "2026-03-10",
  raisedBy: ["Builder"],
  blocking: false,
  money: false,
  ...rest,
});

describe("the questions", () => {
  it("puts what blocks first, then money and deadlines, then the oldest, four at a time", () => {
    const { questions } = split(
      [
        open("new", { since: "2026-03-11" }),
        open("old", { since: "2026-03-01" }),
        open("far", { due: "2026-06-01", since: "2026-03-02" }),
        open("due", { due: "2026-03-14", since: "2026-03-11" }),
        open("money", { money: true }),
        open("blocks", { blocking: true, since: "2026-03-12" }),
      ],
      DAY,
      () => false,
    );
    expect(questions.map((q) => q.map((a) => a.ids[0]!))).toEqual([
      ["blocks", "money", "due", "old"],
      ["far", "new"],
    ]);
  });

  it("lists acts apart, and a card-only client's asks by their ids alone", () => {
    const found = split(
      [
        open("act", { ask: "Sign the form (identity: only you can sign)" }),
        open("secret", { clientIds: ["globex"], client: "Globex" }),
      ],
      DAY,
      (id) => id === "globex",
    );
    expect(found.questions).toEqual([]);
    expect(found.toDo.map((a) => a.ids[0]!)).toEqual(["act"]);
    expect(found.cardOnly).toEqual([
      {
        ids: ["secret"],
        client: "Globex",
        since: "2026-03-10",
        blocking: false,
      },
    ]);
  });

  it("reads the whole ask, the money and the due date from the tasks", () => {
    const row = {
      ids: ["a"],
      title: "Pay the…",
      clientIds: ["acme"],
      since: "2026-03-10",
      raisedBy: ["Builder"],
      blocking: false,
      status: "open" as const,
    };
    expect(
      openAsk(
        row,
        [
          ask("a", "Pay the…", {
            summary:
              "A to-do for Sam, raised by Builder at the end of a reply. In full: Pay the hosting bill",
            due: "2026-03-13",
          }),
        ],
        () => "Acme",
      ),
    ).toMatchObject({
      ask: "Pay the hosting bill",
      client: "Acme",
      money: true,
      due: "2026-03-13",
    });
  });
});

describe("the roll call", () => {
  it("sends each agent its own asks, and none to the commander", () => {
    const both = open("a", { raisedBy: ["Builder", "Commander"] });
    const one = open("b", { raisedBy: ["Reporter"] });
    const found = byAgent([both, one], ["commander"]);
    expect([...found.keys()]).toEqual(["Builder", "Reporter"]);
    expect(found.get("Builder")).toEqual([both]);
  });

  it("names the asks and how to reply, with no words from a card-only client", () => {
    const text = rollCallText({
      asks: [open("a"), open("b", { clientIds: ["globex"] })],
      operator: "Sam",
      commander: "Commander",
      address: "server/t1",
      date: DAY,
      isCardOnly: (id) => id === "globex",
    });
    expect(text).toContain("RESPOND-0312 from Commander");
    expect(text).toContain("1. Ask a (task a)");
    expect(text).toContain("2. (task b)");
    expect(text).not.toContain("Ask b");
    expect(text).toContain('hc send server/t1 "RESPOND-0312 NONE"');
  });
});

describe("running twice", () => {
  it("knows a run since the brief from one before it", () => {
    const brief = "2026-03-12 07:15 UTC";
    expect(ranSince(undefined, brief)).toBe(false);
    expect(ranSince("2026-03-12 07:10 UTC", brief)).toBe(false);
    expect(ranSince("2026-03-12 08:00 UTC", brief)).toBe(true);
  });
});

// The script from end to end, against a stand-in for the `tasks` command
// that keeps its tasks in a file. Nothing here reaches a real server, GitHub
// or a terminal.

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const TASKS_STUB = `#!${process.execPath}
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const file = process.env.STUB_TASKS;
const all = JSON.parse(readFileSync(file, "utf8"));
let argv = process.argv.slice(2).filter((a) => a !== "--json");
if (argv[0] === "--by") argv = argv.slice(2);
const [command, ...rest] = argv;
const value = (name) => { const i = rest.indexOf(name); return i < 0 ? undefined : rest[i + 1]; };
if (process.env.STUB_FAIL && command !== "show" && rest.includes(process.env.STUB_FAIL)) process.exit(1);
const save = () => { writeFileSync(file, JSON.stringify(all)); appendFileSync(file + ".log", argv.join(" ") + "\\n"); };
const note = (task, text) => { if (text) (task.log ??= []).push({ note: text, by: "x", at: new Date().toISOString() }); };
let out = {};
if (command === "clients") out = [{ id: "acme" }, { id: "globex" }, { id: "initech" }];
else if (command === "search") { const items = all.filter((t) => t.clientId === value("--client") && !["done", "dropped"].includes(t.state)); out = { items, count: items.length }; }
else if (command === "show") out = all.find((t) => t.id === rest[0]);
else if (command === "report") out = { clients: [] };
else if (command === "log") { note(all.find((t) => t.id === rest[0]), rest[1]); save(); }
else if (command === "move") { all.find((t) => t.id === rest[0]).scheduledFor = rest[1]; save(); }
else {
  const task = all.find((t) => t.id === (command === "state" ? rest.at(-2) : rest.at(-1)));
  note(task, value("--note"));
  if (command === "unblock") { task.blocked = false; delete task.blockedOn; }
  else task.state = command === "state" ? rest.at(-1) : "done";
  save();
}
console.log(JSON.stringify(out));
`;

function setUp(tasks: Full[], config: object = {}) {
  const root = mkdtempSync(join(tmpdir(), "respond-"));
  dirs.push(root);
  const stub = join(root, "tasks.ts");
  writeFileSync(stub, TASKS_STUB);
  chmodSync(stub, 0o755);
  const store = join(root, "store.json");
  writeFileSync(store, JSON.stringify(tasks));
  mkdirSync(join(root, "days"));
  writeFileSync(
    join(root, "day.json"),
    JSON.stringify({
      operator: "Sam",
      clients: { acme: { name: "Acme" }, globex: { name: "Globex" } },
      skipClients: ["initech"],
      holidaysFile: join(root, "none.json"),
      ...config,
    }),
  );
  const claude = join(root, "claude");
  mkdirSync(claude);
  writeFileSync(
    join(claude, "ask.json"),
    JSON.stringify({ cardOnly: ["globex"] }),
  );
  const dayFile = join(root, "days", `${DAY}.json`);
  writeFileSync(
    dayFile,
    JSON.stringify({
      date: DAY,
      brief: {
        generatedAt: `${DAY} 07:15 UTC`,
        load: {
          verdict: "overloaded",
          planned: 6,
          capacity: 3,
          ratio: 2,
          reason: "r",
        },
        usual: null,
        planned: tasks
          .filter((t) => !t.blocked)
          .map((t, i) => ({
            ...t,
            position: i + 1,
            value: 2,
            effortSize: 3,
            ratio: 1,
            base: "normal",
            sized: true,
            moveTo: "2026-03-13",
            why: "w",
          })),
        clients: [],
        meetings: [],
        meetingHours: 0,
        caughtUp: [],
        warnings: [],
        notes: [],
      },
    }),
  );
  const start = (env: Record<string, string>, args: string[]) => {
    const done = Bun.spawnSync(
      [
        process.execPath,
        join(import.meta.dir, "respond.ts"),
        ...args,
        "--date",
        DAY,
        "--no-share",
      ],
      {
        env: {
          HOME: root,
          PATH: "/usr/bin:/bin",
          CLAUDE_CONFIG_DIR: claude,
          COMMANDER_HOME: root,
          COMMANDER_PRS: "off",
          COMMANDER_ROSTER: join(root, "no-roster.json"),
          STUB_TASKS: store,
          TASKS_BIN: stub,
          ...env,
        },
      },
    );
    return {
      code: done.exitCode,
      err: done.stderr.toString(),
      out: /^\s*[[{]/.test(done.stdout.toString())
        ? JSON.parse(done.stdout.toString())
        : null,
    };
  };
  const run = Object.assign((...args: string[]) => start({}, args), {
    with: (env: Record<string, string>) => start(env, []),
  });
  const read = () => JSON.parse(readFileSync(store, "utf8")) as Full[];
  return {
    run,
    task: (id: string) => read().find((t) => t.id === id)!,
    day: () => JSON.parse(readFileSync(dayFile, "utf8")),
  };
}

const morning = () => [
  ask("a", "Choose the report format"),
  ask("b", "Choose the report format", {
    createdAt: "2026-03-11T09:00:00Z",
    history: [{ by: "Reporter" }],
  }),
  ask("c", "Which region?", {
    log: [{ note: "Decision: west", at: "2026-03-11T09:00:00Z" }],
  }),
  ask("d", "Name the Globex owner", { clientId: "globex" }),
  ask("e", "Not looked after here", { clientId: "initech" }),
  ask("f", "Come back to this", { scheduledFor: "2026-03-20" }),
  ask("w", "Write the guide", { blocked: false, blockedOn: null }),
];

describe("the asks an answer is for", () => {
  const HANDOFF =
    "A to-do for Sam, raised by Builder at the end of a reply. Handoff: H-0310-2.";
  const open = [
    ask("a", "Choose the report format", { summary: HANDOFF }),
    ask("b", "Rotate the key", { history: [{ by: "Reporter" }] }),
    ask("c", "Name the owner", {
      history: [{ by: "Reporter" }],
      log: [{ note: "Also raised by Builder (handoff H-0310-2, H-0311-1)." }],
    }),
    ask("w", "Build the export", { summary: "Work that waits on Sam." }),
  ];
  const found = (key: string) => asksFor(open, key, "Sam").map((t) => t.id);

  it("finds to-dos by the handoff id they carry", () => {
    expect(found("H-0310-2")).toEqual(["a", "c"]);
    expect(found("h-0311-1")).toEqual(["c"]);
    expect(found("H-0310-22")).toEqual([]);
  });

  it("finds to-dos by a session that raised them", () => {
    expect(found("reporter")).toEqual(["b", "c"]);
    expect(found("Builder")).toEqual(["a", "c"]);
  });

  it("finds any ask by its task id, and work that waits only by its id", () => {
    expect(found("w")).toEqual(["w"]);
    expect(found("Nobody")).toEqual([]);
  });
});

describe("the script", () => {
  it("closes the asks of a handoff with the answer as the note", () => {
    const carried = (id: string, title: string, handoff: string) =>
      ask(id, title, {
        summary: `A to-do for Sam, raised by Builder at the end of a reply. Handoff: ${handoff}.`,
      });
    const { run, task } = setUp([
      carried("a", "Choose the report format", "H-0310-2"),
      carried("b", "Rotate the key", "H-0310-3"),
      carried("c", "Name the owner", "H-0310-3"),
    ]);
    const listed = run("answered", "--for", "H-0310-2");
    expect(listed.out.matches.map((m: { id: string }) => m.id)).toEqual(["a"]);
    expect(listed.out.closed).toEqual([]);
    expect(task("a").state).toBe("todo");

    const dry = run(
      "answered",
      "--for",
      "H-0310-2",
      "--answer",
      "a table",
      "--dry-run",
    );
    expect(dry.out.closed).toEqual([{ id: "a", result: "dry run" }]);
    expect(task("a").state).toBe("todo");

    const one = run("answered", "--for", "H-0310-2", "--answer", "a table");
    expect(one.out.closed).toEqual([{ id: "a", result: "done" }]);
    expect(task("a").state).toBe("done");
    expect(task("a").log!.at(-1)!.note).toBe("Decision: a table");

    // Two asks carry the handoff, so nothing is written until one is named.
    expect(run("answered", "--for", "H-0310-3", "--answer", "x").code).toBe(3);
    expect(task("b").state).toBe("todo");
    expect(task("c").state).toBe("todo");
    const named = run(
      "answered",
      "--for",
      "H-0310-3",
      "--answer",
      "rotated",
      "--id",
      "b",
    );
    expect(named.out.closed).toEqual([{ id: "b", result: "done" }]);
    expect(task("c").state).toBe("todo");
    const all = run(
      "answered",
      "--for",
      "Builder",
      "--answer",
      "DONE",
      "--all",
    );
    expect(all.out.closed).toEqual([{ id: "c", result: "done" }]);
    // Six runs of the script, each with several calls to the tasks command.
  }, 30_000);

  it("fails and lists the open asks when an answer closes nothing", () => {
    const { run, task } = setUp([
      ask("a", "Choose the report format", {
        summary:
          "A to-do for Sam, raised by Builder at the end of a reply. Handoff: H-0310-2.",
      }),
    ]);
    const none = run("answered", "--for", "Reviewer", "--answer", "yes");
    expect(none.code).toBe(4);
    expect(none.out.closed).toEqual([]);
    expect(none.out.open).toEqual([
      expect.objectContaining({ id: "a", handoffs: ["H-0310-2"] }),
    ]);
    expect(none.err).toContain('no open ask matches "Reviewer"');
    // A card-only client's ask is listed by its id, without its text.
    const card = setUp([
      ask("g", "Name the Globex owner", { clientId: "globex" }),
    ]);
    const hidden = card.run("answered", "--for", "Reviewer", "--answer", "yes");
    expect(hidden.code).toBe(4);
    expect(hidden.out.open).toEqual([
      expect.objectContaining({
        id: "g",
        title: "(card-only client: see the task)",
      }),
    ]);
    expect(task("a").state).toBe("todo");
    // Only an answer that closes nothing fails; a listing does not.
    expect(run("answered", "--for", "Reviewer").code).toBe(0);
    expect(run("answered", "--for", "H-0310-2", "--answer", "a").code).toBe(0);
  }, 30_000);

  it("closes what is answered, then lists the rest once", () => {
    const { run, task, day } = setUp(morning());
    const { out, err, code } = run();
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out.ranBefore).toBeNull();
    expect(out.summary).toMatchObject({
      open: 4,
      closed: 2,
      left: 2,
      proposedMoves: 1,
    });
    expect(task("b").state).toBe("dropped");
    expect(task("c").state).toBe("done");
    expect(task("a").log!.map((e) => e.note)).toEqual([
      "Also raised by Reporter.",
    ]);
    expect(out.questions.flat().map((q: OpenAsk) => q.ids)).toEqual([["a"]]);
    expect(out.cardOnly.map((q: OpenAsk) => q.ids)).toEqual([["d"]]);
    expect(JSON.stringify(out)).not.toContain("Name the Globex owner");
    expect(task("e").state).toBe("todo");
    expect(out.rollCall.map((r: { agent: string }) => r.agent).sort()).toEqual([
      "Builder",
      "Reporter",
    ]);
    expect(day().respond.lastRun >= day().brief.generatedAt).toBe(true);

    const second = run();
    expect(second.out.ranBefore).not.toBeNull();
    expect(second.out.closed).toEqual([]);
    expect(second.out.rollCall).toEqual([]);
    expect(second.out.questions.flat()).toHaveLength(1);
  });

  it("tries a close that failed again, and calls the roll once", () => {
    const { run, task, day } = setUp(morning());
    const first = run.with({ STUB_FAIL: "c" });
    expect(first.out.closed.map((c: { id: string }) => c.id)).toEqual(["b"]);
    expect(first.out.warnings[0]).toContain("Task c could not be closed");
    expect(day().respond.failed).toEqual(["c"]);
    const second = run();
    expect(second.out.closed.map((c: { id: string }) => c.id)).toEqual(["c"]);
    expect(second.out.rollCall).toEqual([]);
    expect(task("c").state).toBe("done");
    expect(day().respond.failed).toBeUndefined();
  });

  it("keeps a copy open when its agent could not be noted on the first", () => {
    const { run, task } = setUp(morning());
    run.with({ STUB_FAIL: "a" });
    expect(task("b").state).toBe("todo");
    expect(run().out.closed.map((c: { id: string }) => c.id)).toEqual(["b"]);
    expect(task("b").state).toBe("dropped");
  });

  it("changes nothing on a dry run", () => {
    const { run, task, day } = setUp(morning());
    const { out } = run("--dry-run");
    expect(out.closed).toHaveLength(2);
    expect(out.rollCall[0].sent).toBe("dry run");
    expect(task("b").state).toBe("todo");
    expect(task("c").state).toBe("todo");
    expect(day().respond).toBeUndefined();
  });

  it("writes an answer, and only from an agent that raised the ask", () => {
    const { run, task } = setUp([
      ...morning(),
      ask("g", "Build the export", { summary: "The whole of it." }),
    ]);
    const say = (id: string, ...rest: string[]) =>
      run("close", "--id", id, "--decision", "a table", ...rest).out[0].result;
    expect(say("a", "--from", "Reporter")).toStartWith("refused");
    expect(task("a").state).toBe("todo");
    expect(say("a", "--from", "Builder")).toBe("done");
    expect(task("a").log!.at(-1)!.note).toBe(
      "Decision: a table (says Builder)",
    );
    expect(say("a")).toBe("not waiting");
    expect(say("g")).toBe("unblock");
    expect(task("g")).toMatchObject({ state: "todo", blocked: false });
    expect(say("d", "--to", "2026-03-16")).toBe("moved to 2026-03-16");
    expect(task("d").scheduledFor).toBe("2026-03-16");
  });

  it("carries out the moves, except those kept", () => {
    const { run, task } = setUp([
      ask("w", "Write the guide", { blocked: false }),
      ask("x", "Draw the plan", { blocked: false }),
    ]);
    expect(run("move", "--keep", "x").out).toEqual([
      { id: "w", result: "moved to 2026-03-13" },
      { id: "x", result: "kept" },
    ]);
    expect(task("w").scheduledFor).toBe("2026-03-13");
    expect(task("x").scheduledFor).toBe(DAY);
  });

  it("refuses a day with no brief and an answer with no words", () => {
    const { run } = setUp([]);
    const early = run("--date", "2026-03-11");
    expect(early.code).toBe(2);
    expect(early.err).toContain("Run the brief first");
    expect(run("close", "--id", "a").code).toBe(2);
    expect(
      run("close", "--id", "a", "--decision", "x", "--as", "gone").code,
    ).toBe(2);
  });
});
