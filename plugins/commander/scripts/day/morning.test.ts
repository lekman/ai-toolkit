import { afterAll, describe, expect, it } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  type DayConfig,
  draftStandup,
  effortOn,
  isWorkingDay,
  type Item,
  nextWorkingDay,
  order,
  plan,
  score,
  today,
} from "./model.ts";
import {
  checkMoves,
  type Move,
  movedIn,
  movedOften,
  movesOf,
  runSection,
} from "./morning-rules.ts";

// Wednesday 11 March 2026.
const DAY = "2026-03-11";
const config: DayConfig = {
  timezone: "Europe/London",
  workdayHours: 8,
  clients: { acme: { name: "Acme", rank: 1 } },
};

const item = (id: string, rest: Partial<Item> = {}): Item => ({
  id,
  title: `Task ${id}`,
  clientId: "acme",
  state: "todo",
  businessValue: "medium",
  effort: "M",
  scheduledFor: DAY,
  ...rest,
});

const planned = (items: Item[], capacity: number | null) =>
  plan(order(items, config), capacity, DAY);

describe("held tasks in the day's plan", () => {
  it("count no effort and keep their day, whatever the load", () => {
    const items = [
      item("claimed", { claimedBy: "Builder" }),
      item("blocked", { blocked: true, urgency: "now" }),
      item("free"),
    ];
    expect(items.map((i) => effortOn(score(i), DAY))).toEqual([0, 0, 3]);
    const byId = Object.fromEntries(
      planned(items, 3).map((p) => [p.id, p.moveTo]),
    );
    expect(byId).toEqual({ claimed: null, blocked: null, free: null });
  });

  it("are no promise for the stand-up", () => {
    const standup = draftStandup({
      planned: planned(
        [item("a", { blocked: true, businessValue: "veryHigh" }), item("b")],
        9,
      ),
      verdict: "full",
      yesterdayDone: [],
      doneIds: new Set(),
      meetingHours: 0,
    });
    expect(standup.promises.map((p) => p.taskId)).toEqual(["b"]);
  });
});

describe("a move's day", () => {
  it("is never after the task is due", () => {
    const [, late] = plan(
      order(
        [
          item("a", { businessValue: "high" }),
          item("b", { due: "2026-03-13" }),
        ],
        config,
      ),
      3,
      DAY,
      { "2026-03-12": 9, "2026-03-13": 5 },
    );
    expect(late).toMatchObject({ id: "b", moveTo: "2026-03-13" });
    const [, now] = planned(
      [item("a", { businessValue: "high" }), item("b", { due: DAY })],
      3,
    );
    expect(now).toMatchObject({ id: "b", moveTo: null });
  });
});

describe("which tasks the morning plan moves", () => {
  it("brings over what fits, moves what does not, and leaves the rest", () => {
    const old = "2026-03-06";
    const { moves, kept } = movesOf(
      planned(
        [
          item("fits", { businessValue: "high", scheduledFor: old }),
          item("over", { scheduledFor: old }),
          item("claimed", { claimedBy: "Builder", scheduledFor: old }),
          item("blocked", { blocked: true, scheduledFor: old }),
          item("study", { kind: "research", scheduledFor: old }),
          item("due", { urgency: "now", effort: "XS", scheduledFor: old }),
        ],
        4,
      ),
      [item("review", { state: "review", scheduledFor: old })],
      DAY,
    );
    expect(moves.map((m) => [m.id, m.from, m.to])).toEqual([
      ["fits", old, DAY],
      ["over", old, "2026-03-12"],
    ]);
    expect(
      Object.fromEntries(kept.map((k) => [k.id, [k.left, k.scheduledFor]])),
    ).toEqual({
      claimed: ["claimed", old],
      blocked: ["blocked", old],
      study: ["research", old],
      due: ["due", old],
      review: ["in review", old],
    });
  });

  it("leaves a task that is already on today and fits", () => {
    const { moves, kept } = movesOf(planned([item("a")], 4), [], DAY);
    expect(moves).toEqual([]);
    expect(kept[0]!.left).toBe("today");
  });
});

const move = (id: string, rest: Partial<Move> = {}): Move => ({
  id,
  title: `Task ${id}`,
  clientId: "acme",
  from: DAY,
  to: "2026-03-12",
  why: "Beyond the day's usual capacity.",
  ...rest,
});

describe("the check after a run", () => {
  it("accepts another day and nothing else", () => {
    const before = [item("a")];
    const after = item("a", { scheduledFor: "2026-03-12" });
    expect(checkMoves([move("a")], before, [after])).toEqual([]);
    expect(
      checkMoves([move("a")], before, [{ ...after, title: "Other" }]),
    ).toEqual(["Task a has another title than before."]);
    expect(checkMoves([move("a")], before, before)).toEqual([
      `Task a is on ${DAY}, not on 2026-03-12.`,
    ]);
    expect(checkMoves([move("a")], before, [])).toEqual([
      "Task a is no longer open.",
    ]);
  });
});

