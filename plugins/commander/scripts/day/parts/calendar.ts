/** The calendar sections of a day page: the meetings as a day grid, and the trips ahead. */
import type { DayFile } from "../io.ts";
import type { TripWeather } from "../weather.ts";
import type { Tab } from "./tabs.ts";

import { esc } from "../html.ts";
import { addDays, shortDate } from "../model.ts";
import { agenda } from "../render-agenda.ts";
import { css } from "./css.ts";
import { section } from "./section.ts";

/**
 * The day ahead, with its free blocks.
 * @param day A day that has a brief.
 * @returns The section's markup.
 */
export function briefCalendarSection(day: DayFile): string {
  const brief = day.brief!;
  return section(
    "today",
    "Calendar",
    "The day ahead",
    "Free blocks are stretches of an hour or more between 08:00 and 17:00.",
    agenda(
      [
        {
          date: day.date,
          label: "the day ahead",
          meetings: brief.meetings,
          free: true,
        },
      ],
      brief.calendarColours,
    ),
  );
}

/**
 * Today's meetings, beside the next working day's when the wrap has them.
 * @param day A day that has a wrap.
 * @returns The section's markup.
 */
export function eveningCalendarSection(day: DayFile): string {
  const wrap = day.wrap!;
  return section(
    "travel",
    "Calendar",
    wrap.nextDay ? "Today and the next working day" : "Today's meetings",
    "",
    agenda(
      [
        { date: day.date, label: "today", meetings: wrap.meetings },
        ...(wrap.nextDay
          ? [
              {
                date: wrap.nextDay.date,
                label:
                  wrap.nextDay.date === addDays(day.date, 1)
                    ? "tomorrow"
                    : "next working day",
                meetings: wrap.nextDay.meetings,
              },
            ]
          : []),
      ],
      wrap.calendarColours,
    ),
  );
}

/**
 * Trips in the next four weeks, each as a card with its rows and weather.
 * @param tab The tab that shows the section.
 * @param trips The trips.
 * @returns The section's markup, or an empty string when there is no trip.
 */
export function travelSection(
  tab: Tab,
  trips: readonly TripWeather[] | undefined,
): string {
  if (!trips?.length) return "";
  return section(
    tab,
    "Travel",
    "Trips in the next four weeks",
    "",
    trips
      .map(
        (
          trip,
        ) => `<div class="card"><h3>${esc(trip.name)} <span class="n">${esc(shortDate(trip.from))} to ${esc(shortDate(trip.to))}</span></h3>
    <table><tbody>${[
      ...(trip.details ?? []),
      { label: "Weather", text: trip.weather ?? "Not read." },
    ]
      .map(
        (row) => `<tr><td>${esc(row.label)}</td><td>${esc(row.text)}</td></tr>`,
      )
      .join("")}</tbody></table></div>`,
      )
      .join(""),
  );
}

/** The day grid: hours, meetings, free blocks, all-day events and the calendar key. */
export const calendarStyles = css`
  /* The calendar agenda. */
  .agenda {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0;
    border: 1px solid var(--line);
  }
  .agenda.single {
    grid-template-columns: 1fr;
    max-width: 640px;
  }
  .day {
    background: var(--surface-card);
    padding: 22px 22px 26px;
    box-shadow: 0 0 0 0.5px var(--line);
    min-width: 0;
  }
  .dayhead {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 12px;
  }
  .dayhead h3 {
    margin: 0;
    font-size: 20px;
  }
  .dayhead .n {
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .grid {
    position: relative;
    margin-top: 14px;
  }
  .hr {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px solid var(--line-soft);
  }
  .hr span {
    position: absolute;
    top: -8px;
    left: 0;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-3);
    background: var(--surface-card);
    padding-right: 6px;
  }
  .ev {
    position: absolute;
    border-left: 3px solid;
    padding: 4px 8px;
    overflow: hidden;
    font-size: 13px;
    line-height: 1.3;
  }
  .ev b {
    display: block;
    color: var(--ink);
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ev span {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-2);
  }
  .free {
    position: absolute;
    left: 56px;
    right: 4px;
    border: 1px dashed rgba(76, 195, 138, 0.35);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .free span {
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ok);
  }
  .allday {
    border-left: 3px solid;
    background: var(--bg-2);
    padding: 6px 10px;
    margin-bottom: 8px;
    font-size: 13px;
    color: var(--ink);
  }
  .allday span {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-3);
    margin-left: 6px;
  }
  .clash {
    border-left: 2px solid var(--bad);
    padding: 4px 10px;
    margin-bottom: 10px;
    font-size: 13px;
    color: var(--bad);
  }
  .calkey {
    display: flex;
    gap: 18px;
    flex-wrap: wrap;
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-2);
    margin: 0 0 14px;
  }
  .calkey i {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 6px;
    vertical-align: -1px;
  }
  @media (max-width: 760px) {
    .agenda {
      grid-template-columns: 1fr;
    }
  }
  .ev.short {
    padding-top: 2px;
    padding-bottom: 0;
  }
  .ev.short span {
    display: none;
  }
`;
