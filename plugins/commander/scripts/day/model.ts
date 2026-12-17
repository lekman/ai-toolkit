/**
 * The rules behind /commander:brief and /commander:wrap, with no file or
 * network access: how work is scored and ordered, what a usual day holds,
 * whether a day is overloaded, what moves to which day, and how the
 * stand-up is drafted and checked. The scripts beside this file collect the
 * data and render the page; the model only writes notes and decides the
 * cases these rules mark as unclear.
 */

export type BusinessValue =
  "negative" | "none" | "low" | "medium" | "high" | "veryHigh";
export type Effort = "XS" | "S" | "M" | "L" | "XL";
export type Priority = "high" | "normal" | "low";

/** One task as the task database's search returns it. */
export interface Item {
  id: string;
  title: string;
  clientId: string;
  state: string;
  businessValue?: BusinessValue | null;
  effort?: Effort | null;
  priority?: Priority | null;
  urgency?: "now" | "soon" | "none" | null;
  scheduledFor?: string | null;
  claimedBy?: string | null;
  blocked?: boolean | null;
  trackerKey?: string | null;
  /** The day it has to be finished, YYYY-MM-DD. */
  due?: string | null;
  /** No kind means work. Research keeps the day the owner gave it. */
  kind?: "work" | "admin" | "research" | null;
}

/** A meeting that comes back every week. */
export interface StandingMeeting {
  /** What it is, for the person who reads the config. */
  name?: string;
  /** The days it is held, 1 for Monday to 7 for Sunday. */
  weekdays: number[];
  /** How long it takes on each of those days. */
  hours: number;
}

/** One client's place in the day, from the config file and never from code. */
export interface ClientRule {
  name?: string;
  /** Contracted hours on a working day. Leave out for ad hoc work. */
  hoursPerDay?: number;
  /** Hours agreed for a full week. One client with this set turns the budget load on: see budget.ts. */
  weeklyHours?: number;
  /** Meetings that come back every week and take hours from weeklyHours. */
  standingMeetings?: StandingMeeting[];
  /** The last day the contracted hours apply, YYYY-MM-DD. */
  until?: string;
  /** Days with no work for this client, on top of the operator's own: dates, or ranges with both days included. */
  daysOff?: (string | { from: string; until: string })[];
  /** Lower comes first when two items score the same. */
  rank?: number;
  /** The client's colour in the calendar, such as "#5b9cff". Without it the rank picks one. */
  colour?: string;
}

export interface DayConfig {
  timezone: string;
  workdayHours: number;
  clients: Record<string, ClientRule>;
  /** Hours one task of each effort takes, over DEFAULT_EFFORT_HOURS. Only the budget load reads it. */
  effortHours?: Partial<Record<Effort | "unsized", number>>;
}

/** One day's totals in the capacity log. */
export interface CapacityRow {
  date: string;
  /** 1 is Monday, 7 is Sunday. */
  weekday: number;
  done: number;
  valuePoints: number;
  effortSum: number;
  hours: number;
  meetingHours: number;
  /** The part of meetingHours between WORK_FROM and WORK_TO. Rows from before it was kept have none. */
  workMeetingHours?: number;
  /** True for a row written later by a catch-up wrap. */
  catchUp?: boolean;
}

/** Atlas's scale: what closing a task of each value is worth. */
export const VALUE_POINTS: Readonly<Record<BusinessValue, number>> = {
  negative: 0,
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  veryHigh: 4,
};

/** A rough size for each effort, so efforts can be added up. */
export const EFFORT_POINTS: Readonly<Record<Effort, number>> = {
  XS: 1,
  S: 2,
  M: 3,
  L: 5,
  XL: 8,
};

/** The size counted for a task with no effort set. */
export const UNSIZED_EFFORT = EFFORT_POINTS.M;

/**
 * Value against effort. A copy of PRIORITY_MATRIX in
 * packages/dashboard-schema, because an installed plugin cannot import the
 * package. A test compares the two.
 */
export const PRIORITY_MATRIX: Readonly<
  Record<BusinessValue, Readonly<Record<Effort, Priority>>>
