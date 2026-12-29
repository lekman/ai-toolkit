import { afterEach, describe, expect, it } from "bun:test";

import { PRIORITY_MATRIX as SCHEMA_MATRIX } from "../../../../packages/dashboard-schema/src/priority.ts";
import {
  type CapacityRow,
  clientLoad,
  contractedHours,
  type DayConfig,
  daysOffLine,
  draftStandup,
  effortOn,
  isDayOff,
  isWorkingDay,
  type Item,
  load,
  meetingHours,
  nextDaysOff,
  nextWorkingDay,
  order,
  parseMeetings,
  plan,
  PRIORITY_MATRIX,
  promiseKept,
  rollsForward,
  score,
  setDaysOff,
  usual,
  weekday,
  workingDaysBetween,
} from "./model.ts";

const config: DayConfig = {
  timezone: "Europe/London",
  workdayHours: 8,
  clients: {
    acme: { name: "Acme", hoursPerDay: 4, rank: 1 },
    globex: { name: "Globex", hoursPerDay: 8, until: "2026-12-16", rank: 2 },
    home: { name: "Home", rank: 3 },
  },
};

const item = (id: string, more: Partial<Item> = {}): Item => ({
  id,
  title: id,
  clientId: "acme",
  state: "todo",
  ...more,
});

const row = (
  date: string,
  effortSum: number,
  more: Partial<CapacityRow> = {},
): CapacityRow => ({
  date,
  weekday: weekday(date),
  done: 5,
  valuePoints: 10,
  effortSum,
  hours: 8,
  meetingHours: 0,
  ...more,
});

describe("scoring and order", () => {
  it("keeps the same matrix as dashboard-schema", () => {
    expect(PRIORITY_MATRIX).toEqual(SCHEMA_MATRIX);
  });

  it("uses the server's priority when it sent one, and the matrix when not", () => {
    expect(
      score(item("a", { businessValue: "low", effort: "XS", priority: "high" }))
        .base,
    ).toBe("high");
    expect(score(item("b", { businessValue: "high", effort: "XS" })).base).toBe(
      "high",
    );
    expect(score(item("c")).base).toBe("normal");
    expect(score(item("c")).sized).toBe(false);
  });

  it("puts quick, valuable work first inside a priority", () => {
    const ordered = order(
      [
        item("slow", {
          businessValue: "veryHigh",
          effort: "L",
          priority: "high",
        }),
        item("quick", {
          businessValue: "high",
          effort: "XS",
          priority: "high",
        }),
        item("low", { businessValue: "low", effort: "XS", priority: "low" }),
      ],
      config,
    );
    expect(ordered.map((i) => i.id)).toEqual(["quick", "slow", "low"]);
  });

  it("puts what is due now before the rest of its priority, then the client's rank", () => {
    const same = { businessValue: "medium", effort: "M" } as const;
    const ordered = order(
      [
        item("globex", { ...same, clientId: "globex" }),
        item("acme", { ...same }),
        item("due", { ...same, clientId: "home", urgency: "now" }),
      ],
      config,
    );
    expect(ordered.map((i) => i.id)).toEqual(["due", "acme", "globex"]);
  });
});

describe("days", () => {
  it("skips the weekend", () => {
    expect(weekday("2026-12-04")).toBe(5);
    expect(nextWorkingDay("2026-12-04")).toBe("2026-12-07");
    expect(workingDaysBetween("2026-12-03", "2026-12-08")).toEqual([
      "2026-12-04",
      "2026-12-07",
      "2026-12-08",
    ]);
  });
});

describe("days off", () => {
  // The operator's Christmas: 21 to 25 Dec, 28 Dec to 1 Jan, 4 and 5 Jan.
  const christmas = [
    "2026-12-21",
    "2026-12-22",
    "2026-12-23",
    "2026-12-24",
    "2026-12-25",
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-04",
    "2027-01-05",
  ];
  afterEach(() => setDaysOff([]));

  it("is no working day, and the next working day skips it", () => {
    setDaysOff(christmas);
    expect(isDayOff("2026-12-21")).toBe(true);
    expect(isWorkingDay("2026-12-21")).toBe(false);
    expect(isWorkingDay("2026-12-18")).toBe(true);
    expect(nextWorkingDay("2026-12-18")).toBe("2027-01-06");
    expect(workingDaysBetween("2026-12-17", "2027-01-07")).toEqual([
      "2026-12-18",
      "2027-01-06",
      "2027-01-07",
    ]);
  });

  it("has no contracted hours", () => {
    setDaysOff(["2026-12-04"]);
    expect(contractedHours(config, "2026-12-04")).toBe(0);
    expect(contractedHours(config, "2026-12-03")).toBe(12);
  });

  it("gets no proposed move", () => {
    setDaysOff(["2026-12-07", "2026-12-08"]);
    const ordered = order(
      [
        item("a", { businessValue: "high", effort: "S", priority: "high" }),
        item("b", { businessValue: "high", effort: "L", priority: "high" }),
      ],
      config,
    );
    const moves = plan(ordered, 1, "2026-12-04").map((p) => p.moveTo);
    expect(moves.filter(Boolean)).toEqual(["2026-12-09"]);
  });

  it("finds the next block, joined across weekends", () => {
    setDaysOff(christmas);
    expect(nextDaysOff("2026-12-15")).toEqual({
      from: "2026-12-21",
      until: "2027-01-05",
      back: "2027-01-06",
    });
    expect(daysOffLine("2026-12-15")).toBe("Off 21 Dec to 5 Jan, back 6 Jan.");
  });

  it("says Day off on one, with the day it ends", () => {
    setDaysOff(christmas);
    expect(daysOffLine("2026-12-23")).toBe("Day off, back 6 Jan.");
  });

  it("names a single day off once", () => {
    setDaysOff(["2026-12-18"]);
    expect(daysOffLine("2026-12-15")).toBe("Off 18 Dec, back 21 Dec.");
  });

  it("says nothing when no day off lies ahead", () => {
    setDaysOff(["2026-12-01"]);
    expect(nextDaysOff("2026-12-15")).toBeNull();
    expect(daysOffLine("2026-12-15")).toBeNull();
  });
});

