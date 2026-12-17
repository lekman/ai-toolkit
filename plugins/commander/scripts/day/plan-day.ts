/**
 * One day's plan: the open work scheduled up to the day, in order, the load
 * against the hours there are, and what should move to which day. The brief
 * shows it and the morning plan carries it out, so the two cannot disagree.
 * It reads the task database, the calendars and the finance pack, and
 * changes nothing.
 */
import { budgetLoad, hasBudget, loggedThisWeek } from "./budget.ts";
import {
  badDaysOff,
  calendarText,
  calendarWarnings,
  type Config,
  openItems,
  outOfScope,
  readAdminPack,
  withWorkMeetings,
} from "./io.ts";
import {
  addDays,
  type CapacityRow,
  effortOn,
  effortPoints,
  isDayOff,
  isHeld,
  isWorkingDay,
  type Item,
  load,
  type Load,
  type Meeting,
  meetingHours,
  order,
  parseMeetings,
  plan,
  type Planned,
  targetDays,
  usual,
  type Usual,
  weekday,
  WORK_FROM,
  WORK_TO,
} from "./model.ts";

/** States that are work to do. The rest wait on a review, a merge or a release. */
export const TO_DO: ReadonlySet<string> = new Set(["todo", "doing"]);

/** The working day before a day. */
function previousWorkingDay(date: string): string {
  let d = addDays(date, -1);
  while (!isWorkingDay(d)) d = addDays(d, -1);
  return d;
}

export interface DayPlan {
  load: Load;
  /** The day's work in order, with the day each item should move to. */
  planned: Planned[];
  /** Items scheduled up to the day that wait on a review, a merge or a release. */
  inReview: Item[];
  usualDay: Usual | null;
  meetings: Meeting[];
  /** Hours of meetings over the whole day. */
  meetingHours: number;
  /** The finance pack for the day, or for the working day before. */
  pack: Record<string, unknown> | null;
  /** The working day before. */
  before: string;
}

/** Plan one day. `rows` is the capacity log. What could not be read goes to `warnings`. */
export function planDay(
  date: string,
  config: Config,
  rows: readonly CapacityRow[],
  warnings: string[],
): DayPlan {
  // Up to the last day a move could go to as well, to know how full those days are.
  const last = [undefined, ...Object.keys(config.clients)]
    .map((id) => targetDays(date, id).at(-1)!)
    .reduce((a, b) => (a > b ? a : b));
  const ahead = openItems(last);
  warnings.push(...badDaysOff(config));
  if (ahead.cut)
    warnings.push(
      "More open items exist than one search returns; the order may miss some.",
    );
  const skipped = outOfScope(config);
  const inScope = (i: { clientId: string }) =>
    !skipped.has(i.clientId.toLowerCase()) &&
    !skipped.has((config.clients[i.clientId]?.name ?? "").toLowerCase());
  ahead.items = ahead.items.filter(inScope);
  const work = ahead.items.filter((i) => TO_DO.has(i.state));
  const todays = work.filter((i) => i.scheduledFor && i.scheduledFor <= date);
  const inReview = ahead.items.filter(
    (i) => !TO_DO.has(i.state) && i.scheduledFor && i.scheduledFor <= date,
  );
  if (inReview.length)
    warnings.push(
      `${inReview.length} items scheduled up to today wait on a review, a merge or a release, and are left out of the order.`,
    );
  const plannedByDay: Record<string, number> = {};
  for (const item of work)
    if (item.scheduledFor && item.scheduledFor > date && !isHeld(item))
      plannedByDay[item.scheduledFor] =
        (plannedByDay[item.scheduledFor] ?? 0) + effortPoints(item);

  const calendar = calendarText(date);
  if (calendar === null)
    warnings.push(
      "The calendars could not be read, so meetings count as 0 hours.",
    );
  warnings.push(...calendarWarnings(calendar));
  const meetings = parseMeetings(calendar ?? "");
  const hours = meetingHours(meetings);
  // An evening event takes nothing from the working day.
  const workHours = meetingHours(meetings, WORK_FROM, WORK_TO);

  // A day off gets no plan: nothing ordered, kept or moved.
  const dayOff = isDayOff(date);
  const ordered = dayOff ? [] : order(todays, config);
  const usualDay = usual(
    withWorkMeetings(rows.filter((r) => r.date < date)),
    weekday(date),
  );
  // Yesterday is the working day before, and its promise is judged on everything done since.
  const before = previousWorkingDay(date);
  const pack = readAdminPack(config, date) ?? readAdminPack(config, before);

  let budget: ReturnType<typeof budgetLoad> | undefined;
  if (hasBudget(config) && !dayOff) {
    const logged = loggedThisWeek(pack, config, date);
    if (!logged)
      warnings.push(
        "The finance pack gives no hours per client for this week, so the load counts none as logged.",
      );
    if (logged?.unknown.length)
      warnings.push(
        `Hours are logged this week for clients that day.json does not name, and are left out of the load: ${logged.unknown.join(", ")}.`,
      );
    budget = budgetLoad({
      ordered,
      config,
      date,
      meetingHours: workHours,
      logged: logged?.byClient ?? {},
    });
  }
  const dayLoad: ReturnType<typeof load> = dayOff
    ? {
        verdict: "room",
        planned: 0,
        capacity: null,
        ratio: null,
        reason: "No plan on a day off.",
      }
    : (budget?.load ??
      load(
        ordered.reduce((sum, i) => sum + effortOn(i, date), 0),
        usualDay,
        workHours,
        config.workdayHours,
      ));
  const planned = plan(
    ordered,
    dayLoad.capacity,
    date,
    plannedByDay,
    budget?.fit,
  );
  const held = ordered.filter(isHeld).length;
  if (held)
    warnings.push(
      `${held} items are blocked or claimed by a session. They keep their day and count no effort.`,
    );
  const unsized = ordered.filter((i) => !i.sized && !isHeld(i)).length;
  if (unsized)
    warnings.push(
      `${unsized} items have no value or effort set; each counts as a medium effort.`,
    );

  return {
    load: dayLoad,
    planned,
    inReview,
    usualDay,
    meetings,
    meetingHours: hours,
    pack,
    before,
  };
}
