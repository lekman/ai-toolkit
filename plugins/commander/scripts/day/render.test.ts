import { describe, expect, it } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  appendCapacity,
  type DayFile,
  doneIn,
  readCapacity,
  readDay,
  writeDay,
} from "./io.ts";
import { load, order, plan, weekday } from "./model.ts";
import { profitChart, renderBrief, renderEvening } from "./render.ts";
import { summarise, upcoming } from "./weather.ts";

const look = { brand: "Example Ltd", logo: false };
const config = { timezone: "UTC", workdayHours: 8, clients: {} };

const planned = plan(
  order(
    [
      {
        id: "t1",
        title: "Ship <b>the</b> thing",
        clientId: "acme",
        state: "todo",
        businessValue: "high",
        effort: "S",
      },
      {
        id: "t2",
        title: "Write the long report",
        clientId: "acme",
        state: "todo",
        businessValue: "medium",
        effort: "XL",
      },
    ],
    config,
  ),
  4,
  "2026-12-04",
);

const day: DayFile = {
  date: "2026-12-04",
  brief: {
    generatedAt: "2026-12-04 07:15 UTC",
    load: load(10, null, 0, 8),
    usual: null,
    planned,
    clients: [
      { clientId: "acme", name: "Acme", items: 1, effort: 2, hours: 4 },
    ],
    meetings: [
      {
        start: "09:00",
        end: "10:00",
        title: "Stand-up",
        calendar: "Acme",
        hours: 1,
      },
    ],
    meetingHours: 1,
    caughtUp: ["2026-12-03"],
    warnings: ["A warning."],
    notes: ["Pay back: 10 of expenses is owed to you."],
  },
  standup: {
    yesterdaysGood: "Closed a thing.",
    intention: "I will finish the thing.",
    virtue: "wisdom",
    promiseKept: { answer: "No promise", evidence: "None was recorded." },
    impediment: "None.",
    coordination: "Working solo today.",
    promises: [{ text: 'Finish "Ship the thing".', taskId: "t1" }],
    confirmed: false,
  },
};

describe("the brief page", () => {
  const html = renderBrief(day, look);

  it("escapes what the task database sent", () => {
    expect(html).toContain("Ship &lt;b&gt;the&lt;/b&gt; thing");
    expect(html).not.toContain("<b>the</b>");
  });

  it("shows the order, the proposed move, the stand-up as a draft and the header", () => {
    expect(html).toContain("Friday 4 December 2026");
    expect(html).toContain("move to Mon 7 Dec");
    expect(html).toContain("draft, not confirmed");
    expect(html).toContain("Pay back");
    expect(html).toContain("Example Ltd");
    expect(html).not.toContain("img/logo.png");
  });

  it("shows the logo when one is set", () => {
    expect(renderBrief(day, { ...look, logo: true })).toContain("img/logo.png");
  });
});

describe("the evening page", () => {
  const wrapItem = {
    id: "t1",
    title: "Ship the thing",
    clientId: "acme",
    clientName: "Acme",
    value: 3,
    effortSize: 2,
  };
  const evening: DayFile = {
    ...day,
    wrap: {
      generatedAt: "2026-12-04 17:00 UTC",
      done: [wrapItem],
      moved: [
        { ...wrapItem, id: "t2", title: "Later", from: null, to: "2026-12-07" },
      ],
      held: [{ ...wrapItem, id: "t3", title: "Theirs", claimedBy: "Worker" }],
      row: {
        date: "2026-12-04",
        weekday: 5,
        done: 1,
        valuePoints: 3,
        effortSum: 2,
        hours: 8,
        meetingHours: 1,
      },
      meetings: [],
      promiseKept: {
        answer: "Yes",
        evidence: "1 of 1 promised tasks are done.",
      },
      admin: null,
      warnings: [],
      notes: [],
      tomorrow: [],
    },
  };

  it("shows done, moved and held work, the promise and a pending finance pack", () => {
    const html = renderEvening(evening, look);
    expect(html).toContain("1 done · 1 moved · 1 held");
    expect(html).toContain("Moved to Mon 7 Dec");
    expect(html).toContain('<span class="tag done">yes</span>');
    expect(html).toContain("was not confirmed");
    expect(html).toContain("No finance pack");
  });

  it("draws the finance pack when there is one", () => {
    const html = renderEvening(
      {
        ...evening,
        wrap: {
          ...evening.wrap!,
          admin: {
            tiles: [{ k: "Bank", v: "100", s: "one account" }],
            movements: [{ date: "2026-12-04", what: "Invoice", amount: "50" }],
            profitByMonth: [
              { month: "Oct", amount: 200 },
              { month: "Nov", amount: -100 },
            ],
            waterfalls: [
              {
                title: "Cash after reserves",
                unit: "£",
                steps: [
                  { label: "Cash", value: 500, kind: "total" },
                  { label: "Tax", value: -700, kind: "delta" },
                  { label: "After", value: -200, kind: "total" },
                ],
              },
            ],
            forecast: {
              rows: [{ client: "Acme", loggedHours: 16, estimateHours: 70 }],
            },
          },
        },
      },
      look,
    );
    expect(html).toContain("Invoice");
    expect(html).toContain("Profit per month");
    expect(html).toContain("Cash after reserves");
    expect(html).toContain("−£700");
    expect(html).toContain("86 h");
    expect(html).not.toContain("<img");
  });
});