> = {
  veryHigh: { XS: "high", S: "high", M: "high", L: "high", XL: "normal" },
  high: { XS: "high", S: "high", M: "high", L: "normal", XL: "normal" },
  medium: { XS: "high", S: "high", M: "normal", L: "normal", XL: "low" },
  low: { XS: "low", S: "low", M: "low", L: "low", XL: "low" },
  none: { XS: "low", S: "low", M: "low", L: "low", XL: "low" },
  negative: { XS: "low", S: "low", M: "low", L: "low", XL: "low" },
};

const PRIORITY_RANK: Readonly<Record<Priority, number>> = {
  high: 0,
  normal: 1,
  low: 2,
};
const URGENCY_RANK = { now: 0, soon: 1, none: 2 } as const;

export const valuePoints = (item: Pick<Item, "businessValue">) =>
  item.businessValue ? VALUE_POINTS[item.businessValue] : 0;

export const effortPoints = (item: Pick<Item, "effort">) =>
  item.effort ? EFFORT_POINTS[item.effort] : UNSIZED_EFFORT;

/** An item with the numbers the order is built from. */
export interface Scored extends Item {
  value: number;
  effortSize: number;
  /** Value for each point of effort: quick, valuable work scores highest. */
  ratio: number;
  base: Priority;
  /** False when value or effort is missing, so the stored priority was used. */
  sized: boolean;
}

/** The numbers for one item. The server's priority wins when it sent one. */
export function score(item: Item): Scored {
  const sized = !!item.businessValue && !!item.effort;
  const value = valuePoints(item);
  const effortSize = effortPoints(item);
  const base =
    item.priority ??
    (sized ? PRIORITY_MATRIX[item.businessValue!][item.effort!] : "normal");
  return { ...item, value, effortSize, ratio: value / effortSize, base, sized };
}

/**
 * The day's order: priority, then urgency, then value for effort, then the
 * client's rank, then the title. Quick work with high value comes first
 * inside each priority.
 */
export function order(items: readonly Item[], config: DayConfig): Scored[] {
  const clientRank = (id: string) => config.clients[id]?.rank ?? 99;
  return items
    .map(score)
    .sort(
      (a, b) =>
        PRIORITY_RANK[a.base] - PRIORITY_RANK[b.base] ||
        URGENCY_RANK[a.urgency ?? "none"] - URGENCY_RANK[b.urgency ?? "none"] ||
        b.ratio - a.ratio ||
        clientRank(a.clientId) - clientRank(b.clientId) ||
        a.title.localeCompare(b.title),
    );
}

// Days. All dates are YYYY-MM-DD and are handled at noon UTC, so no time
// zone or clock change moves one to its neighbour.

