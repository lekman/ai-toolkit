#!/usr/bin/env bun
/**
 * brief — the scripted part of /commander:brief: is today overloaded, in
 * which order should the work go, and what should move to which day.
 *
 * Usage:
 *   bun brief.ts [--date YYYY-MM-DD] [--dry-run] [--no-share] [--open]
 *   bun brief.ts render --date YYYY-MM-DD        render the page again from the day's file
 *   bun brief.ts refresh --date YYYY-MM-DD       read what waits on the operator again, then render
 *   bun brief.ts confirm --date YYYY-MM-DD [--intention TEXT] [--virtue V] [--promise TEXT]...
 *
 * A run first closes each past working day that has no row in the capacity
 * log, with a catch-up wrap. It then reads the open items scheduled up to
 * the day, orders them, compares their effort with a usual day of that
 * weekday, proposes moves, drafts the stand-up, writes the day's file and
 * renders the page. It moves no task: the moves are proposals.
 *
 * --dry-run changes nothing in ~/.claude/commander and runs no catch-up
 * wrap. It writes the day's file and page under a temporary folder.
 *
 * `refresh` reads again which asks are open and which were decided since
 * the brief ran, and which tasks of the order are done, dropped or moved.
 * It keeps the rest of the day's file as it is, and renders and
 * archives the page. A decision is a note on the task's log that starts
 * with "Decision:".
 *
 * `confirm` marks the stand-up as confirmed, with new words when given. A
 * promise given as text is tied to no task, so the evening's answer for it
 * has to be read from the evidence.
 *
 * It prints one JSON object: the verdict, the order, the page's folder and
 * its share link. Exit codes: 0 done; 1 the task database could not be
 * read; 2 usage.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { calendarColours } from "./agenda.ts";
import { budgetLoad, hasBudget, loggedThisWeek } from "./budget.ts";
import {
  type BriefData,
  calendarText,
  calendarWarnings,
  checkedDay,
  type Config,
  cutShort,
  doneIn,
  flag,
  look,
  openItems,
  outOfScope,
  readAdminPack,
  readCapacity,
  readConfig,
  readDay,
  report,
  show,
  withWorkMeetings,
  writeDay,
  writePage,
} from "./io.ts";
import {
  addDays,
  clientLoad,
  daysOffLine,
  draftStandup,
  effortOn,
  effortPoints,
  isDayOff,
  isWorkingDay,
  load,
  meetingHours,
  nextWorkingDay,
  order,
  parseMeetings,
  plan,
  shortDate,
  today,
  usual,
  valuePoints,
  type Virtue,
  weekday,
  WORK_FROM,
  WORK_TO,
  workingDaysBetween,
} from "./model.ts";
import { readPrs } from "./prs-io.ts";
import { publishPage } from "./publish.ts";
import { renderBrief } from "./render.ts";
import {
  operatorOf,
  orderState,
  trackedAsks,
  waitingClusters,
} from "./waiting-io.ts";
import { travel } from "./weather.ts";
import { wrapDay } from "./wrap.ts";

/** States that are work to do. The rest wait on a review, a merge or a release. */
const TO_DO = new Set(["todo", "doing"]);
/** The most past days one brief closes with catch-up wraps. */
const MAX_CATCH_UP = 10;

const ACTIONS: Readonly<Record<string, string>> = {
  expenses_owed: "Pay back",
  invoice_overdue: "Chase",
  bill_due: "Pay",
  unexplained_transactions: "Explain",
  unexplained: "Explain",
  missing_timesheet: "Log hours",
  timesheet_missing: "Log hours",
};

/** The word for what to do about one kind of open item in the accounts. */
export const actionFor = (kind: string) =>
  ACTIONS[kind] ?? (kind.replaceAll("_", " ") || "Act");

const AMOUNT =
  /[£$€]\s?\d[\d,.]*\d?(?:\s?[kKmM]\b)?|\b\d[\d,.]*\s?(?:GBP|EUR|USD|SEK|NOK|DKK|kr)\b/g;

/** A text with its money amounts replaced, because the brief shows no financial figure. */
export const noAmounts = (text: string) => text.replace(AMOUNT, "an amount");