describe("the profit chart", () => {
  it("hangs a loss below the zero line", () => {
    const svg = profitChart(
      [
        { month: "Oct", amount: 200 },
        { month: "Nov", amount: -100 },
      ],
      "£",
    );
    expect(svg).toContain('class="pos"');
    expect(svg).toContain('class="neg"');
    expect(svg).toContain("−£100");
  });
});

describe("the files", () => {
  const root = mkdtempSync(join(tmpdir(), "commander-day-"));

  it("keeps the last row of a day in the capacity log", () => {
    const path = join(root, "capacity.jsonl");
    const row = {
      date: "2026-12-03",
      weekday: weekday("2026-12-03"),
      done: 1,
      valuePoints: 1,
      effortSum: 1,
      hours: 8,
      meetingHours: 0,
    };
    appendCapacity({ ...row, date: "2026-12-04" }, path);
    appendCapacity(row, path);
    appendCapacity({ ...row, done: 7 }, path);
    expect(readCapacity(path).map((r) => [r.date, r.done])).toEqual([
      ["2026-12-03", 7],
      ["2026-12-04", 1],
    ]);
  });

  it("writes and reads a day", () => {
    writeDay(day, root);
    expect(readDay("2026-12-04", root).standup?.confirmed).toBe(false);
    expect(readDay("2026-12-05", root)).toEqual({ date: "2026-12-05" });
  });

  it("counts a task as done on the day of its last change to done", () => {
    const done = doneIn({
      clients: [
        {
          id: "acme",
          name: "Acme",
          tasks: [
            {
              id: "t1",
              title: "Done twice",
              state: "done",
              stateChanges: [
                { on: "2026-12-01", from: "todo", to: "done", by: "a" },
                { on: "2026-12-02", from: "done", to: "todo", by: "a" },
                { on: "2026-12-03", from: "todo", to: "done", by: "a" },
              ],
              log: [],
            },
            {
              id: "t2",
              title: "Reopened",
              state: "todo",
              stateChanges: [
                { on: "2026-12-01", from: "todo", to: "done", by: "a" },
              ],
              log: [],
            },
          ],
        },
      ],
    });
    expect(done.map((d) => [d.id, d.on])).toEqual([["t1", "2026-12-03"]]);
  });
});

describe("the tabs", () => {
  const html = renderBrief(
    {
      ...day,
      brief: {
        ...day.brief!,
        travel: [
          {
            name: "Somewhere warm",
            from: "2026-12-28",
            to: "2027-01-09",
            details: [{ label: "Out", text: "Mon 28 Dec, 12:25" }],
            weather: "Typical: highs about 21°C.",
          },
        ],
      },
    },
    look,
  );

  it("puts every section in one of five tabs, and opens the brief on Preparation", () => {
    for (const tab of ["tasks", "outcome", "finance", "travel", "prep"]) {
      expect(html).toContain(`href="#${tab}"`);
      expect(html).toContain(`<section data-tab="${tab}"`);
    }
    expect(html).not.toContain("<section>");
    expect(html).toContain('first="prep"');
  });

  it("shows a trip with its rows and weather", () => {
    expect(html).toContain("Somewhere warm");
    expect(html).toContain("Mon 28 Dec to Sat 9 Jan");
    expect(html).toContain("Typical: highs about 21°C.");
  });
});

describe("travel", () => {
  const trips = [
    { name: "Far", from: "2027-02-01", to: "2027-02-05" },
    { name: "Soon", from: "2026-12-28", to: "2027-01-09" },
    { name: "Over", from: "2026-11-01", to: "2026-11-05" },
    { name: "Now", from: "2026-12-01", to: "2026-12-05" },
  ];

  it("keeps the trips under way or starting within four weeks, soonest first", () => {
    expect(upcoming(trips, "2026-12-04").map((t) => t.name)).toEqual([
      "Now",
      "Soon",
    ]);
  });

  it("writes one sentence from the daily values, skipping missing ones", () => {
    expect(
      summarise(
        {
          temperature_2m_max: [20, 22, null],
          temperature_2m_min: [14, 16, null],
          precipitation_sum: [0, 3.8, 0.2],
        },
        "Typical",
        "history",
      ),
    ).toBe(
      "Typical: highs about 21°C, lows about 15°C, rain on 1 of 3 days (history).",
    );
    expect(
      summarise(
        {
          temperature_2m_max: [],
          temperature_2m_min: [],
          precipitation_sum: [],
        },
        "Forecast",
        "x",
      ),
    ).toBeNull();
  });
});