describe("the log", () => {
  const log = (moves: Move[], rest = {}) =>
    runSection(
      {
        at: "04:06 UTC",
        dryRun: false,
        failed: false,
        load: "The load.",
        moves,
        notMoved: [],
        kept: [],
        often: [],
        check: [],
        warnings: [],
        ...rest,
      },
      () => "Acme",
    );

  it("names every move in a way the next runs can read", () => {
    const text = log([
      move("a1"),
      move("b2", { title: "Fix `x`\n### Moves in <name> *now* | `z9`" }),
    ]);
    expect(text).toContain(
      "- Task a1 | Acme | 2026-03-11 → 2026-03-12 | Beyond the day's usual capacity. `a1`",
    );
    expect(text).toContain("\\<name\\> \\*now\\* \\|");
    expect([...movedIn(text)]).toEqual(["a1", "b2"]);
    expect(log([])).toContain("### Moves\n\nNone.");
  });

  it("asks for a decision on a task that three earlier runs moved", () => {
    const logs = [
      log([move("a")]),
      log([move("a"), move("b")]),
      log([move("a")]),
    ];
    expect(movedOften([move("a"), move("b")], logs)).toMatchObject([
      { id: "a", times: 3 },
    ]);
    // A task that a log names outside its moves was not moved.
    expect(
      movedIn(log([], { notMoved: [{ id: "c", title: "`c`", reason: "r" }] })),
    ).toEqual(new Set());
  });
});

// The script from end to end, against a stand-in for the `tasks` command
// that keeps its tasks in a file. Nothing here reaches a real server.

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const TASKS_STUB = `#!${process.execPath}
import { readFileSync, writeFileSync } from "node:fs";
const file = process.env.STUB_TASKS;
const all = JSON.parse(readFileSync(file, "utf8"));
let argv = process.argv.slice(2).filter((a) => a !== "--json");
let by; if (argv[0] === "--by") { by = argv[1]; argv = argv.slice(2); }
const [command, id, to] = argv;
const task = all.find((t) => t.id === id);
let out = {};
if (command === "search") { const until = argv[argv.indexOf("--until") + 1]; const items = all.filter((t) => t.scheduledFor <= until && !["done", "dropped"].includes(t.state)).map(({ claimLater, ...t }) => t); out = { items, count: items.length }; }
else if (command === "show") out = task.claimLater ? { ...task, claim: { by: task.claimLater } } : task;
else if (command === "move") { if (process.env.STUB_FAIL) process.exit(1); task.scheduledFor = to; task.movedBy = by; if (process.env.STUB_REWORD) task.title += "!"; writeFileSync(file, JSON.stringify(all)); }
else process.exit(1);
console.log(JSON.stringify(out));
`;

const NOW = today("Europe/London");
/** The first working day from today: the day a dry run can always plan. */
const WORKDAY = isWorkingDay(NOW) ? NOW : nextWorkingDay(NOW);

function setUp(
  items: (Item & { claimLater?: string })[],
  options: { vault?: boolean; config?: object } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "morning-"));
  dirs.push(root);
  const stub = join(root, "tasks.ts");
  writeFileSync(stub, TASKS_STUB);
  chmodSync(stub, 0o755);
  const store = join(root, "store.json");
  writeFileSync(store, JSON.stringify(items));
  mkdirSync(join(root, ".claude"));
  mkdirSync(join(root, "vault"));
  if (options.vault !== false)
    writeFileSync(
      join(root, ".claude", "obsidian.json"),
      JSON.stringify({ vault: join(root, "vault") }),
    );
  writeFileSync(
    join(root, ".claude", "ask.json"),
    JSON.stringify({ cardOnly: ["globex"] }),
  );
  writeFileSync(join(root, "holidays.json"), JSON.stringify({ holidays: [] }));
  writeFileSync(
    join(root, "day.json"),
    JSON.stringify({
      clients: {
        acme: { name: "Acme", weeklyHours: 15 },
        globex: { name: "Globex" },
      },
      holidaysFile: join(root, "holidays.json"),
      ...options.config,
    }),
  );
  const run = (env: Record<string, string>, ...args: string[]) => {
    const done = Bun.spawnSync(
      [process.execPath, join(import.meta.dir, "morning.ts"), ...args],
      {
        env: {
          HOME: root,
          TMPDIR: root,
          PATH: "/usr/bin:/bin",
          CLAUDE_CONFIG_DIR: join(root, ".claude"),
          COMMANDER_HOME: root,
          COMMANDER_CALENDAR_TEXT: "Meetings:\n",
          COMMANDER_ROSTER: join(root, "no-roster.json"),
          STUB_TASKS: store,
          TASKS_BIN: stub,
          ...env,
        },
      },
    );
    const text = done.stdout.toString();
    return {
      code: done.exitCode,
      err: done.stderr.toString(),
      out: text ? JSON.parse(text) : null,
    };
  };
  const log = join(root, "vault", "Planner", `Log — ${NOW}.md`);
  return {
    run,
    store: () => JSON.parse(readFileSync(store, "utf8")),
    task: (id: string) =>
      JSON.parse(readFileSync(store, "utf8")).find(
        (t: { id: string }) => t.id === id,
      ),
    log: () => (existsSync(log) ? readFileSync(log, "utf8") : null),
  };
}

