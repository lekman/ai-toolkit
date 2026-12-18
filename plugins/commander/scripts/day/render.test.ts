import { describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  addEntry,
  currentPair,
  oneLine,
  pageName,
  readEntries,
  stamp,
} from "./archive.ts";
import { actionFor } from "./brief.ts";
import {
  appendCapacity,
  checkedDay,
  checkedProgram,
  type DayFile,
  doneIn,
  onPath,
  openOn,
  parsePack,
  readCapacity,
  readDay,
  writeDay,
} from "./io.ts";
import { load, order, plan, weekday } from "./model.ts";
import {
  profitChart,
  renderBrief,
  renderEvening,
  renderIndex,
} from "./render.ts";
import { answer, fileFor, latestFor } from "./serve.ts";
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
    notes: ["Prepare the review."],
    adminActions: [
      { what: "10 of expenses is owed to you.", action: "Pay back" },
    ],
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
    expect(html).toContain("Prepare the review.");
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

  it("puts the work tiles and the money tiles in two rows", () => {
    const hero = (html: string) =>
      html.slice(
        html.indexOf('<header class="hero">'),
        html.indexOf("</header>"),
      );
    const money = [
      "Bank",
      "Equity release",
      "December forecast",
      "Open invoices",
      "Owed to you",
    ];
    const both = hero(
      renderEvening(
        {
          ...evening,
          wrap: {
            ...evening.wrap!,
            admin: { tiles: money.map((k) => ({ k, v: "100", s: "made up" })) },
          },
        },
        look,
      ),
    );
    const rows = both.split('<div class="tiles"').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toStartWith(' style="--cols:4">');
    expect(rows[0]).toContain("Tasks done");
    expect(rows[0]).not.toContain("Bank");
    expect(rows[1]).toStartWith(' style="--cols:5">');
    expect(rows[1].split('class="tile"')).toHaveLength(6);
    expect(rows[1]).toContain("Owed to you");

    const workOnly = hero(renderEvening(evening, look));
    expect(workOnly.split('<div class="tiles"')).toHaveLength(2);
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
            bankByMonth: [
              { month: "2026-11", balance: 900, asAt: "2026-11-30" },
            ],
            hoursByMonth: [{ month: "2026-11", client: "Acme", hours: 80 }],
            equity: {
              checkPassed: false,
              cashAfterTax: -260,
              nextTaxDue: "2027-06-01",
            },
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
    expect(html).toContain("Bank balance by month");
    expect(html).toContain("Hours per client per month");
    expect(html).toContain('<td class="num">80</td>');
    expect(html).toContain("due on Tuesday 1 June 2027: short by 260.");
    for (const tab of ["tasks", "outcome", "finance", "travel", "prep"])
      expect(html).toContain(`href="#${tab}"`);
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

  it("gives the brief five tabs that start on Decide, and no finance", () => {
    expect(
      [...html.matchAll(/<a href="#(\w+)" data-t=/g)].map((m) => m[1]),
    ).toEqual(["decide", "today", "prs", "standup", "admin"]);
    expect(html).toContain("could not be read from GitHub");
    expect(html).toContain('class="agenda single"');
    for (const tab of ["decide", "today", "prs", "standup", "admin"]) {
      expect(html).toContain(`href="#${tab}"`);
      expect(html).toContain(`<section data-tab="${tab}"`);
    }
    expect(html).not.toContain("<section>");
    expect(html).toContain('first="decide"');
    expect(html).not.toContain('data-tab="finance"');
    expect(html).not.toContain('data-tab="prep"');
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

describe("the archive", () => {
  const dir = mkdtempSync(join(tmpdir(), "commander-archive-"));
  const pages = mkdtempSync(join(tmpdir(), "commander-pages-"));
  writeFileSync(join(pages, "index.html"), "<p>page</p>");
  writeFileSync(join(pages, "day.src.json"), "{}");

  it("names a page by its time in the config's time zone", () => {
    expect(stamp(new Date("2026-12-04T07:15:00Z"), "Europe/London")).toBe(
      "2026-12-04-0715",
    );
    expect(stamp(new Date("2026-07-01T23:30:00Z"), "Europe/Stockholm")).toBe(
      "2026-07-02-0130",
    );
  });

  it("keeps each page with its day's JSON, newest first, and replaces a same-named page", () => {
    const entry = {
      date: "2026-12-03",
      type: "wrap" as const,
      summary: "Old.",
    };
    addEntry(
      dir,
      { ...entry, name: "2026-12-03-1700-wrap" },
      pages,
      join(pages, "day.src.json"),
    );
    addEntry(
      dir,
      {
        name: "2026-12-04-0715-brief",
        date: "2026-12-04",
        type: "brief",
        summary: "New.",
      },
      pages,
      join(pages, "day.src.json"),
    );
    addEntry(
      dir,
      { ...entry, name: "2026-12-03-1700-wrap", summary: "Again." },
      pages,
      join(pages, "missing.json"),
    );
    expect(readEntries(dir).map((e) => [e.name, e.summary])).toEqual([
      ["2026-12-04-0715-brief", "New."],
      ["2026-12-03-1700-wrap", "Again."],
    ]);
    expect(existsSync(join(dir, "2026-12-04-0715-brief", "day.json"))).toBe(
      true,
    );
  });

  it("keeps one page for a day when it is made again, and lists the newest pair", () => {
    const again = mkdtempSync(join(tmpdir(), "archive-again-"));
    const add = (name: string, date: string, type: "brief" | "wrap") =>
      addEntry(
        again,
        { name, date, type, summary: `${type} of ${date}.`, updated: "18:00" },
        pages,
        join(pages, "missing.json"),
      );
    // A page from before, when each render made its own folder.
    add("2026-12-04-1700-wrap", "2026-12-04", "wrap");
    expect(pageName("2026-12-04", "wrap")).toBe("2026-12-04-wrap");
    add(pageName("2026-12-04", "wrap"), "2026-12-04", "wrap");
    add(pageName("2026-12-04", "wrap"), "2026-12-04", "wrap");
    add(pageName("2026-12-04", "brief"), "2026-12-04", "brief");
    add(pageName("2026-12-03", "brief"), "2026-12-03", "brief");
    add(pageName("2026-12-03", "wrap"), "2026-12-03", "wrap");
    expect(readEntries(again).map((e) => e.name)).toEqual([
      "2026-12-04-wrap",
      "2026-12-04-brief",
      "2026-12-03-wrap",
      "2026-12-03-brief",
    ]);
    expect(currentPair(readEntries(again)).map((e) => e.name)).toEqual([
      "2026-12-04-brief",
      "2026-12-04-wrap",
    ]);
    expect(latestFor(again, "/wrap/")).toBe("/2026-12-04-wrap/");
    const html = renderIndex(currentPair(readEntries(again)), look);
    expect(html).toContain('href="2026-12-04-wrap/"');
    expect(html).toContain("18:00");
    expect(html).not.toContain("2026-12-03-wrap");
  });

  it("lists the pages with a link, the time and one line", () => {
    const html = renderIndex(readEntries(dir), look);
    expect(html).toContain('href="2026-12-04-0715-brief/"');
    expect(html).toContain("07:15");
    expect(html.indexOf("Morning brief")).toBeLessThan(
      html.indexOf("Evening wrap"),
    );
    expect(oneLine("First sentence. Second one.")).toBe("First sentence.");
  });

  it("serves only files under the archive", () => {
    expect(fileFor(dir, "/2026-12-04-0715-brief/")).toBe(
      join(dir, "2026-12-04-0715-brief", "index.html"),
    );
    expect(fileFor(dir, "/../outside")).toBeNull();
    expect(fileFor(dir, "/%2e%2e/%2e%2e/etc/passwd")).toBeNull();
    expect(fileFor(dir, "/nothing")).toBeNull();
  });

  it("leads a fixed address to the newest page of its kind", () => {
    const archive = mkdtempSync(join(tmpdir(), "archive-latest-"));
    expect(latestFor(archive, "/brief/")).toBeNull();
    const entry = (name: string, date: string, type: "brief" | "wrap") => ({
      name,
      date,
      type,
      summary: "",
    });
    writeFileSync(
      join(archive, "index.json"),
      JSON.stringify([
        // A catch-up wrap for an older day, made last.
        entry("2026-12-04-0930-wrap", "2026-12-02", "wrap"),
        entry("2026-12-04-0915-brief", "2026-12-04", "brief"),
        entry("2026-12-04-0715-brief", "2026-12-04", "brief"),
        entry("2026-12-03-1800-wrap", "2026-12-03", "wrap"),
        entry("../outside", "2026-12-09", "brief"),
      ]),
    );
    expect(latestFor(archive, "/brief")).toBe("/2026-12-04-0915-brief/");
    expect(latestFor(archive, "/brief/")).toBe("/2026-12-04-0915-brief/");
    expect(latestFor(archive, "/wrap/")).toBe("/2026-12-03-1800-wrap/");
    expect(latestFor(archive, "/brief/index.html")).toBeNull();
    expect(latestFor(archive, "/2026-12-04-0915-brief/")).toBeNull();
    const to = (address: string) =>
      answer(archive, new URL(address, "http://x")).headers.get("Location");
    expect(to("/brief/?client=acme&hide=done")).toBe(
      "/2026-12-04-0915-brief/?client=acme&hide=done",
    );
    expect(to("/wrap")).toBe("/2026-12-03-1800-wrap/");
    mkdirSync(join(archive, "2026-12-04-0915-brief"));
    writeFileSync(join(archive, "2026-12-04-0915-brief", "index.html"), "");
    expect(to("/2026-12-04-0915-brief?client=acme")).toBe(
      "/2026-12-04-0915-brief/?client=acme",
    );
  });
});

describe("the finance pack", () => {
  it("is read from JSON or from a json block in a note", () => {
    expect(parsePack('{"a":1}')).toEqual({ a: 1 });
    expect(parsePack('# Note\n\n```json\n{"a": 2}\n```\n')).toEqual({ a: 2 });
    expect(parsePack("# Note with no data")).toBeNull();
    expect(parsePack("[1]")).toBeNull();
  });

  it("names the act for each kind of open item", () => {
    expect(actionFor("expenses_owed")).toBe("Pay back");
    expect(actionFor("unexplained_transactions")).toBe("Explain");
    expect(actionFor("missing_timesheet")).toBe("Log hours");
    expect(actionFor("timesheet_missing")).toBe("Log hours");
    expect(actionFor("something_new")).toBe("something new");
  });
});

describe("programs and arguments", () => {
  it("finds a program on PATH without a shell, and refuses odd names", () => {
    expect(onPath("sh", "/bin:/usr/bin")).toBe("/bin/sh");
    expect(onPath("sh", "relative:")).toBeNull();
    expect(onPath("sh; rm -rf x", "/bin")).toBeNull();
    expect(onPath("no-such-program-here", "/bin")).toBeNull();
  });

  it("takes a program from the environment only as an absolute path to a file", () => {
    expect(() => checkedProgram("tasks")).toThrow("absolute");
    expect(() => checkedProgram("/bin")).toThrow();
    expect(checkedProgram("/bin/sh")).toContain("sh");
  });

  it("takes a day only as YYYY-MM-DD", () => {
    expect(checkedDay("2026-12-04")).toBe("2026-12-04");
    expect(() => checkedDay("tomorrow; id")).toThrow("YYYY-MM-DD");
    expect(() => checkedDay("2026-13-45")).toThrow();
  });

  it("opens only a web address on a plainly named machine", () => {
    expect(openOn("mac book", "https://example.test/")).toContain(
      "Not a machine",
    );
    expect(openOn("laptop", "file:///etc/passwd")).toContain(
      "Not a web address",
    );
  });
});

describe("review fixes", () => {
  it("takes amounts out of what the brief shows", async () => {
    const { noAmounts } = await import("./brief.ts");
    expect(noAmounts("Chase invoice 12 of £1,200.50")).toBe(
      "Chase invoice 12 of an amount",
    );
    expect(noAmounts("Pay 300 EUR to the supplier")).toBe(
      "Pay an amount to the supplier",
    );
    expect(noAmounts("Log hours for 3 days")).toBe("Log hours for 3 days");
  });

  it("reads the calendar's warnings and the clients to leave alone", async () => {
    const { calendarWarnings, outOfScope, readConfig } =
      await import("./io.ts");
    expect(calendarWarnings("Meetings:\n  none\n⚠ Work: fetch failed")).toEqual(
      ["Calendar: Work: fetch failed"],
    );
    expect(calendarWarnings(null)).toEqual([]);
    process.env.COMMANDER_ROSTER = "/nonexistent/roster.json";
    expect([...outOfScope({ ...readConfig(), skipClients: ["Acme"] })]).toEqual(
      ["acme"],
    );
    delete process.env.COMMANDER_ROSTER;
  });
});
