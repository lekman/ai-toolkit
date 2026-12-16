/**
 * A day's meetings laid out as a calendar column: where each one sits, which
 * ones clash, and where an hour or more is free. Times are minutes from
 * midnight.
 */
import type { ClientRule, Meeting } from "./model.ts";

import { WORK_FROM, WORK_TO } from "./model.ts";

/** The grid runs from 07:00 to 18:00. */
export const GRID_FROM = 7 * 60;
export const GRID_TO = 18 * 60;
/** One hour's height on the page, in pixels. */
export const HOUR_PX = 56;

const minutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

const clock = (at: number) =>
  `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;

interface Span {
  meeting: Meeting;
  from: number;
  to: number;
}

/** The meetings with a start and an end after it, earliest first. */
function timed(meetings: readonly Meeting[]): Span[] {
  return meetings
    .filter((m) => m.start && m.end)
    .map((m) => ({ meeting: m, from: minutes(m.start!), to: minutes(m.end!) }))
    .filter((s) => s.to > s.from)
    .sort((a, b) => a.from - b.from || b.to - a.to);
}

/** A meeting's box in the grid. */
export interface Placed {
  meeting: Meeting;
  /** Pixels from the top of the grid. */
  top: number;
  height: number;
  /** Its column among the meetings it overlaps, from 0. */
  column: number;
  /** How many columns that group of meetings takes. */
  columns: number;
}

/** The shortest box, so a 15-minute meeting still shows its title. */
const MIN_HEIGHT = 19;

/**
 * The meetings inside the grid's hours, with overlapping ones side by side.
 * A meeting that starts before the grid or ends after it is cut at the edge.
 */
export function place(meetings: readonly Meeting[]): Placed[] {
  const spans = timed(meetings).filter(
    (s) => s.to > GRID_FROM && s.from < GRID_TO,
  );
  const out: Placed[] = [];
  let group: { span: Span; column: number }[] = [];
  let groupEnd = -1;
  const close = () => {
    const columns = Math.max(0, ...group.map((g) => g.column)) + 1;
    for (const { span, column } of group) {
      const from = Math.max(span.from, GRID_FROM);
      const to = Math.min(span.to, GRID_TO);
      out.push({
        meeting: span.meeting,
        top: Math.round(((from - GRID_FROM) / 60) * HOUR_PX),
        height: Math.max(
          MIN_HEIGHT,
          Math.round(((to - from) / 60) * HOUR_PX) - 3,
        ),
        column,
        columns,
      });
    }
    group = [];
  };
  for (const span of spans) {
    if (group.length && span.from >= groupEnd) close();
    // The first column whose last meeting has ended takes this one.
    const ends: number[] = [];
    for (const g of group)
      ends[g.column] = Math.max(ends[g.column] ?? 0, g.span.to);
    let column = ends.findIndex((end) => end <= span.from);
    if (column < 0) column = ends.length;
    group.push({ span, column });
    groupEnd = Math.max(groupEnd, span.to);
  }
  if (group.length) close();
  return out;
}

/** Timed meetings outside the grid's hours, which the page lists above it. */
export const outside = (meetings: readonly Meeting[]) =>
  timed(meetings)
    .filter((s) => s.to <= GRID_FROM || s.from >= GRID_TO)
    .map((s) => s.meeting);

/** One line for each pair of meetings that overlap, such as "Clash 14:00: A and B". */
export function clashes(meetings: readonly Meeting[]): string[] {
  const spans = timed(meetings);
  const out: string[] = [];
  spans.forEach((a, i) => {
    for (const b of spans.slice(i + 1))
      if (b.from < a.to)
        out.push(
          `Clash ${clock(b.from)}: ${a.meeting.title} and ${b.meeting.title}`,
        );
  });
  return out;
}

/** A stretch with no meeting. */
export interface Free {
  start: string;
  end: string;
  /** Pixels from the top of the grid. */
  top: number;
  height: number;
  hours: number;
}

/** Stretches of `least` minutes or more with no meeting, between two times of the day. */
export function freeBlocks(
  meetings: readonly Meeting[],
  from = WORK_FROM,
  to = WORK_TO,
  least = 60,
): Free[] {
  const out: Free[] = [];
  const add = (start: number, end: number) => {
    if (end - start < least) return;
    out.push({
      start: clock(start),
      end: clock(end),
      top: Math.round(((start - GRID_FROM) / 60) * HOUR_PX),
      height: Math.round(((end - start) / 60) * HOUR_PX) - 3,
      hours: Math.round(((end - start) / 60) * 100) / 100,
    });
  };
  let at = from;
  for (const span of timed(meetings)) {
    if (span.to <= at) continue;
    if (span.from >= to) break;
    add(at, Math.min(span.from, to));
    at = Math.max(at, span.to);
  }
  add(at, to);
  return out;
}

/** Colours for clients that set none, by rank. */
export const PALETTE = [
  "#ff4646",
  "#5b9cff",
  "#4cc38a",
  "#e0a43a",
  "#b48cff",
] as const;

/** The colour of a calendar that belongs to no client. */
export const NO_CLIENT = "#7e838d";

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * A colour for each calendar name. A calendar belongs to the client whose id
 * or name it equals, or whose name starts with it ("Acme" for "Acme Group").
 * The client's `colour` is used, or one from the palette by its rank.
 */
export function calendarColours(
  calendars: readonly string[],
  clients: Readonly<Record<string, ClientRule & { colour?: string }>>,
): Record<string, string> {
  const ranked = Object.entries(clients).sort(
    ([a, x], [b, y]) =>
      (x.rank ?? Infinity) - (y.rank ?? Infinity) || a.localeCompare(b),
  );
  const out: Record<string, string> = {};
  for (const calendar of new Set(calendars)) {
    const wanted = calendar.trim().toLowerCase();
    if (!wanted) continue;
    const at = ranked.findIndex(([id, rule]) => {
      const name = (rule.name ?? "").toLowerCase();
      return (
        id.toLowerCase() === wanted ||
        name === wanted ||
        name.startsWith(`${wanted} `) ||
        wanted.startsWith(`${name} `)
      );
    });
    const colour = ranked[at]?.[1].colour;
    out[calendar] =
      at < 0
        ? NO_CLIENT
        : colour && HEX.test(colour)
          ? colour
          : PALETTE[at % PALETTE.length]!;
  }
  return out;
}