/** The pull requests as a field of the day's data, or no field when they could not be read. */
const prsOf = (prs: ReturnType<typeof readPrs>) => (prs ? { prs } : {});

/** The time now, as "HH:MM UTC". */
const clock = () => `${new Date().toISOString().slice(11, 16)} UTC`;

/**
 * What waits on the operator, for the day's file. The day's first brief
 * keeps the list it finds. A later brief or a refresh keeps that list and
 * reads where each ask stands now, with the asks added since.
 */
export function waitingOf(
  operator: string,
  date: string,
  earlier: Pick<BriefData, "waiting" | "asks" | "asksAt"> | undefined,
  warnings: string[],
): Pick<BriefData, "waiting" | "asks" | "asksAt"> {
  if (!earlier?.waiting)
    return { waiting: waitingClusters(operator, warnings) };
  const asks = trackedAsks(
    operator,
    date,
    earlier.waiting,
    earlier.asks ?? [],
    warnings,
  );
  if (asks)
    return {
      waiting: earlier.waiting,
      asks,
      asksAt: clock(),
    };
  return {
    waiting: earlier.waiting,
    ...(earlier.asks ? { asks: earlier.asks } : {}),
    ...(earlier.asksAt ? { asksAt: earlier.asksAt } : {}),
  };
}

/** The working day before a day. */
function previousWorkingDay(date: string): string {
  let d = addDays(date, -1);
  while (!isWorkingDay(d)) d = addDays(d, -1);
  return d;
}

/** Collect a day, order and plan its work, draft the stand-up and write the day's file. */
export function brief(
  date: string,
  config: Config,
  options: { dryRun: boolean; root?: string },
) {
  const warnings: string[] = [];

  // Close the working days no wrap closed, oldest first, so capacity and yesterday's promise are whole.
  let rows = readCapacity();
  const caughtUp: string[] = [];
  const last = rows.at(-1)?.date;
  if (!last) {
    warnings.push(
      "The capacity log is empty. Run wrap.ts --backfill-from <day> once to fill it from the task database.",
    );
  } else {
    const logged = new Set(rows.map((r) => r.date));
    const missing = workingDaysBetween(last, addDays(date, -1)).filter(
      (d) => !logged.has(d),
    );
    if (missing.length > MAX_CATCH_UP)
      warnings.push(
        `${missing.length - MAX_CATCH_UP} more past days wait for a catch-up wrap; the next brief closes them.`,
      );
    // Oldest first, so the days left over are still found by the next brief.
    for (const day of missing.slice(0, MAX_CATCH_UP)) {
      if (options.dryRun) {
        warnings.push(
          `Dry run: a catch-up wrap would close ${shortDate(day)} first.`,
        );
        continue;
      }
      wrapDay(day, config, { catchUp: true });
      caughtUp.push(day);
    }
    if (caughtUp.length) rows = readCapacity();
  }

  // A week ahead as well, to know how full the days are that a move could go to.
  const ahead = openItems(addDays(date, 7));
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
  const waiting = ahead.items.filter(
    (i) => !TO_DO.has(i.state) && i.scheduledFor && i.scheduledFor <= date,
  ).length;
  if (waiting)
    warnings.push(
      `${waiting} items scheduled up to today wait on a review, a merge or a release, and are left out of the order.`,
    );
  const plannedByDay: Record<string, number> = {};
  for (const item of work)
    if (item.scheduledFor && item.scheduledFor > date)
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
  const unsized = ordered.filter((i) => !i.sized).length;
  if (unsized)
    warnings.push(
      `${unsized} items have no value or effort set; each counts as a medium effort.`,
    );

  const yesterday = readDay(before);
  let since: ReturnType<typeof doneIn> = [];
  try {
    const found = report(before, addDays(date, -1));
    if (cutShort(found))
      warnings.push(
        "The task report for the last working day was cut short, so yesterday's promise is judged on part of the work.",
      );
    since = doneIn(found);
  } catch {
    warnings.push(
      "The task report for the last working day could not be read.",
    );
  }
  const best = since.slice(0, 40).map((d) => {
    try {
      return { title: d.title, value: valuePoints(show(d.id)) };
    } catch {
      return { title: d.title, value: 0 };
    }
  });

  const data: BriefData = {
    generatedAt:
      new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC",
    load: dayLoad,
    usual: usualDay,
    planned,
    clients: clientLoad(planned, config, date),
    meetings,
    meetingHours: hours,
    calendarColours: calendarColours(
      meetings.map((m) => m.calendar),
      config.clients,
    ),
    ...prsOf(readPrs(date, config, warnings)),
    travel: travel(config.trips, date),
    adminActions: [],
    ...(operatorOf(config)
      ? waitingOf(operatorOf(config)!, date, readDay(date).brief, warnings)
      : {}),
    caughtUp,
    ...(daysOffLine(date) ? { daysOff: daysOffLine(date)! } : {}),
    warnings,
    notes: [],
  };

  // From the accounts the brief takes only what needs an act, never a balance or a forecast.
  const actions = (Array.isArray(pack?.actions) ? pack.actions : []) as {
    kind?: unknown;
    text?: unknown;
  }[];
  for (const item of actions)
    if (item.text)
      data.adminActions!.push({
        what: noAmounts(String(item.text)),
        action: actionFor(String(item.kind ?? "")),
      });
  const owed = pack?.expensesOwed as { amount?: unknown } | undefined;
  if (owed?.amount && !actions.some((a) => a.kind === "expenses_owed"))
    data.adminActions!.push({
      what: "Expenses are owed to you.",
      action: "Pay back",
    });

  const day = readDay(date);
  const standup =
    day.standup?.confirmed === true
      ? day.standup
      : draftStandup({
          planned,
          verdict: dayLoad.verdict,
          homeClientId: config.homeClientId,
          yesterdayDone: best,
          yesterdayPromises: yesterday.standup?.promises,
          yesterdayConfirmed: yesterday.standup?.confirmed,
          doneIds: new Set(since.map((d) => d.id)),
          meetingHours: hours,
        });
  if (day.brief?.summary) data.summary = day.brief.summary;
  // Notes the model wrote earlier today stay when the brief runs again.
  if (day.brief?.notes.length)
    data.notes.push(...day.brief.notes.filter((n) => !data.notes.includes(n)));
  // The asks are gone through once for each brief, so a new one starts with no run.
  writeDay(
    { ...day, date, brief: data, standup, respond: undefined },
    options.root,
  );
  return { data, standup };
}

