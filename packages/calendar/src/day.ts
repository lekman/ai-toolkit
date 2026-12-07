#!/usr/bin/env bun
/**
 * Day view over the configured O365 calendars.
 *
 *   bun src/day.ts --date 2026-08-10 [--account <name>]
 *
 * Output sections, in order:
 *   Meetings  — main-calendar events WITH attendees (times, title)
 *   Todos     — main-calendar events WITHOUT attendees: the subject is the
 *               task (the operator's calendar convention); a non-empty body
 *               is shown indented as context
 *   Admin     — events from kind:"admin" calendars, rendered as a checklist
 *
 * An account with no `calendars` configured reads the mailbox's default
 * calendar as a meetings calendar. Graph expands recurrences server-side via
 * calendarView, so recurring admin tasks need no RRULE handling here.
 */
import {
  accountName,
  allPages,
  AuthError,
  graph,
  type GraphPage,
  isDate,
  listCalendars,
  loadConfig,
} from "./client";

interface GraphEvent {
  subject: string;
  isAllDay: boolean;
  start: { dateTime: string };
  end: { dateTime: string };
  attendees?: unknown[];
  body?: { content?: string };
}

function timeOf(e: GraphEvent): string {
  if (e.isAllDay) return "all day    ";
  return `${e.start.dateTime.slice(11, 16)}–${e.end.dateTime.slice(11, 16)}`;
}

const dateArgIndex = process.argv.indexOf("--date");
const date =
  (dateArgIndex > -1
    ? process.argv[dateArgIndex + 1]
    : new Date().toISOString().slice(0, 10)) ?? "";
if (!isDate(date)) {
  console.error("Usage: bun src/day.ts --date YYYY-MM-DD");
  process.exit(1);
}

try {
  const account = accountName();
  const config = loadConfig(account);
  const timezone = config.timezone ?? "Europe/London";

  // With no calendars configured, read the default calendar at /me.
  const sources: Array<{ name: string; kind: string; base: string }> = [];
  if (config.calendars.length === 0) {
    sources.push({ name: "Calendar", kind: "meetings", base: "/me" });
  } else {
    const all = await listCalendars(timezone, account);
    const byName = new Map(all.map((c) => [c.name, c.id]));
    for (const cal of config.calendars) {
      const id = byName.get(cal.name);
      if (id) {
        sources.push({ ...cal, base: `/me/calendars/${id}` });
      } else {
        console.log(
          `⚠ Calendar "${cal.name}" not found in mailbox — day view incomplete`,
        );
      }
    }
  }

  const meetings: GraphEvent[] = [];
  const todos: GraphEvent[] = [];
  const admin: Array<{ calendar: string; event: GraphEvent }> = [];

  for (const cal of sources) {
    // The day runs from 00:00 to 23:59:59 in `timezone`; times come back in it.
    const path =
      `${cal.base}/calendarView` +
      `?startDateTime=${date}T00:00:00&endDateTime=${date}T23:59:59` +
      `&$select=subject,start,end,attendees,isAllDay,body&$top=50&$orderby=start/dateTime`;
    const events = await allPages(path, (p) =>
      graph<GraphPage<GraphEvent>>(p, timezone, account),
    );

    for (const event of events) {
      if (cal.kind === "admin") admin.push({ calendar: cal.name, event });
      else if ((event.attendees?.length ?? 0) > 0) meetings.push(event);
      else todos.push(event);
    }
  }

  console.log(`Day view ${date} (${timezone}):`);

  if (meetings.length > 0) {
    console.log("Meetings:");
    for (const e of meetings) console.log(`  ${timeOf(e)}  ${e.subject}`);
  }

  if (todos.length > 0) {
    console.log("Todos (from calendar):");
    for (const e of todos) {
      console.log(
        `  - [ ] ${e.subject}  (${e.isAllDay ? "all day" : e.start.dateTime.slice(11, 16)})`,
      );
      const context = (e.body?.content ?? "").trim();
      if (context)
        console.log(`        ${(context.split("\n")[0] ?? "").slice(0, 120)}`);
    }
  }

  if (admin.length > 0) {
    console.log("Admin:");
    for (const { calendar, event } of admin)
      console.log(`  - [ ] ${event.subject}  [${calendar}]`);
  }

  if (meetings.length + todos.length + admin.length === 0) {
    console.log("  (no events)");
  }
} catch (error) {
  if (error instanceof AuthError) {
    console.error(`⚠ ${error.message} — this day view is INCOMPLETE`);
    process.exit(1);
  }
  throw error;
}