const at = (date: string) => new Date(`${date}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** 1 is Monday, 7 is Sunday. */
export const weekday = (date: string) => at(date).getUTCDay() || 7;

/** The day a number of days after a day. */
export function addDays(date: string, days: number): string {
  const d = at(date);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

// Days off: the operator's holidays, and each client's own days with no work.
// readConfig sets both once from the config.
let daysOff: ReadonlySet<string> = new Set();
let clientDaysOff: ReadonlyMap<string, ReadonlySet<string>> = new Map();

/**
 * Set the days off, YYYY-MM-DD, and each client's own by client id. The first
 * are no working day for anything below, the second for that client's work.
 */
export function setDaysOff(
  dates: Iterable<string>,
  perClient: Readonly<Record<string, Iterable<string>>> = {},
): void {
  daysOff = new Set(dates);
  clientDaysOff = new Map(
    Object.entries(perClient).map(([id, days]) => [id, new Set(days)]),
  );
}

/** Whether a day is one of the operator's days off. */
export const isDayOff = (date: string) => daysOff.has(date);

/** Whether a day is one of a client's own days off. */
export const isClientDayOff = (date: string, clientId: string) =>
  !!clientDaysOff.get(clientId)?.has(date);

/** Monday to Friday, and not a day off. With a client, not one of that client's days off either. */
export const isWorkingDay = (date: string, clientId?: string) =>
  weekday(date) <= 5 &&
  !daysOff.has(date) &&
  !(clientId !== undefined && isClientDayOff(date, clientId));

/**
 * The next block of days off that ends on or after a day: its first and last
 * day off, and the working day after it. Weekends inside the block join it,
 * so a holiday on each side of a weekend is one block. Null when none is set.
 */
export function nextDaysOff(
  date: string,
): { from: string; until: string; back: string } | null {
  const first = [...daysOff].sort().find((d) => d >= date);
  if (!first) return null;
  let until = first;
  for (let d = addDays(first, 1); !isWorkingDay(d); d = addDays(d, 1))
    if (daysOff.has(d)) until = d;
  return { from: first, until, back: nextWorkingDay(until) };
}

/** The next working day after a day, for one client when it is given. */
export function nextWorkingDay(date: string, clientId?: string): string {
  let d = addDays(date, 1);
  while (!isWorkingDay(d, clientId)) d = addDays(d, 1);
  return d;
}

/** How many working days ahead the plan looks for room. */
const TARGET_DAYS = 3;

/** The days a client's task that does not fit can go to, nearest first. */
export function targetDays(date: string, clientId?: string): string[] {
  const days: string[] = [];
  while (days.length < TARGET_DAYS)
    days.push(nextWorkingDay(days.at(-1) ?? date, clientId));
  return days;
}

/** The working days after `from` up to and including `to`, oldest first. */
export function workingDaysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1))
    if (isWorkingDay(d)) out.push(d);
  return out;
}

/** Today's date in a time zone. */
export function today(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** "Friday 4 December 2026". */
export function longDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  })
    .format(at(date))
    .replace(",", "");
}

/** "21 Dec". */
const dayMonth = (date: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  }).format(at(date));

/**
 * One line on days off for the top of the brief: "Day off, back 6 Jan" on
 * a day off, else the next block, as "Off 21 Dec to 5 Jan, back 6 Jan".
 * Null when no day off lies ahead.
 */
export function daysOffLine(date: string): string | null {
  if (isDayOff(date)) return `Day off, back ${dayMonth(nextWorkingDay(date))}.`;
  const block = nextDaysOff(date);
  if (!block) return null;
  const span =
    block.from === block.until
      ? dayMonth(block.from)
      : `${dayMonth(block.from)} to ${dayMonth(block.until)}`;
  return `Off ${span}, back ${dayMonth(block.back)}.`;
}

/** "Fri 4 Dec". */
export function shortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  })
    .format(at(date))
    .replace(",", "");
}

// Capacity.

/** The middle value, or 0 for no values. */
export function median(numbers: readonly number[]): number {
  if (!numbers.length) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** What a usual day holds, and which days that was measured from. */
export interface Usual {
  basis: "weekday" | "all days";
  days: number;
  done: number;
  valuePoints: number;
  effortSum: number;
  meetingHours: number;
  /** Hours of meetings in working hours, which is what load() compares today with. */
  workMeetingHours?: number;
}

/** The fewest past days of one weekday that make a usual day. */
export const MIN_WEEKDAY_ROWS = 3;
/** The fewest past days of any weekday that make a usual day. */
export const MIN_ROWS = 5;

/**
 * The usual day for a weekday: the median of that weekday's past days, or
 * of all past days when there are too few of that weekday, or null when the
 * log is too thin to say. Days with nothing done are left out, because they
 * are days off and not capacity.
 */
export function usual(rows: readonly CapacityRow[], day: number): Usual | null {
  const worked = rows.filter((r) => r.done > 0);
  const same = worked.filter((r) => r.weekday === day);
  const from =
    same.length >= MIN_WEEKDAY_ROWS
      ? { basis: "weekday" as const, rows: same }
      : worked.length >= MIN_ROWS
        ? { basis: "all days" as const, rows: worked }
        : null;
  if (!from) return null;
  return {
    basis: from.basis,
    days: from.rows.length,
    done: median(from.rows.map((r) => r.done)),
    valuePoints: median(from.rows.map((r) => r.valuePoints)),
    effortSum: median(from.rows.map((r) => r.effortSum)),
    meetingHours: median(from.rows.map((r) => r.meetingHours)),
    workMeetingHours: median(
      from.rows.map((r) => r.workMeetingHours ?? r.meetingHours),
    ),
  };
}

export type Verdict = "overloaded" | "full" | "room" | "unknown";

/** Planned effort above this share of capacity is overloaded. */
export const OVERLOADED_ABOVE = 1.2;
/** Planned effort below this share of capacity leaves room. */
export const ROOM_BELOW = 0.8;

export interface Load {
  verdict: Verdict;
  /** Effort points planned for the day. */
  planned: number;
  /** Effort points the day has room for: what a usual day closes, or what the budget's hours hold. */
  capacity: number | null;
  /** planned / capacity. */
  ratio: number | null;
  reason: string;
  /** The hours behind the numbers, when they come from the clients' weekly hours. */
  budget?: Budget;
}

/** One client's week, in hours. */
export interface ClientBudget {
  clientId: string;
  name: string;
  /** Agreed for this week, less the days off and the days after the contract ends. */
  weekly: number;
  /** Logged this week, as the finance pack has it. */
  logged: number;
  /** Standing meetings still to come this week, today's included. */
  meetings: number;
  /** weekly less logged and meetings, and never below 0. */
  left: number;
  /** The share of what is left that falls on today. */
  today: number;
  /** Hours of work planned for today. */
  planned: number;
}

/** The day against the clients' weekly hours. */
export interface Budget {
  clients: ClientBudget[];
  /** Hours of today left for clients with no weekly hours. */
  other: number;
  /** Hours of work planned for today, over every client. */
  planned: number;
  /** Hours of work today has room for. */
  capacity: number;
}

/** The verdict for a share of capacity. No capacity at all is overloaded. */
export const verdictOf = (planned: number, ratio: number | null): Verdict =>
  planned <= 0
    ? "room"
    : ratio === null || ratio > OVERLOADED_ABOVE
      ? "overloaded"
      : ratio < ROOM_BELOW
        ? "room"
        : "full";

/**
 * Whether the day is overloaded. Capacity is the usual effort for the
 * weekday, scaled by the hours meetings leave today against the hours they
 * usually leave. Effort is compared, not the number of tasks, because the
 * count swings from day to day.
 */
export function load(
  planned: number,
  usualDay: Usual | null,
  meetingHours: number,
  workdayHours: number,
): Load {
  if (!usualDay || usualDay.effortSum <= 0)
    return {
      verdict: "unknown",
      planned,
      capacity: null,
      ratio: null,
      reason: "The capacity log is too thin to say what a usual day holds.",
    };
  const freeToday = Math.max(0, workdayHours - meetingHours);
  const freeUsually = Math.max(
    1,
    workdayHours - (usualDay.workMeetingHours ?? usualDay.meetingHours),
  );
  const capacity =
    Math.round(usualDay.effortSum * (freeToday / freeUsually) * 10) / 10;
  const ratio =
    capacity > 0 ? Math.round((planned / capacity) * 100) / 100 : null;
  const verdict = verdictOf(planned, ratio);
  const basis =
    usualDay.basis === "weekday"
      ? `${usualDay.days} past days of this weekday`
      : `${usualDay.days} past days of any weekday`;
  return {
    verdict,
    planned,
    capacity,
    ratio,
    reason: `Planned effort ${planned} against a usual ${capacity} (${basis}, ${meetingHours} h of meetings today).`,
  };
}

/**
 * Whether an item is in someone else's hands: a session has claimed it, or it
 * is blocked. No plan moves one, and it takes nothing from the day.
 */
export const isHeld = (item: Pick<Item, "claimedBy" | "blocked">) =>
  !!item.claimedBy || !!item.blocked;

/**
 * Whether the day is its client's day off, so the item should be done on
 * another day. What is due within two working days stays, and so does
 * research, because the owner gave it its day.
 */
export const isOffToday = (
  item: Pick<Item, "clientId" | "urgency" | "kind">,
  day: string,
) =>
  isClientDayOff(day, item.clientId) &&
  item.urgency !== "now" &&
  item.kind !== "research";

/**
 * The effort an item puts on a day. A held item puts none, and neither does
 * one whose client has the day off. Research counts
 * only on the day the owner gave it. Research left open from an earlier day is
 * not rolled forward, so it does not load today.
 */
export const effortOn = (
  item: Pick<
    Scored,
    | "effortSize"
    | "kind"
    | "scheduledFor"
    | "claimedBy"
    | "blocked"
    | "clientId"
    | "urgency"
  >,
  day: string,
) =>
  isHeld(item) ||
  isOffToday(item, day) ||
  (item.kind === "research" && item.scheduledFor !== day)
    ? 0
    : item.effortSize;

/** An item that the plan keeps today, or moves to another day. */
export interface Planned extends Scored {
  position: number;
  /** The day it should move to, or null to keep it today. */
  moveTo: string | null;
  why: string;
}

/** How plan() measures what fits. Without one, effort points fill one day. */
export interface Fit {
  /** What an item takes, in the unit of `room`. */
  size: (item: Scored) => number;
  /** The part of the day an item fills, as a key of `room`. */
  part: (item: Scored) => string;
  /** What each part has room for. A part with no entry has none. */
  room: Readonly<Record<string, number>>;
  /** Why an item that does not fit should move. */
  why: string;
  /**
   * Which item stays although it is larger than what is left: the first of
   * the day, or the first of each part that has any room. Without it, work
   * larger than one day's share would move on every day.
   */
  oversized: "first of day" | "first of part";
}

/**
 * Keep the day's order until its effort reaches capacity, and move the rest.
 * An item due within two working days stays whatever the load, and its
 * effort counts before anything else is kept. Each moved
 * item goes to the lightest of its client's next three working days, counting
 * what is already planned there and what this plan has just put there, and never
 * to a day after it is due. On a client's day off all of that client's other work
 * moves. A held item keeps its day. A
 * research item is never moved, because only the owner gives research a
 * day. It keeps that day, and its effort counts. A `fit` splits the day into
 * parts, such as one for each client, and each part fills on its own.
 */
export function plan(
  ordered: readonly Scored[],
  capacity: number | null,
  day: string,
  plannedByDay: Readonly<Record<string, number>> = {},
  fit: Fit = {
    size: (item) => item.effortSize,
    part: () => "",
    room: { "": capacity ?? 0 },
    why: "Beyond the day's usual capacity.",
    oversized: "first of day",
  },
): Planned[] {
  const later: Record<string, number> = { ...plannedByDay };
  const loadOn = (d: string) => later[d] ?? 0;
  // What is due, and research, stay whatever the load, so their effort is
  // taken first.
  const used: Record<string, number> = {};
  let kept = false;
  const take = (item: Scored) => {
    used[fit.part(item)] = (used[fit.part(item)] ?? 0) + fit.size(item);
    kept = true;
  };
  for (const item of ordered)
    if (
      (item.urgency === "now" || item.kind === "research") &&
      effortOn(item, day) > 0
    )
      take(item);
  return ordered.map((item, i) => {
    const base = { ...item, position: i + 1 };
    if (isHeld(item))
      return {
        ...base,
        moveTo: null,
        why: item.claimedBy
          ? `Claimed by ${item.claimedBy}.`
          : "Blocked: it waits on someone.",
      };
    const off = isOffToday(item, day);
    if (capacity === null && !off)
      return { ...base, moveTo: null, why: "No capacity to compare with." };
    if (item.urgency === "now") {
      return { ...base, moveTo: null, why: "Due within two working days." };
    }
    if (item.kind === "research") {
      return {
        ...base,
        moveTo: null,
        why: "Research keeps the day the owner gave it.",
      };
    }
    const part = fit.part(item);
    const room = fit.room[part] ?? 0;
    const filled = used[part] ?? 0;
    const first =
      fit.oversized === "first of day" ? !kept : filled === 0 && room > 0;
    if (!off && (filled + fit.size(item) <= room || first)) {
      take(item);
      return { ...base, moveTo: null, why: "Fits in the day." };
    }
    const inTime = targetDays(day, item.clientId).filter(
      (t) => !item.due || t <= item.due,
    );
    if (!inTime.length) {
      if (!off) take(item);
      return { ...base, moveTo: null, why: "Due before the next free day." };
    }
    const target = inTime.reduce((a, b) => (loadOn(b) < loadOn(a) ? b : a));
    later[target] = loadOn(target) + item.effortSize;
    return {
      ...base,
      moveTo: target,
      why: off ? "The client's day off." : fit.why,
    };
  });
}

/**
 * Whether the evening wrap moves an open item on to the next working day.
 * Research stays on the day the owner gave it, because only the owner
 * schedules research.
 */
export const rollsForward = (item: Pick<Item, "kind">) =>
  item.kind !== "research";

/**
 * The day the evening wrap moves an open item to: its client's next working
 * day. Null when only that client's days off would carry the item past the
 * day it is due, so the item keeps its day.
 */
export function wrapTarget(
  item: Pick<Item, "clientId" | "due">,
  date: string,
): string | null {
  const to = nextWorkingDay(date, item.clientId);
  const late = !!item.due && item.due > date && item.due < to;
  return late && to > nextWorkingDay(date) ? null : to;
}

/** Planned effort for each client today, against its contracted hours. */
export function clientLoad(
  items: readonly Planned[],
  config: DayConfig,
  day: string,
): {
  clientId: string;
  name: string;
  items: number;
  effort: number;
  hours: number | null;
}[] {
  const ids = [
    ...new Set([
      ...Object.keys(config.clients),
      ...items.map((i) => i.clientId),
    ]),
  ];
  return ids
    .map((clientId) => {
      const rule = config.clients[clientId] ?? {};
      const mine = items.filter((i) => i.clientId === clientId && !i.moveTo);
      const contracted =
        rule.hoursPerDay !== undefined &&
        (!rule.until || day <= rule.until) &&
        !isClientDayOff(day, clientId);
      return {
        clientId,
        name: rule.name ?? clientId,
        items: mine.length,
        effort: mine.reduce((sum, i) => sum + effortOn(i, day), 0),
        hours: contracted ? rule.hoursPerDay! : null,
      };
    })
    .filter((c) => c.items > 0 || c.hours !== null)
    .sort(
      (a, b) =>
        (config.clients[a.clientId]?.rank ?? 99) -
          (config.clients[b.clientId]?.rank ?? 99) ||
        a.name.localeCompare(b.name),
    );
}

/** The contracted hours that apply on a working day, over all clients. */
export function contractedHours(config: DayConfig, day: string): number {
  if (!isWorkingDay(day)) return 0;
  return Object.entries(config.clients).reduce(
    (sum, [id, rule]) =>
      sum +
      (rule.hoursPerDay !== undefined &&
      (!rule.until || day <= rule.until) &&
      !isClientDayOff(day, id)
        ? rule.hoursPerDay
        : 0),
    0,
  );
}

// Meetings.

export interface Meeting {
  /** "13:00", or null for an all-day event. */
  start: string | null;
  end: string | null;
  title: string;
  calendar: string;
  hours: number;
}

/**
 * The meetings in the text that planner's ics-today.ts prints: lines such as
 * "  13:00–14:00  Sync  [Acme]" and "  all-day  Reminder  [Acme]" under a
 * "Meetings:" heading. An all-day event takes no hours.
 */
export function parseMeetings(text: string): Meeting[] {
  const out: Meeting[] = [];
  let inMeetings = false;
  for (const line of text.split("\n")) {
    if (/^\S/.test(line)) {
      inMeetings = /^Meetings\b/i.test(line);
      continue;
    }
    if (!inMeetings) continue;
    const timed =
      /^\s+(\d{2}:\d{2})[–-](\d{2}:\d{2})\s+(.*?)(?:\s+\[([^\]]*)\])?\s*$/.exec(
        line,
      );
    if (timed) {
      const [h1, m1] = timed[1]!.split(":").map(Number);
      const [h2, m2] = timed[2]!.split(":").map(Number);
      const minutes = h2! * 60 + m2! - (h1! * 60 + m1!);
      out.push({
        start: timed[1]!,
        end: timed[2]!,
        title: timed[3]!.trim(),
        calendar: timed[4] ?? "",
        hours: Math.max(0, Math.round((minutes / 60) * 100) / 100),
      });
      continue;
    }
    const allDay = /^\s+all-day\s+(.*?)(?:\s+\[([^\]]*)\])?\s*$/.exec(line);
    if (allDay)
      out.push({
        start: null,
        end: null,
        title: allDay[1]!.trim(),
        calendar: allDay[2] ?? "",
        hours: 0,
      });
  }
  return out;
}

/** The start and end of working hours, in minutes from midnight. */
export const WORK_FROM = 8 * 60;
export const WORK_TO = 17 * 60;

/**
 * Hours in meetings, counting overlapping meetings once. Only the time
 * between `from` and `to` counts, in minutes from midnight, so an evening
 * event takes nothing from working hours when those are given.
 */
export function meetingHours(
  meetings: readonly Meeting[],
  from = 0,
  to = 24 * 60,
): number {
  const spans = meetings
    .filter((m) => m.start && m.end)
    .map((m) => {
      const minutes = (t: string) =>
        Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
      return [
        Math.max(from, minutes(m.start!)),
        Math.min(to, minutes(m.end!)),
      ] as [number, number];
    })
    .filter(([start, stop]) => stop > start)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let end = -1;
  for (const [start, stop] of spans) {
    if (stop <= end) continue;
    total += stop - Math.max(start, end);
    end = stop;
  }
  return Math.round((total / 60) * 100) / 100;
}

// The stand-up.

export type Virtue = "wisdom" | "justice" | "courage" | "temperance";
export type Kept = "Yes" | "No" | "Partial" | "Unclear";

/** One commitment, tied to a task when it was drafted from one. */
export interface StandupPromise {
  text: string;
  taskId?: string;
}

/** The stand-up stored with a day, in the stoic stand-up's five sections. */
export interface Standup {
  yesterdaysGood: string;
  intention: string;
  virtue: Virtue;
  promiseKept: { answer: Kept | "No promise"; evidence: string };
  impediment: string;
  coordination: string;
  promises: StandupPromise[];
  /** False until the operator confirms or edits the draft. */
  confirmed: boolean;
}

/**
 * Judge yesterday's promises against the tasks done since. A promise tied
 * to a task is kept when that task is done. A promise with no task cannot
 * be judged by rule, so the answer is Unclear and the model decides.
 */
export function promiseKept(
  promises: readonly StandupPromise[] | undefined,
  doneIds: ReadonlySet<string>,
  confirmed: boolean,
): Standup["promiseKept"] {
  if (!promises?.length)
    return {
      answer: "No promise",
      evidence: "No promise was recorded for yesterday.",
    };
  const tied = promises.filter((p) => p.taskId);
  const note = confirmed
    ? ""
    : " The promise was a draft that was never confirmed.";
  if (tied.length < promises.length)
    return {
      answer: "Unclear",
      evidence: `${promises.length - tied.length} of ${promises.length} promises name no task, so the evidence has to be read.${note}`,
    };
  const kept = tied.filter((p) => doneIds.has(p.taskId!));
  const answer: Kept =
    kept.length === tied.length ? "Yes" : kept.length ? "Partial" : "No";
  return {
    answer,
    evidence: `${kept.length} of ${tied.length} promised tasks are done.${note}`,
  };
}

/**
 * A draft stand-up from the day's plan. The virtue follows the day:
 * temperance when it is overloaded, justice when the first item serves a
 * client, and wisdom otherwise. Courage is left to the operator, because no
 * rule can tell a hard conversation from a task title.
 */
export function draftStandup(input: {
  planned: readonly Planned[];
  verdict: Verdict;
  homeClientId?: string;
  yesterdayDone: readonly { title: string; value: number }[];
  yesterdayPromises?: readonly StandupPromise[];
  yesterdayConfirmed?: boolean;
  doneIds: ReadonlySet<string>;
  meetingHours: number;
}): Standup {
  const keep = input.planned.filter((p) => !p.moveTo && !isHeld(p));
  const moved = input.planned.filter((p) => p.moveTo).length;
  const first = keep[0];
  const best = [...input.yesterdayDone].sort((a, b) => b.value - a.value)[0];
  const virtue: Virtue =
    input.verdict === "overloaded"
      ? "temperance"
      : first && first.clientId !== input.homeClientId
        ? "justice"
        : "wisdom";
  const reason: Record<Virtue, string> = {
    temperance: "practising temperance by holding the day to what fits",
    justice: "practising justice by giving a client what was promised",
    wisdom: "practising wisdom by doing the most valuable work first",
    courage: "practising courage",
  };
  return {
    yesterdaysGood: best
      ? `Closed "${best.title}".`
      : "Nothing was recorded as done on the last working day.",
    intention: first
      ? `I will finish "${first.title}" before anything else; ${reason[virtue]}.`
      : "Nothing is planned for today.",
    virtue,
    promiseKept: promiseKept(
      input.yesterdayPromises,
      input.doneIds,
      input.yesterdayConfirmed ?? false,
    ),
    impediment:
      input.verdict === "overloaded"
        ? `The day holds more than it has room for; ${moved} items are proposed for later days.`
        : input.meetingHours >= 3
          ? `${input.meetingHours} hours of meetings leave short blocks; the first item goes before the first meeting.`
          : "No obstacle is foreseen from the plan or the calendar.",
    coordination: "Working solo today; no follow-up is requested.",
    promises: keep
      .slice(0, 2)
      .map((p) => ({ text: `Finish "${p.title}".`, taskId: p.id })),
    confirmed: false,
  };
}
