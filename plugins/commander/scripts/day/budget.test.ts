import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { budgetLoad, hasBudget, loggedThisWeek, weekStart } from "./budget.ts";
import { withWorkMeetings, writeDay } from "./io.ts";
import {
  type CapacityRow,
  type DayConfig,
  type Item,
  meetingHours,
  order,
  plan,
  setDaysOff,
  usual,
  load as usualLoad,
  WORK_FROM,
  WORK_TO,
} from "./model.ts";

// Wednesday 11 March 2026, in the week that starts on Monday 9 March.
const DAY = "2026-03-11";

const config: DayConfig = {
  timezone: "Europe/London",
  workdayHours: 8,
  clients: {
    acme: {
      name: "Acme",
      weeklyHours: 20,
      rank: 1,
      standingMeetings: [{ name: "Sync", weekdays: [1, 3, 5], hours: 0.5 }],
    },
    globex: { name: "Globex", hoursPerDay: 4, rank: 2 },
    home: { name: "Example Ltd", rank: 3 },
  },
};

const item = (
  id: string,
  clientId: string,
  rest: Partial<Item> = {},
): Item => ({
  id,
  title: id,
  clientId,
  state: "todo",
  businessValue: "medium",
  effort: "M",
  scheduledFor: DAY,
  ...rest,
});

const loadOf = (
  items: Item[],
  rest: Partial<Parameters<typeof budgetLoad>[0]> = {},
) => {
  const ordered = order(items, rest.config ?? config);
  return {
    ordered,
    ...budgetLoad({
      ordered,
      config,
      date: DAY,
      meetingHours: 0,
      logged: {},
      ...rest,
    }),
  };
};

describe("the hours logged this week", () => {
  const row = (weekStart: string, client: string, hours: unknown) => ({
    weekStart,
    client,
    hours,
  });

  it("adds up this week's rows for a client by its id or its name", () => {
    expect(
      loggedThisWeek(
        {
          hoursByClientWeek: [
            row("2026-03-02", "Acme", 20),
            row("2026-03-09", "acme", 4),
            row("2026-03-09", "ACME", 2.5),
            row("2026-03-09", "Initech", 3),
            row("2026-03-09", "Globex", "no"),
            null,
          ],
        },
        config,
        DAY,
      ),
    ).toEqual({ byClient: { acme: 6.5 }, unknown: ["Initech"] });
  });

  it("says when the pack has no such list", () => {
    expect(loggedThisWeek(null, config, DAY)).toBeNull();
    expect(loggedThisWeek({ hoursByClientMonth: [] }, config, DAY)).toBeNull();
  });

  it("starts a week on Monday", () => {
    expect(weekStart("2026-03-09")).toBe("2026-03-09");
    expect(weekStart("2026-03-15")).toBe("2026-03-09");
  });
});

