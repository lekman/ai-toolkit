import { describe, expect, test } from "bun:test";

import type { Meeting } from "./model.ts";

import {
  calendarColours,
  clashes,
  freeBlocks,
  NO_CLIENT,
  outside,
  PALETTE,
  place,
} from "./agenda.ts";
import { agenda } from "./render-agenda.ts";

const meeting = (
  start: string | null,
  end: string | null,
  title: string,
  calendar = "Acme",
): Meeting => ({ start, end, title, calendar, hours: 0 });

const day = [
  meeting(null, null, "Reminder"),
  meeting("09:30", "10:30", "Planning"),
  meeting("14:00", "15:00", "Status"),
  meeting("14:00", "14:30", "Check-in", "Globex"),
  meeting("14:30", "15:30", "Review <b>", "Globex"),
  meeting("19:00", "20:00", "Dinner", "Home"),
];

describe("place", () => {
  const placed = place(day);
  const of = (title: string) => placed.find((p) => p.meeting.title === title)!;

  test("an hour is 56 px from 07:00", () => {
    expect(of("Planning")).toMatchObject({
      top: 140,
      height: 53,
      column: 0,
      columns: 1,
    });
  });

  test("overlapping meetings sit side by side, and a column is used again when free", () => {
    expect(of("Status")).toMatchObject({ column: 0, columns: 2 });
    expect(of("Check-in")).toMatchObject({ column: 1, columns: 2 });
    expect(of("Review <b>")).toMatchObject({ column: 1, columns: 2 });
  });

  test("all-day and late meetings are not in the grid", () => {
    expect(placed).toHaveLength(4);
    expect(outside(day).map((m) => m.title)).toEqual(["Dinner"]);
  });

  test("a meeting over the grid's edge is cut there, and a short one keeps a least height", () => {
    const [early, short] = place([
      meeting("06:00", "08:00", "Early"),
      meeting("12:00", "12:10", "Short"),
    ]);
    expect(early).toMatchObject({ top: 0, height: 53 });
    expect(short!.height).toBe(19);
  });
});

describe("clashes", () => {
  test("one line for each pair that overlaps", () => {
    expect(clashes(day)).toEqual([
      "Clash 14:00: Status and Check-in",
      "Clash 14:30: Status and Review <b>",
    ]);
  });

  test("meetings that only touch do not clash", () => {
    expect(
      clashes([meeting("09:00", "10:00", "A"), meeting("10:00", "11:00", "B")]),
    ).toEqual([]);
  });
});

describe("freeBlocks", () => {
  test("an hour or more between 08:00 and 17:00", () => {
    expect(freeBlocks(day).map((f) => `${f.start}-${f.end}`)).toEqual([
      "08:00-09:30",
      "10:30-14:00",
      "15:30-17:00",
    ]);
  });

  test("a day with no meeting is one block", () => {
    expect(freeBlocks([])).toMatchObject([
      { start: "08:00", end: "17:00", hours: 9, top: 56 },
    ]);
  });

  test("a gap under an hour is left out", () => {
    expect(
      freeBlocks([
        meeting("08:00", "12:00", "A"),
        meeting("12:45", "17:00", "B"),
      ]),
    ).toEqual([]);
  });
});

describe("calendarColours", () => {
  const clients = {
    "acme-group": { name: "Acme Group", rank: 2 },
    globex: { name: "Globex", rank: 1, colour: "#123abc" },
    initech: { name: "Initech", rank: 3, colour: "red" },
  };

  test("a client's own colour, or one by rank, and grey for no client", () => {
    expect(
      calendarColours(["Acme", "globex", "Initech", "Home", ""], clients),
    ).toEqual({
      Acme: PALETTE[1],
      globex: "#123abc",
      Initech: PALETTE[2],
      Home: NO_CLIENT,
    });
  });
});

describe("the agenda", () => {
  const html = agenda(
    [
      { date: "2026-03-03", label: "today", meetings: day },
      { date: "2026-03-04", label: "tomorrow", meetings: [], free: true },
    ],
    { Acme: "#5b9cff", Globex: 'red"><script>' },
  );

  test("shows the days, the strip, the clashes and the free blocks", () => {
    expect(html).toContain("Tuesday 3 March 2026");
    expect(html).toContain("today · 5 meetings");
    expect(html).toContain('class="allday"');
    expect(html).toContain("Clash 14:00: Status and Check-in");
    expect(html).toContain("free 08:00–17:00 · 9 h");
    expect(html).toContain("border-left-color:#5b9cff");
  });

  test("titles are escaped and a colour that is not a hex code is not used", () => {
    expect(html).toContain("Review &lt;b&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain(NO_CLIENT);
  });

  test("one day takes the single layout", () => {
    expect(
      agenda([{ date: "2026-03-03", label: "the day ahead", meetings: [] }]),
    ).toContain('class="agenda single"');
  });
});
