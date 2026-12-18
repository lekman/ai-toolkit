import {
  afterAll,
  afterEach,
  describe,
  expect,
  it,
  setDefaultTimeout,
} from "bun:test";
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

import { budgetLoad } from "./budget.ts";
import {
  addDays,
  contractedHours,
  type DayConfig,
  draftStandup,
  effortOn,
  isWorkingDay,
  type Item,
  nextWorkingDay,
  order,
  plan,
  score,
  setDaysOff,
  today,
  wrapTarget,
} from "./model.ts";
import {
  changedField,
  checkMove,
  type Move,
  movedIn,
  movedOften,
  moveLine,
  movesOf,
  runEnd,
  runStart,
} from "./morning-rules.ts";

// Wednesday 11 March 2026.
const DAY = "2026-03-11";
const base: DayConfig = {
  timezone: "Europe/London",
  workdayHours: 8,
  clients: { acme: { name: "Acme", rank: 1 } },
};
const config = base;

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

describe("a client's day off", () => {
  afterEach(() => setDaysOff([]));
  const other = (id: string, rest: Partial<Item> = {}) =>
    item(id, { clientId: "globex", ...rest });

  it("is never a day that its work moves to", () => {
    setDaysOff([], { globex: ["2026-03-12", "2026-03-13"] });
    const [, a, b] = planned(
      [item("top", { businessValue: "high" }), item("a"), other("b")],
      3,
    );
    expect([a!.id, a!.moveTo]).toEqual(["a", "2026-03-12"]);
    expect([b!.id, b!.moveTo]).toEqual(["b", "2026-03-16"]);
  });

  it("moves that client's work on, counts none of it, and brings none over", () => {
    setDaysOff([], { globex: [DAY] });
    const items = [
      other("today"),
      other("old", { scheduledFor: "2026-03-06" }),
      other("due", { urgency: "now", due: DAY }),
      other("soon", { due: "2026-03-11", scheduledFor: "2026-03-06" }),
      item("mine"),
    ];
    for (const capacity of [20, null]) {
      const { moves, kept } = movesOf(planned(items, capacity), [], DAY);
      expect(moves.map((m) => [m.id, m.to]).sort()).toEqual([
        ["old", "2026-03-12"],
        ["today", "2026-03-13"],
      ]);
      expect(
        Object.fromEntries(kept.map((k) => [k.id, [k.left, k.scheduledFor]])),
      ).toEqual({
        due: ["due", DAY],
        soon: ["day off", "2026-03-06"],
        mine: ["today", DAY],
      });
    }
    expect(effortOn(score(items[0]!), DAY)).toBe(0);
    expect(effortOn(score(items[2]!), DAY)).toBe(3);
  });

  it("leaves the day's hours to others when its task is due during it", () => {
    setDaysOff([], { globex: [DAY, "2026-03-12", "2026-03-13", "2026-03-16"] });
    const [first, second] = planned(
      [other("b", { businessValue: "high", due: "2026-03-16" }), item("a")],
      3,
    );
    expect([first!.id, first!.moveTo]).toEqual(["b", null]);
    expect([second!.id, second!.moveTo]).toEqual(["a", null]);
  });

  it("is no day the evening wrap moves to", () => {
    setDaysOff([], { globex: ["2026-03-12", "2026-03-13"] });
    expect(wrapTarget(item("a"), DAY)).toBe("2026-03-12");
    expect(wrapTarget(other("b"), DAY)).toBe("2026-03-16");
    expect(wrapTarget(other("c", { due: "2026-03-13" }), DAY)).toBeNull();
    expect(wrapTarget(other("d", { due: "2026-03-16" }), DAY)).toBe(
      "2026-03-16",
    );
    // What is late already moves on, as it does for every client.
    expect(wrapTarget(other("e", { due: DAY }), DAY)).toBe("2026-03-16");
  });

  it("takes its part of the client's week away", () => {
    const rule = { name: "Globex", weeklyHours: 20, hoursPerDay: 4 };
    const hours = (daysOff: string[]) => {
      setDaysOff([], { globex: daysOff });
      const config = { ...base, clients: { globex: rule } };
      const { load } = budgetLoad({
        ordered: order([other("a")], config),
        config,
        date: DAY,
        meetingHours: 0,
        logged: {},
      });
      const [week] = load.budget!.clients;
      return [week!.weekly, week!.today, contractedHours(config, DAY)];
    };
    expect(hours([])).toEqual([20, 6.67, 4]);
    expect(hours(["2026-03-13"])).toEqual([16, 8, 4]);
    expect(hours([DAY])).toEqual([16, 0, 0]);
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

describe("the check after a move", () => {
  it("accepts another day and nothing else", () => {
    const before = item("a");
    const after = item("a", { scheduledFor: "2026-03-12" });
    expect(checkMove(move("a"), before, after)).toEqual([]);
    expect(checkMove(move("a"), before, { ...after, title: "Other" })).toEqual([
      "Task a has another title than before.",
    ]);
    expect(checkMove(move("a"), before, before)).toEqual([
      `Task a is on ${DAY}, not on 2026-03-12.`,
    ]);
  });

  it("sees a task that became research or got a due date", () => {
    expect(changedField(item("a"), item("a", { kind: "research" }))).toBe(
      "kind",
    );
    expect(changedField(item("a"), item("a", { due: DAY }))).toBe("due");
    expect(changedField(item("a", { due: null }), item("a"))).toBeNull();
  });
});

describe("the log", () => {
  const log = (moves: Move[], rest: object = {}) =>
    runStart({ at: "04:06 UTC", dryRun: false, load: "The load." }) +
    moves.map((m) => moveLine(m, "Acme")).join("") +
    runEnd(
      {
        moves,
        notMoved: [],
        kept: [],
        often: [],
        check: [],
        warnings: [],
        failed: false,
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

setDefaultTimeout(30_000);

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
    root,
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
    // "g" has no weekly hours, so its day depends on the weekday. On the last
    // working day of a week the other client's hours left fill today.
    expect({ ...to, g: "moved" }).toEqual({
      a: "today",
      b: "later",
      g: "moved",
    });
    expect(to.g).toBeDefined();
    expect(out.kept).toEqual({ claimed: 1 });
    expect(JSON.stringify(out)).not.toContain("Secret words");
    expect(store()).toEqual(work());
    expect(log()).toBeNull();
    expect(readFileSync(out.log, "utf8")).toContain("(dry run)");
  });

  it("counts the work already on a day beyond a holiday", () => {
    const days = [1, 2, 3].reduce<string[]>(
      (out) => [...out, nextWorkingDay(out.at(-1) ?? addDays(WORKDAY, 14))],
      [],
    );
    const off = { from: addDays(WORKDAY, 1), until: addDays(WORKDAY, 14) };
    const { run, root } = setUp(
      [
        item("a", { scheduledFor: WORKDAY, businessValue: "high" }),
        item("b", { scheduledFor: WORKDAY }),
        item("x", { scheduledFor: days[0], effort: "L" }),
        item("y", { scheduledFor: days[1], effort: "XL" }),
      ],
      { config: { workdayHours: 4 } },
    );
    writeFileSync(
      join(root, "holidays.json"),
      JSON.stringify({ holidays: [off] }),
    );
    const { out } = run({}, "--dry-run", "--date", WORKDAY);
    expect(out.moves.map((m: Move) => [m.id, m.to])).toEqual([["b", days[2]]]);
  });

  it("keeps a client's work off that client's days off", () => {
    const until = addDays(WORKDAY, 20);
    const { run } = setUp(
      [
        item("a", { scheduledFor: old }),
        item("g", { scheduledFor: old, clientId: "globex" }),
        item("h", { scheduledFor: WORKDAY, clientId: "globex", effort: "XL" }),
      ],
      {
        config: {
          clients: {
            acme: { name: "Acme" },
            globex: { name: "Globex", daysOff: [{ from: WORKDAY, until }] },
          },
        },
      },
    );
    const { out, code } = run({}, "--dry-run", "--date", WORKDAY);
    expect(code).toBe(0);
    const to = Object.fromEntries(out.moves.map((m: Move) => [m.id, m.to]));
    expect(to.a).toBe(WORKDAY);
    expect(to.g > until && to.h > until).toBe(true);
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

  it("fails when every write is refused", () => {
    const refused = setUp(work()).run({ STUB_FAIL: "1" });
    expect([refused.code, refused.out.status]).toEqual([1, "failed"]);
  });

  it("fails when a moved task reads differently", () => {
    const reworded = setUp(work());
    const { code, out } = reworded.run({ STUB_REWORD: "1" });
    expect([code, out.status]).toEqual([1, "failed"]);
    expect(out.check[0]).toContain("another title");
    expect(reworded.log()).toContain("FAILED, 3 moves.");
  });

  it("moves nothing when the log cannot be written", () => {
    const { run, store, root } = setUp(work());
    writeFileSync(join(root, "vault", "Planner"), "a file, not a folder");
    const { code, err } = run({});
    expect(code).toBe(1);
    expect(err).not.toBe("");
    expect(store()).toEqual(work());
  });

  it("moves nothing when there is no vault to log in", () => {
    const { run, store } = setUp(work(), { vault: false });
    const { code, err } = run({});
    expect(code).toBe(1);
    expect(err).toContain("Nothing was moved");
    expect(store()).toEqual(work());
  });
});
