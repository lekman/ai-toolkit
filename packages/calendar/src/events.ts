#!/usr/bin/env bun
/**
 * Events over a date range, as JSON, for another program such as a dashboard.
 *
 *   bun src/events.ts --from 2026-08-10 --to 2026-08-24 [--account <name>]
 *
 * Prints a JSON array of { title, start, end, allDay, location, attendees },
 * sorted by start. `attendees` holds the names of the people invited. Timed events are ISO times in UTC. An all-day event gives its dates
 * as YYYY-MM-DD, with the end date exclusive. Cancelled events, and meetings
 * the mailbox owner declined, are left out.
 *
 * Reads the account's configured calendars, or the mailbox's default calendar
 * when it has none. `--to` is inclusive. On a failure it prints the reason to
 * stderr and exits 1, so a caller never mistakes it for an empty calendar.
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

export interface GraphEvent {
  subject?: string;
  isAllDay?: boolean;
  isCancelled?: boolean;
  responseStatus?: { response?: string };
  start: { dateTime: string };
  end: { dateTime: string };
  location?: { displayName?: string };
  attendees?: { emailAddress?: { name?: string; address?: string } }[];
}

export interface CalendarEvent {
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  /** The invited people's names, or the address of one who has no name. */
  attendees: string[];
}

/** Graph gives UTC times without a zone when asked for UTC; mark them as UTC. */
function utc(dateTime: string): string {
  return new Date(`${dateTime.replace(/Z$/, "")}Z`).toISOString();
}

/** The day after a YYYY-MM-DD date. */
export function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Map Graph events, fetched with times in UTC, to the output shape. */
export function toEvents(raw: GraphEvent[]): CalendarEvent[] {
  return raw
    .filter((e) => !e.isCancelled && e.responseStatus?.response !== "declined")
    .map((e) => {
      const allDay = e.isAllDay === true;
      const location = (e.location?.displayName ?? "").trim();
      return {
        title: (e.subject ?? "").trim() || "(no title)",
        start: allDay ? e.start.dateTime.slice(0, 10) : utc(e.start.dateTime),
        end: allDay ? e.end.dateTime.slice(0, 10) : utc(e.end.dateTime),
        allDay,
        location: location || null,
        attendees: (e.attendees ?? [])
          .map(
            (a) =>
              (a.emailAddress?.name ?? "").trim() ||
              (a.emailAddress?.address ?? "").trim(),
          )
          .filter(Boolean),
      };
    })
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** Read a flag's value from the arguments. */
function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i > -1 ? argv[i + 1] : undefined;
}

async function pages(path: string, account?: string): Promise<GraphEvent[]> {
  return allPages(path, (p) => graph<GraphPage<GraphEvent>>(p, "UTC", account));
}

async function main(argv: string[]): Promise<void> {
  const from = flag(argv, "--from") ?? "";
  const to = flag(argv, "--to") ?? "";
  if (!isDate(from) || !isDate(to)) {
    console.error(
      "Usage: bun src/events.ts --from YYYY-MM-DD --to YYYY-MM-DD [--account <name>]",
    );
    process.exit(1);
  }
  const account = accountName(argv);
  const config = loadConfig(account);
  const range =
    `/calendarView?startDateTime=${from}T00:00:00Z&endDateTime=${nextDay(to)}T00:00:00Z` +
    "&$select=subject,start,end,isAllDay,isCancelled,responseStatus,location,attendees&$top=100&$orderby=start/dateTime";

  const raw: GraphEvent[] = [];
  if (config.calendars.length === 0) {
    raw.push(...(await pages(`/me${range}`, account)));
  } else {
    const all = await listCalendars("UTC", account);
    const byName = new Map(all.map((c) => [c.name, c.id]));
    for (const cal of config.calendars) {
      const id = byName.get(cal.name);
      if (!id)
        throw new AuthError(`Calendar "${cal.name}" not found in the mailbox`);
      raw.push(...(await pages(`/me/calendars/${id}${range}`, account)));
    }
  }
  console.log(JSON.stringify(toEvents(raw)));
}

if (import.meta.main) {
  try {
    await main(process.argv);
  } catch (error) {
    if (error instanceof AuthError) {
      console.error(`events: ${error.message}`);
      process.exit(1);
    }
    throw error;
  }
}
