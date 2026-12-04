/** A day's meetings drawn as a calendar column, for the day pages. */
import type { Meeting } from "./model.ts";

import {
  clashes,
  freeBlocks,
  GRID_FROM,
  GRID_TO,
  HOUR_PX,
  NO_CLIENT,
  outside,
  place,
} from "./agenda.ts";
import { esc } from "./html.ts";
import { longDate, meetingHours } from "./model.ts";

/** One day of an agenda. */
export interface AgendaDay {
  date: string;
  /** What the day is to the page, such as "today" or "the day ahead". */
  label: string;
  meetings: readonly Meeting[];
  /** Show the stretches of an hour or more with no meeting. */
  free?: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;

function dayColumn(
  day: AgendaDay,
  colours: Readonly<Record<string, string>>,
): string {
  const colour = (calendar: string) => {
    const found = colours[calendar];
    return found && HEX.test(found) ? found : NO_CLIENT;
  };
  const timed = day.meetings.filter((m) => m.start && m.end);
  const hours = Array.from(
    { length: (GRID_TO - GRID_FROM) / 60 + 1 },
    (_, i) =>
      `<div class="hr" style="top:${i * HOUR_PX}px"><span>${String(GRID_FROM / 60 + i).padStart(2, "0")}:00</span></div>`,
  ).join("");
  const strip = [
    ...day.meetings
      .filter((m) => !m.start)
      .map((m) => ({ m, when: "all day" })),
    ...outside(day.meetings).map((m) => ({ m, when: `${m.start}–${m.end}` })),
  ]
    .map(
      ({ m, when }) =>
        `<div class="allday" style="border-left-color:${colour(m.calendar)}">${esc(m.title)} <span>${esc(when)}${m.calendar ? ` · ${esc(m.calendar)}` : ""}</span></div>`,
    )
    .join("");
  const events = place(day.meetings)
    .map(
      (p) =>
        `<div class="ev${p.height < 40 ? " short" : ""}" title="${esc(p.meeting.start)}–${esc(p.meeting.end)} ${esc(p.meeting.title)}" style="top:${p.top}px;height:${p.height}px;left:calc(56px + (100% - 60px)*${p.column}/${p.columns});width:calc((100% - 60px)/${p.columns} - 4px);border-left-color:${colour(p.meeting.calendar)};background:${colour(p.meeting.calendar)}1f"><b>${esc(p.meeting.title)}</b><span>${esc(p.meeting.start)}–${esc(p.meeting.end)}${p.meeting.calendar ? ` · ${esc(p.meeting.calendar)}` : ""}</span></div>`,
    )
    .join("");
  const free = day.free
    ? freeBlocks(day.meetings)
        .map(
          (f) =>
            `<div class="free" style="top:${f.top}px;height:${f.height}px"><span>free ${esc(f.start)}–${esc(f.end)} · ${f.hours} h</span></div>`,
        )
        .join("")
    : "";
  return `<div class="day"><div class="dayhead"><h3>${esc(longDate(day.date))}</h3><span class="n">${esc(day.label)} · ${timed.length} ${timed.length === 1 ? "meeting" : "meetings"} · ${meetingHours(day.meetings)} h</span></div>
  ${strip}${clashes(day.meetings)
    .map((line) => `<div class="clash">${esc(line)}</div>`)
    .join("")}
  <div class="grid" style="height:${((GRID_TO - GRID_FROM) / 60) * HOUR_PX}px">${hours}${free}${events}</div></div>`;
}

/** One or two days side by side, with a key of the calendars shown. */
export function agenda(
  days: readonly AgendaDay[],
  colours: Readonly<Record<string, string>> = {},
): string {
  const calendars = [
    ...new Set(days.flatMap((d) => d.meetings.map((m) => m.calendar))),
  ].filter(Boolean);
  const key = calendars.length
    ? `<div class="calkey">${calendars
        .map(
          (c) =>
            `<span><i style="background:${colours[c] && HEX.test(colours[c]) ? colours[c] : NO_CLIENT}"></i>${esc(c)}</span>`,
        )
        .join("")}</div>`
    : "";
  return `${key}<div class="agenda${days.length === 1 ? " single" : ""}">${days
    .map((day) => dayColumn(day, colours))
    .join("")}</div>`;
}