/**
 * Read again where each ask and each task of the order stands, and write it
 * to the day's file. Throws when the day has no brief or the database cannot
 * be read.
 */
export function refreshDay(date: string, operator: string) {
  const day = readDay(date);
  if (!day.brief)
    throw new Error(`No brief is stored for ${date}. Run the brief first.`);
  const warnings: string[] = [];
  const planned = day.brief.planned.map((p) => p.id);
  const asks = trackedAsks(
    operator,
    date,
    day.brief.waiting ?? [],
    day.brief.asks ?? [],
    warnings,
    undefined,
    undefined,
    new Set(planned),
  );
  if (!asks) throw new Error(warnings.join("\n"));
  const order = orderState(planned, date, day.brief.order, warnings);
  // The day's file is read again, so a stand-up confirmed meanwhile is kept.
  const now = readDay(date);
  const stored = now.brief ?? day.brief;
  const brief: BriefData = {
    ...stored,
    waiting: stored.waiting ?? [],
    asks,
    order,
    asksAt: clock(),
    warnings: [...new Set([...stored.warnings, ...warnings])],
  };
  writeDay({ ...now, brief });
  return { brief, asks, order, warnings };
}

/** Render a day's brief page, share it and open it, and give where it went. */
export function publish(
  date: string,
  config: Config,
  options: {
    root?: string;
    how: "archive" | "temporary" | "none";
    open: boolean;
  },
) {
  const day = readDay(date, options.root);
  const header = look(config);
  const folder = writePage(
    date,
    "brief",
    renderBrief(day, header),
    options.root,
    header.images,
  );
  return publishPage({
    date,
    type: "brief",
    folder,
    summary: day.brief?.summary || day.brief?.load.reason || "",
    config,
    root: options.root,
    how: options.how,
    open: options.open,
  });
}