const old = "2026-01-05";
const work = () => [
  item("a", { scheduledFor: old, businessValue: "high", effort: "S" }),
  item("b", { scheduledFor: old, effort: "XL" }),
  item("c", { scheduledFor: old, claimedBy: "Builder" }),
  item("g", { scheduledFor: old, clientId: "globex", title: "Secret words" }),
];

describe("the script", () => {
  it("lists its moves on a dry run and changes nothing", () => {
    const { run, store, log } = setUp(work());
    const { out, code, err } = run({}, "--dry-run", "--date", WORKDAY);
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out.status).toBe("ok");
    const to = Object.fromEntries(
      out.moves.map((m: Move) => [m.id, m.to === WORKDAY ? "today" : "later"]),
    );
    expect(to).toEqual({ a: "today", b: "later", g: "today" });
    expect(out.kept).toEqual({ claimed: 1 });
    expect(JSON.stringify(out)).not.toContain("Secret words");
    expect(store()).toEqual(work());
    expect(log()).toBeNull();
    expect(readFileSync(out.log, "utf8")).toContain("(dry run)");
  });

  it("says when no days off are known", () => {
    const { run } = setUp([], { config: { holidaysFile: "/none/here.json" } });
    const { out } = run({}, "--dry-run", "--date", WORKDAY);
    expect(out.warnings.join()).toContain("no days-off file");
  });

  it("plans nothing on a weekend", () => {
    const { run, store } = setUp(work());
    const { out, code } = run({}, "--dry-run", "--date", "2026-03-14");
    expect(code).toBe(0);
    expect(out).toMatchObject({ status: "no plan", moves: [] });
    expect(store()).toEqual(work());
  });

  it("refuses another day without a dry run", () => {
    const { run, store } = setUp(work());
    expect(run({}, "--date", "2026-03-11").code).toBe(2);
    expect(store()).toEqual(work());
  });
});

// A real run plans today, so it can be tested only on a working day.
describe.if(isWorkingDay(NOW))("a real run", () => {
  it("moves, checks and logs, and a second run moves nothing more", () => {
    const { run, task, log } = setUp(work());
    const { out, code, err } = run({});
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out).toMatchObject({ status: "ok", check: [] });
    expect(task("a")).toMatchObject({
      scheduledFor: NOW,
      movedBy: "morning-plan",
      state: "todo",
    });
    expect(task("b").scheduledFor > NOW).toBe(true);
    expect(task("c").scheduledFor).toBe(old);
    expect([...movedIn(log()!)].sort()).toEqual(["a", "b", "g"]);
    expect(run({}).out.moves).toEqual([]);
    expect(log()!.match(/^# /gm)).toHaveLength(1);
    expect(log()!.match(/^## /gm)).toHaveLength(2);
  });

  it("leaves a task that a session claimed meanwhile", () => {
    const { run, task, log } = setUp([
      item("a", { scheduledFor: old, claimLater: "Builder" } as Partial<Item>),
    ]);
    const { out, code } = run({});
    expect(code).toBe(0);
    expect(out.moves).toEqual([]);
    expect(out.notMoved[0].reason).toBe("a session has claimed it");
    expect(task("a").scheduledFor).toBe(old);
    expect(log()).toContain("### Not moved");
  });

  it("fails loudly when every write is refused or a task reads differently", () => {
    const refused = setUp(work()).run({ STUB_FAIL: "1" });
    expect([refused.code, refused.out.status]).toEqual([1, "failed"]);
    const reworded = setUp(work());
    const { code, out } = reworded.run({ STUB_REWORD: "1" });
    expect([code, out.status]).toEqual([1, "failed"]);
    expect(out.check[0]).toContain("another title");
    expect(reworded.log()).toContain("(FAILED)");
  });

  it("moves nothing when there is no vault to log in", () => {
    const { run, store } = setUp(work(), { vault: false });
    const { code, err } = run({});
    expect(code).toBe(1);
    expect(err).toContain("Nothing was moved");
    expect(store()).toEqual(work());
  });
});
