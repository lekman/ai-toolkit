/**
 * The day's load against the hours agreed with each client: the week's hours
 * less what is logged, less the standing meetings still to come, shared over
 * the working days that are left. It replaces the usual day of past effort
 * as soon as one client in day.json has `weeklyHours`. No file or network
 * access.
 */
import {
  addDays,
  type Budget,
  type ClientBudget,
  type ClientRule,
  type DayConfig,
  type Effort,
  EFFORT_POINTS,
  effortOn,
  type Fit,
  isWorkingDay,
  type Load,
  type Scored,
  verdictOf,
  weekday,
} from "./model.ts";

/**
 * Hours one task of each effort takes, the same as planner's morning plan
 * counts. A task with no effort counts as a medium one.
 */
export const DEFAULT_EFFORT_HOURS: Readonly<
  Record<Effort | "unsized", number>
> = { XS: 0.5, S: 1, M: 3, L: 6, XL: 12, unsized: 3 };

/** The part of the day that work for clients with no weekly hours fills. */
const OTHER = "";

const round = (n: number) => Math.round(n * 100) / 100;

/** Whether the load is judged on weekly hours: at least one client has them. */
export const hasBudget = (config: DayConfig) =>
  Object.values(config.clients).some((rule) => rule.weeklyHours !== undefined);

/** The Monday of a day's week. */
export const weekStart = (date: string) => addDays(date, 1 - weekday(date));

/** The hours one item takes. */
export const itemHours = (item: Pick<Scored, "effort">, config: DayConfig) => {
  const hours = { ...DEFAULT_EFFORT_HOURS, ...config.effortHours };
  return hours[item.effort ?? "unsized"];
};

/**
 * The hours logged this week, by client id, from the finance pack's
 * `hoursByClientWeek`: `[{ "weekStart": "2026-12-14", "client": "Acme",
 * "hours": 12 }]`. A client is matched by its id or its name. Null when the
 * pack has no such list. `unknown` names the clients that match none.
 */
export function loggedThisWeek(
  pack: Readonly<Record<string, unknown>> | null,
  config: DayConfig,
  date: string,
): { byClient: Record<string, number>; unknown: string[] } | null {
  const list = pack?.hoursByClientWeek;
  if (!Array.isArray(list)) return null;
  const same = (a: string, b: string) =>
    a.trim().toLowerCase() === b.trim().toLowerCase();
  const monday = weekStart(date);
  const byClient: Record<string, number> = {};
  const unknown = new Set<string>();
  for (const row of list as ({
    weekStart?: unknown;
    client?: unknown;
    hours?: unknown;
  } | null)[]) {
    const hours = Number(row?.hours);
    if (row?.weekStart !== monday || !Number.isFinite(hours)) continue;
    const client = String(row.client ?? "");
    const id = Object.entries(config.clients).find(
      ([key, rule]) => same(key, client) || same(rule.name ?? key, client),
    )?.[0];
    if (id) byClient[id] = (byClient[id] ?? 0) + hours;
    else unknown.add(client);
  }
  return { byClient, unknown: [...unknown] };
}

/** One client's week, or null when no weekly hours apply to it. */
function clientWeek(
  clientId: string,
  rule: ClientRule,
  date: string,
  logged: number,
): Omit<ClientBudget, "planned"> | null {
  const full =
    rule.weeklyHours ??
    (rule.hoursPerDay === undefined ? undefined : rule.hoursPerDay * 5);
  if (full === undefined) return null;
  const monday = weekStart(date);
  // Days off and the days after the contract ends take their fifth of the week away.
  const days = [0, 1, 2, 3, 4]
    .map((n) => addDays(monday, n))
    .filter((d) => isWorkingDay(d) && (!rule.until || d <= rule.until));
  if (!days.length) return null;
  const ahead = days.filter((d) => d >= date);
  const weekly = round((full * days.length) / 5);
  // A meeting that has been held is in the logged hours, so only those to come count.
  const meetings = (rule.standingMeetings ?? []).reduce(
    (sum, m) =>
      sum +
      m.hours * ahead.filter((d) => m.weekdays.includes(weekday(d))).length,
    0,
  );
  const left = Math.max(0, weekly - logged - meetings);
  return {
    clientId,
    name: rule.name ?? clientId,
    weekly,
    logged: round(logged),
    meetings: round(meetings),
    left: round(left),
    today: ahead.includes(date) ? round(left / ahead.length) : 0,
  };
}

/**
 * The day's load in hours, and how plan() fills it. Each client with weekly
 * hours has its own share of today. The shares never add up to more than the
 * meetings in working hours leave free, and what they do not take is for
 * clients with no weekly hours. The counts stay in effort points as well, so
 * a reader of the day's file sees the same unit as before.
 */
export function budgetLoad(input: {
  ordered: readonly Scored[];
  config: DayConfig;
  date: string;
  /** Hours of meetings between the start and the end of work today. */
  meetingHours: number;
  /** Hours logged this week, by client id. */
  logged: Readonly<Record<string, number>>;
}): { load: Load; fit: Fit } {
  const { ordered, config, date } = input;
  const hoursOf = (item: Scored) =>
    effortOn(item, date) > 0 ? itemHours(item, config) : 0;
  const free = Math.max(0, config.workdayHours - input.meetingHours);

  const weeks = Object.entries(config.clients)
    .map(([id, rule]) => clientWeek(id, rule, date, input.logged[id] ?? 0))
    .filter((week) => week !== null);
  const asked = weeks.reduce((sum, week) => sum + week.today, 0);
  const scale = asked > free ? free / asked : 1;
  const clients: ClientBudget[] = weeks.map((week) => ({
    ...week,
    today: round(week.today * scale),
    planned: round(
      ordered
        .filter((item) => item.clientId === week.clientId)
        .reduce((sum, item) => sum + hoursOf(item), 0),
    ),
  }));
  const room: Record<string, number> = Object.fromEntries(
    clients.map((c) => [c.clientId, c.today]),
  );
  const part = (item: Scored) =>
    item.clientId in room ? item.clientId : OTHER;

  const shared = clients.reduce((sum, c) => sum + c.today, 0);
  const other = round(Math.max(0, free - shared));
  const planned = round(ordered.reduce((sum, i) => sum + hoursOf(i), 0));
  const points = ordered.reduce((sum, i) => sum + effortOn(i, date), 0);
  // Time for other clients counts only when there is such work to fill it.
  const capacity = round(
    shared + (ordered.some((item) => part(item) === OTHER) ? other : 0),
  );
  const ratio = capacity > 0 ? round(planned / capacity) : null;
  const pointsPerHour =
    planned > 0 ? points / planned : EFFORT_POINTS.M / DEFAULT_EFFORT_HOURS.M;
  const budget: Budget = { clients, other, planned, capacity };
  return {
    load: {
      verdict: verdictOf(planned, ratio),
      planned: points,
      capacity: Math.round(capacity * pointsPerHour * 10) / 10,
      ratio,
      reason: `${planned} h of work planned against ${capacity} h left for today, from the weekly hours less what is logged and the standing meetings (${input.meetingHours} h of meetings in working hours today).`,
      budget,
    },
    fit: {
      size: hoursOf,
      part,
      room: { ...room, [OTHER]: other },
      why: "Beyond the client's hours left this week.",
      oversized: "first of part",
    },
  };
}