describe("capacity", () => {
  const fridays = [
    row("2026-11-13", 10),
    row("2026-11-20", 14),
    row("2026-11-27", 30),
  ];

  it("takes the median of the same weekday when there are enough", () => {
    expect(usual(fridays, 5)).toMatchObject({
      basis: "weekday",
      days: 3,
      effortSum: 14,
    });
  });

  it("falls back to all days, and to nothing when the log is thin", () => {
    const mixed = [
      ...fridays.slice(0, 2),
      row("2026-11-23", 6),
      row("2026-11-24", 8),
      row("2026-11-25", 20),
    ];
    expect(usual(mixed, 5)).toMatchObject({ basis: "all days", effortSum: 10 });
    expect(usual(fridays.slice(0, 2), 5)).toBeNull();
  });

  it("leaves out days with nothing done", () => {
    expect(
      usual([...fridays, row("2026-12-04", 0, { done: 0 })], 5)?.days,
    ).toBe(3);
  });

  it("calls the day overloaded, full or with room against the usual effort", () => {
    const u = usual(fridays, 5);
    expect(load(20, u, 0, 8).verdict).toBe("overloaded");
    expect(load(14, u, 0, 8).verdict).toBe("full");
    expect(load(5, u, 0, 8).verdict).toBe("room");
    expect(load(5, null, 0, 8).verdict).toBe("unknown");
    expect(load(0, u, 8, 8).verdict).toBe("room");
    expect(load(3, u, 8, 8).verdict).toBe("overloaded");
  });

  it("shrinks capacity by the hours in meetings", () => {
    expect(load(10, usual(fridays, 5), 4, 8).capacity).toBe(7);
  });
});

describe("plan", () => {
  const ordered = order(
    [
      item("a", { businessValue: "high", effort: "S", priority: "high" }),
      item("b", { businessValue: "high", effort: "M", priority: "high" }),
      item("c", { businessValue: "medium", effort: "L", priority: "normal" }),
      item("d", {
        businessValue: "low",
        effort: "M",
        priority: "low",
        urgency: "now",
      }),
    ],
    config,
  );

  it("keeps what fits, keeps what is due, and moves the rest to the lightest day", () => {
    const planned = plan(ordered, 6, "2026-12-04", {
      "2026-12-07": 9,
      "2026-12-08": 2,
      "2026-12-09": 5,
    });
    const byId = Object.fromEntries(planned.map((p) => [p.id, p.moveTo]));
    expect(byId).toEqual({
      a: null,
      b: "2026-12-08",
      c: "2026-12-08",
      d: null,
    });
  });

  it("never proposes to move research, even past capacity", () => {
    const planned = plan(
      order(
        [
          item("work", { businessValue: "high", effort: "M" }),
          item("study", {
            businessValue: "low",
            effort: "L",
            kind: "research",
          }),
          item("more", { businessValue: "medium", effort: "M" }),
        ],
        config,
      ),
      3,
      "2026-12-04",
    );
    const byId = Object.fromEntries(planned.map((p) => [p.id, p.moveTo]));
    expect(byId.study).toBeNull();
    expect(byId.more).not.toBeNull();
    expect(planned.find((p) => p.id === "study")?.why).toContain("Research");
  });

  it("reserves research effort on its own day before keeping work", () => {
    const planned = plan(
      order(
        [
          item("work", { businessValue: "high", effort: "M" }),
          item("study", {
            businessValue: "low",
            effort: "L",
            kind: "research",
            scheduledFor: "2026-12-04",
          }),
        ],
        config,
      ),
      6,
      "2026-12-04",
    );
    const byId = Object.fromEntries(planned.map((p) => [p.id, p.moveTo]));
    expect(byId).toEqual({ study: null, work: "2026-12-07" });
  });

  it("research left open from an earlier day keeps its day and loads no other", () => {
    const old = item("study", {
      effort: "L",
      kind: "research",
      scheduledFor: "2026-12-01",
    });
    expect(effortOn(score(old), "2026-12-04")).toBe(0);
    expect(effortOn(score(old), "2026-12-01")).toBe(5);
    expect(effortOn(score(item("w", { effort: "L" })), "2026-12-04")).toBe(5);
    const planned = plan(
      order(
        [old, item("work", { businessValue: "high", effort: "M" })],
        config,
      ),
      3,
      "2026-12-04",
    );
    const byId = Object.fromEntries(planned.map((p) => [p.id, p.moveTo]));
    expect(byId).toEqual({ study: null, work: null });
  });

  it("the evening wrap rolls work and admin forward, and leaves research", () => {
    expect(rollsForward(item("w"))).toBe(true);
    expect(rollsForward(item("a", { kind: "admin" }))).toBe(true);
    expect(rollsForward(item("r", { kind: "research" }))).toBe(false);
  });

  it("moves nothing when capacity is unknown", () => {
    const planned = plan(ordered, null, "2026-12-04");
    expect(planned.map((p) => p.id)).toEqual(ordered.map((p) => p.id));
    expect(planned.every((p) => p.moveTo === null)).toBe(true);
  });

  it("counts each client's kept effort against its contracted hours", () => {
    const planned = plan(ordered, 6, "2026-12-04");
    expect(clientLoad(planned, config, "2026-12-04")).toEqual([
      { clientId: "acme", name: "Acme", items: 2, effort: 5, hours: 4 },
      { clientId: "globex", name: "Globex", items: 0, effort: 0, hours: 8 },
    ]);
    expect(contractedHours(config, "2026-12-04")).toBe(12);
    expect(contractedHours(config, "2026-12-17")).toBe(4);
    expect(contractedHours(config, "2026-12-05")).toBe(0);
  });
});