const VIRTUES: readonly Virtue[] = [
  "wisdom",
  "justice",
  "courage",
  "temperance",
];

if (import.meta.main) {
  const config = readConfig();
  const date =
    typeof flag("date") === "string"
      ? checkedDay(flag("date") as string)
      : today(config.timezone);
  const dryRun = flag("dry-run") === true;
  const wantShare = flag("no-share") !== true;
  const open = flag("open") === true;
  try {
    if (process.argv[2] === "render") {
      console.log(
        JSON.stringify(
          {
            date,
            ...publish(date, config, {
              how: wantShare ? "archive" : "none",
              open,
            }),
          },
          null,
          2,
        ),
      );
    } else if (process.argv[2] === "refresh") {
      const day = readDay(date);
      const operator = operatorOf(config);
      if (!day.brief || !operator) {
        console.error(
          day.brief
            ? "No operator is set in the config, so there is no waiting list to refresh."
            : `No brief is stored for ${date}. Run the brief first.`,
        );
        process.exit(2);
      }
      const { asks, order, warnings } = refreshDay(date, operator);
      const stillOpen = asks.filter((a) => a.status === "open").length;
      console.log(
        JSON.stringify(
          {
            date,
            open: stillOpen,
            decided: asks.length - stillOpen,
            added: asks.filter((a) => a.added).length,
            orderDecided: Object.keys(order).length,
            warnings,
            ...publish(date, config, {
              how: wantShare ? "archive" : "none",
              open,
            }),
          },
          null,
          2,
        ),
      );
    } else if (process.argv[2] === "confirm") {
      const day = readDay(date);
      if (!day.standup) {
        console.error(
          `No stand-up is stored for ${date}. Run the brief first.`,
        );
        process.exit(2);
      }
      const intention = flag("intention");
      const virtue = flag("virtue");
      if (typeof virtue === "string" && !VIRTUES.includes(virtue as Virtue)) {
        console.error(`--virtue takes one of: ${VIRTUES.join(", ")}.`);
        process.exit(2);
      }
      const promises = process.argv
        .map((arg, i) =>
          arg === "--promise" ? process.argv[i + 1] : undefined,
        )
        .filter((text): text is string => !!text && !text.startsWith("--"));
      const standup = {
        ...day.standup,
        ...(typeof intention === "string" ? { intention } : {}),
        ...(typeof virtue === "string" ? { virtue: virtue as Virtue } : {}),
        ...(promises.length
          ? { promises: promises.map((text) => ({ text })) }
          : {}),
        confirmed: true,
      };
      writeDay({ ...day, standup });
      console.log(
        JSON.stringify(
          {
            date,
            standup,
            ...publish(date, config, {
              how: wantShare ? "archive" : "none",
              open,
            }),
          },
          null,
          2,
        ),
      );
    } else {
      const root = dryRun
        ? mkdtempSync(join(tmpdir(), "commander-brief-"))
        : undefined;
      const { data, standup } = brief(date, config, { dryRun, root });
      // A dry run is never archived. It is shared, for a week, only when asked for.
      const out = publish(date, config, {
        root,
        how: dryRun
          ? flag("share") === true
            ? "temporary"
            : "none"
          : wantShare
            ? "archive"
            : "none",
        open,
      });
      console.log(
        JSON.stringify(
          {
            date,
            dryRun,
            verdict: data.load.verdict,
            load: data.load,
            order: data.planned.map((p) => ({
              position: p.position,
              id: p.id,
              title: p.title,
              client: p.clientId,
              value: p.businessValue ?? null,
              effort: p.effort ?? null,
              moveTo: p.moveTo,
            })),
            meetingHours: data.meetingHours,
            caughtUp: data.caughtUp,
            dayOff: isDayOff(date),
            daysOff: data.daysOff ?? null,
            warnings: data.warnings,
            standup,
            nextWorkingDay: nextWorkingDay(date),
            ...out,
          },
          null,
          2,
        ),
      );
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
