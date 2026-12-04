import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const SCRIPT = join(import.meta.dir, "ics-today.ts");

/** Runs the script for a day over one made-up feed and gives what it printed. */
function dayShape(
  date: string,
  events: string[],
  timezone = "Europe/Stockholm",
): string {
  const dir = mkdtempSync(join(tmpdir(), "ics-today-"));
  const feed = join(dir, "feed.ics");
  writeFileSync(
    feed,
    [
      "BEGIN:VCALENDAR",
      ...events.flatMap((event) => [
        "BEGIN:VEVENT",
        ...event.split("\n"),
        "END:VEVENT",
      ]),
      "END:VCALENDAR",
    ].join("\r\n"),
  );
  const config = join(dir, "calendars.json");
  writeFileSync(
    config,
    JSON.stringify({
      timezone,
      calendars: [{ name: "Acme", url: pathToFileURL(feed).href }],
    }),
  );
  const run = Bun.spawnSync([
    "bun",
    SCRIPT,
    "--date",
    date,
    "--config",
    config,
  ]);
  expect(run.exitCode).toBe(0);
  return run.stdout.toString();
}

const BIRTHDAY = `SUMMARY:Robin's birthday
DTSTART;VALUE=DATE:20200122
DTEND;VALUE=DATE:20200123
RRULE:FREQ=YEARLY;UNTIL=20300121T230000Z;INTERVAL=1;BYMONTHDAY=22;BYMONTH=1`;

test("a yearly all-day event shows on its date and gives no warning", () => {
  const out = dayShape("2026-01-22", [BIRTHDAY]);
  expect(out).toContain("all-day  Robin's birthday  [Acme]");
  expect(out).not.toContain("⚠");
});

test("a yearly event is silent on every other day", () => {
  const out = dayShape("2026-12-04", [BIRTHDAY]);
  expect(out).toContain("Meetings:\n  none");
  expect(out).not.toContain("⚠");
});

test("a yearly event keeps its last date, which UNTIL gives as local midnight in UTC", () => {
  expect(dayShape("2030-01-22", [BIRTHDAY])).toContain("Robin's birthday");
  expect(dayShape("2031-01-22", [BIRTHDAY])).toContain("  none");
});

test("a yearly timed event keeps its clock time across summer time", () => {
  const out = dayShape("2026-07-01", [
    `SUMMARY:Licence renewal
DTSTART;TZID=Europe/Stockholm:20210701T093000
DTEND;TZID=Europe/Stockholm:20210701T100000
RRULE:FREQ=YEARLY`,
  ]);
  expect(out).toContain("09:30–10:00  Licence renewal  [Acme]");
});

test("a yearly event follows INTERVAL, COUNT and EXDATE", () => {
  const everyOther = `SUMMARY:Audit
DTSTART;VALUE=DATE:20200310
RRULE:FREQ=YEARLY;INTERVAL=2;COUNT=3;BYMONTH=3;BYMONTHDAY=10
EXDATE;VALUE=DATE:20220310`;
  expect(dayShape("2021-03-10", [everyOther])).toContain("  none");
  expect(dayShape("2022-03-10", [everyOther])).toContain("  none");
  expect(dayShape("2024-03-10", [everyOther])).toContain("Audit");
  expect(dayShape("2026-03-10", [everyOther])).toContain("  none");
});

test("a yearly event on 29 February shows only in a leap year", () => {
  const leap = `SUMMARY:Leap day
DTSTART;VALUE=DATE:20200229
RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29`;
  expect(dayShape("2028-02-29", [leap])).toContain("Leap day");
  expect(dayShape("2027-02-28", [leap])).toContain("  none");
  expect(dayShape("2027-03-01", [leap])).toContain("  none");
});

test("a yearly event over New Year shows on its second day", () => {
  const out = dayShape("2027-01-01", [
    `SUMMARY:Office closed
DTSTART;VALUE=DATE:20201231
DTEND;VALUE=DATE:20210102
RRULE:FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=31`,
  ]);
  expect(out).toContain("Office closed  (2026-12-31 → 2027-01-01)");
});

test("a yearly rule on a weekday still asks for a manual check", () => {
  const out = dayShape("2026-03-02", [
    `SUMMARY:Planning day
DTSTART;VALUE=DATE:20200302
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=1MO`,
  ]);
  expect(out).toContain("unsupported rule, check manually");
});

test("BYMONTHDAY with no BYMONTH is that day of every month", () => {
  const monthly = `SUMMARY:Invoice run
DTSTART;VALUE=DATE:20200115
RRULE:FREQ=YEARLY;BYMONTHDAY=15`;
  expect(dayShape("2026-02-15", [monthly])).toContain("Invoice run");
  expect(dayShape("2026-02-16", [monthly])).toContain("  none");
});

test("COUNT is not used up by years that lack the date", () => {
  const leap = `SUMMARY:Leap review
DTSTART;VALUE=DATE:20200229
RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;COUNT=3`;
  expect(dayShape("2024-02-29", [leap])).toContain("Leap review");
  expect(dayShape("2028-02-29", [leap])).toContain("Leap review");
  expect(dayShape("2032-02-29", [leap])).toContain("  none");
});

test("an all-day event keeps its date in a zone west of UTC", () => {
  const west = "America/New_York";
  const until = BIRTHDAY.replace("20300121T230000Z", "20300122");
  expect(dayShape("2026-01-22", [until], west)).toContain("Robin's birthday");
  expect(dayShape("2026-01-21", [until], west)).toContain("  none");
  expect(dayShape("2030-01-22", [until], west)).toContain("Robin's birthday");
  expect(dayShape("2031-01-22", [until], west)).toContain("  none");
});

test("a yearly event written in UTC keeps its UTC time", () => {
  const out = dayShape(
    "2021-03-28",
    [
      `SUMMARY:Sync
DTSTART:20200328T093000Z
DTEND:20200328T100000Z
RRULE:FREQ=YEARLY`,
    ],
    "Europe/Berlin",
  );
  expect(out).toContain("11:30–12:00  Sync");
});