describe("meetings", () => {
  const text = [
    "Day shape: light",
    "Meetings:",
    "  09:00–10:00  Stand-up  [Acme]",
    "  09:30–10:30  Review  [Globex]",
    "  all-day  Birthday  [Home]",
    "  13:00-13:30  No calendar",
    "Other:",
    "  14:00–15:00  Not a meeting  [Acme]",
  ].join("\n");

  it("reads the lines under Meetings and nothing else", () => {
    const meetings = parseMeetings(text);
    expect(meetings.map((m) => m.title)).toEqual([
      "Stand-up",
      "Review",
      "Birthday",
      "No calendar",
    ]);
    expect(meetings[2]).toMatchObject({ start: null, hours: 0 });
    expect(meetings[3]!.calendar).toBe("");
  });

  it("counts overlapping meetings once", () => {
    expect(meetingHours(parseMeetings(text))).toBe(2);
  });
});

describe("the stand-up", () => {
  const done = new Set(["t1"]);

  it("judges promises tied to tasks", () => {
    expect(promiseKept([{ text: "x", taskId: "t1" }], done, true).answer).toBe(
      "Yes",
    );
    expect(
      promiseKept(
        [
          { text: "x", taskId: "t1" },
          { text: "y", taskId: "t2" },
        ],
        done,
        true,
      ).answer,
    ).toBe("Partial");
    expect(promiseKept([{ text: "y", taskId: "t2" }], done, true).answer).toBe(
      "No",
    );
  });

  it("does not judge a promise with no task, and says when there was none", () => {
    expect(promiseKept([{ text: "call them" }], done, true).answer).toBe(
      "Unclear",
    );
    expect(promiseKept(undefined, done, true).answer).toBe("No promise");
  });

  it("says when the promise was never confirmed", () => {
    expect(
      promiseKept([{ text: "x", taskId: "t1" }], done, false).evidence,
    ).toContain("never confirmed");
  });

  it("drafts all five sections from the plan, unconfirmed and without em dashes", () => {
    const planned = plan(
      order(
        [
          item("first", { businessValue: "high", effort: "XS" }),
          item("second", { businessValue: "high", effort: "S" }),
          item("third", { businessValue: "medium", effort: "L" }),
        ],
        config,
      ),
      20,
      "2026-12-04",
    );
    const standup = draftStandup({
      planned,
      verdict: "full",
      homeClientId: "home",
      yesterdayDone: [
        { title: "small", value: 1 },
        { title: "big", value: 4 },
      ],
      doneIds: done,
      meetingHours: 1,
    });
    expect(standup.confirmed).toBe(false);
    expect(standup.virtue).toBe("justice");
    expect(standup.yesterdaysGood).toContain("big");
    expect(standup.intention).toContain("first");
    expect(standup.promises).toEqual([
      { text: 'Finish "first".', taskId: "first" },
      { text: 'Finish "second".', taskId: "second" },
    ]);
    expect(standup.promiseKept.answer).toBe("No promise");
    expect(JSON.stringify(standup)).not.toContain("—");
    expect(
      draftStandup({
        planned,
        verdict: "overloaded",
        yesterdayDone: [],
        doneIds: done,
        meetingHours: 0,
      }).virtue,
    ).toBe("temperance");
  });
});