describe("the load against weekly hours", () => {
  it("is used only when a client has weekly hours", () => {
    expect(hasBudget(config)).toBe(true);
    expect(
      hasBudget({ ...config, clients: { globex: { hoursPerDay: 4 } } }),
    ).toBe(false);
  });

  it("shares what is left of the week over the days left", () => {
    const { load } = loadOf([item("a", "acme")], { logged: { acme: 7 } });
    // 20 h less 7 logged, less the sync today and on Friday, over 3 days.
    expect(load.budget!.clients).toEqual([
      {
        clientId: "acme",
        name: "Acme",
        weekly: 20,
        logged: 7,
        meetings: 1,
        left: 12,
        // 4 and 6.67 h ask for more than the 8 h of the day, so both give way.
        today: 3,
        planned: 3,
      },
      {
        clientId: "globex",
        name: "Globex",
        weekly: 20,
        logged: 0,
        meetings: 0,
        left: 20,
        today: 5,
        planned: 0,
      },
    ]);
    expect(load.budget!.capacity).toBe(8);
    expect(load.budget!.other).toBe(0);
    expect(load.ratio).toBe(0.38);
    expect(load.verdict).toBe("room");
  });

  it("keeps the counts in effort points beside the hours", () => {
    const { load } = loadOf([
      item("a", "acme", { effort: "L" }),
      item("b", "globex", { effort: "S" }),
    ]);
    expect(load.planned).toBe(7);
    expect(load.budget!.planned).toBe(7);
    expect(load.capacity).toBe(8);
  });

  it("leaves nothing for a client whose hours are used up", () => {
    const { load, fit, ordered } = loadOf(
      [item("a", "acme"), item("b", "globex"), item("c", "acme")],
      { logged: { acme: 25 } },
    );
    expect(load.budget!.clients[0]).toMatchObject({ left: 0, today: 0 });
    const planned = plan(ordered, load.capacity, DAY, {}, fit);
    const moved = planned.filter((p) => p.moveTo);
    expect(moved.map((p) => p.id).sort()).toEqual(["a", "c"]);
    expect(moved[0]!.why).toBe("Beyond the client's hours left this week.");
  });

  it("starts one task that is larger than the client's share", () => {
    const small = { ...config, clients: { acme: { weeklyHours: 5 } } };
    const { load, fit, ordered } = loadOf(
      [item("a", "acme"), item("b", "acme")],
      { config: small },
    );
    expect(load.budget!.capacity).toBe(1.67);
    const planned = plan(ordered, load.capacity, DAY, {}, fit);
    expect(planned.map((p) => p.moveTo !== null)).toEqual([false, true]);
  });

  it("fills each client's share on its own", () => {
    const one: DayConfig = {
      ...config,
      clients: {
        acme: { weeklyHours: 15 },
        globex: { weeklyHours: 15 },
      },
    };
    const { load, fit, ordered } = loadOf(
      [
        item("a1", "acme"),
        item("a2", "acme"),
        item("a3", "acme"),
        item("g1", "globex"),
      ],
      { config: one },
    );
    // Each has 4 h today, so one medium task each.
    const planned = plan(ordered, load.capacity, DAY, {}, fit);
    expect(planned.filter((p) => !p.moveTo).map((p) => p.id)).toEqual([
      "a1",
      "g1",
    ]);
  });

  it("gives work with no weekly hours the rest of the day", () => {
    const one: DayConfig = {
      ...config,
      clients: { acme: { weeklyHours: 15 }, home: {} },
    };
    const alone = loadOf([item("a", "acme")], { config: one });
    expect(alone.load.budget).toMatchObject({ other: 3, capacity: 5 });
    const both = loadOf([item("a", "acme"), item("h", "home")], {
      config: one,
    });
    expect(both.load.budget).toMatchObject({ other: 3, capacity: 8 });
  });

  it("takes days off and the days after a contract ends from the week", () => {
    const until = {
      ...config,
      clients: { acme: { weeklyHours: 20, until: DAY } },
    };
    expect(loadOf([], { config: until }).load.budget!.clients[0]).toMatchObject(
      { weekly: 12, left: 12 },
    );
    setDaysOff(["2026-03-13"]);
    try {
      expect(
        loadOf([], {
          config: { ...config, clients: { acme: { weeklyHours: 20 } } },
        }).load.budget!.clients[0],
      ).toMatchObject({ weekly: 16, today: 8 });
    } finally {
      setDaysOff([]);
    }
    const ended = {
      ...config,
      clients: { acme: { weeklyHours: 20, until: "2026-03-06" } },
    };
    expect(loadOf([], { config: ended }).load.budget!.clients).toEqual([]);
  });

  it("is overloaded with no number when the day has no hours", () => {
    const { load } = loadOf([item("a", "acme")], { meetingHours: 8 });
    expect(load).toMatchObject({
      verdict: "overloaded",
      ratio: null,
      capacity: 0,
    });
  });

  it("counts an unsized task as a medium one, and takes other hours from the config", () => {
    const work = [item("a", "acme", { effort: null })];
    expect(loadOf(work).load.budget!.planned).toBe(3);
    expect(
      loadOf(work, { config: { ...config, effortHours: { unsized: 1 } } }).load
        .budget!.planned,
    ).toBe(1);
  });

  it("does not count research from an earlier day", () => {
    const { load } = loadOf([
      item("r", "acme", { kind: "research", scheduledFor: "2026-03-10" }),
    ]);
    expect(load.budget!.planned).toBe(0);
    expect(load.verdict).toBe("room");
  });
});

describe("meetings in working hours", () => {
  const meeting = (start: string, end: string) => ({
    start,
    end,
    title: "x",
    calendar: "Acme",
    hours: 0,
  });

  it("compares today with past days over the same hours", () => {
    const root = mkdtempSync(join(tmpdir(), "commander-rows-"));
    const evening = [meeting("18:00", "22:00")];
    const row = (date: string): CapacityRow => ({
      date,
      weekday: 3,
      done: 3,
      valuePoints: 6,
      effortSum: 8,
      hours: 8,
      meetingHours: 4,
    });
    const dates = ["2026-02-18", "2026-02-25", "2026-03-04"];
    for (const date of dates)
      writeDay({ date, wrap: { meetings: evening } } as never, root);
    const rows = withWorkMeetings(dates.map(row), root);
    expect(rows.map((r) => r.workMeetingHours)).toEqual([0, 0, 0]);
    expect(usualLoad(12, usual(rows, 3), 0, 8)).toMatchObject({
      capacity: 8,
      verdict: "overloaded",
    });
    // A row with neither keeps the hours it has.
    expect(withWorkMeetings([row("2026-01-07")], root)[0]).toEqual(
      row("2026-01-07"),
    );
    rmSync(root, { recursive: true });
  });

  it("leaves an evening event out, and cuts one that runs past the end", () => {
    const meetings = [
      meeting("09:00", "10:00"),
      meeting("16:30", "18:00"),
      meeting("18:00", "23:00"),
    ];
    expect(meetingHours(meetings)).toBe(7.5);
    expect(meetingHours(meetings, WORK_FROM, WORK_TO)).toBe(1.5);
  });
});
