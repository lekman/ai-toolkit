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
 * log, with a catch-up wrap. It then settles the open asks their evidence
 * answers (see `settleAsks` in close-asks.ts): each is closed, or moved to
 * the person it waits on, with a note that names the evidence, and the page
 * lists them as `asksClosed`. It then reads the open items scheduled up to
 * the day, orders them, compares their effort with a usual day of that
 * weekday, proposes moves, drafts the stand-up, writes the day's file and
 * renders the page. It moves no planned task: the moves are proposals.
 *
 * --dry-run changes no task and nothing in ~/.claude/commander, and runs no
 * catch-up wrap. It lists the asks a run would settle, and writes the day's
 * file and page under a temporary folder.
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
import { settleAsks } from "./close-asks.ts";
import {
  type BriefData,
  checkedDay,
  type Config,
  cutShort,
  doneIn,
  flag,
  look,
  readCapacity,
  readConfig,
  readDay,
  report,
  show,
  writeDay,
  writePage,
} from "./io.ts";
import {
  addDays,
  clientLoad,
  daysOffLine,
  draftStandup,
  isDayOff,
  nextWorkingDay,
  shortDate,
  today,
  valuePoints,
  type Virtue,
  workingDaysBetween,
} from "./model.ts";
import { planDay } from "./plan-day.ts";
import { readPrs } from "./prs-io.ts";
import { publishPage } from "./publish.ts";
import { renderBrief } from "./render.ts";
import {
  backOn,
  named,
  operatorOf,
  orderState,
  trackedAsks,
  waitingOn,
} from "./waiting-io.ts";
import { hold, type Waiting } from "./waiting.ts";
import { travel } from "./weather.ts";
import { wrapDay } from "./wrap.ts";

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
 * The test for an ask the brief of a day holds back, and the list of those
 * it was asked about, one entry per client.
 */
function heldOn(date: string) {
  const seen = new Map<string, Waiting>();
  const back = backOn(date);
  return {
    test: (item: Waiting) => {
      const held = hold([item], date, back).held.length > 0;
      if (held) seen.set(item.id, item);
      return held;
    },
    list: () => hold([...seen.values()], date, back).held,
  };
}

/**
 * What waits on the operator, for the day's file. The day's first brief
 * keeps the list it finds. A later brief or a refresh keeps that list and
 * reads where each ask stands now, with the asks added since.
 */
export function waitingOf(
  operator: string,
  date: string,
  config: Config,
  earlier: Pick<BriefData, "waiting" | "asks" | "asksAt"> | undefined,
  warnings: string[],
): Pick<BriefData, "waiting" | "waitingHeld" | "asks" | "asksAt"> {
  if (!earlier?.waiting) {
    const { waiting, held } = waitingOn(operator, date, backOn(date), warnings);
    return { waiting, waitingHeld: named(held, config) };
  }
  const held = heldOn(date);
  const asks = trackedAsks(
    operator,
    date,
    earlier.waiting,
    earlier.asks ?? [],
    warnings,
    undefined,
    undefined,
    undefined,
    held.test,
  );
  if (asks)
    return {
      waiting: earlier.waiting,
      waitingHeld: named(held.list(), config),
      asks,
      asksAt: clock(),
    };
  return {
    waiting: earlier.waiting,
    ...(earlier.asks ? { asks: earlier.asks } : {}),
    ...(earlier.asksAt ? { asksAt: earlier.asksAt } : {}),
  };
}

/** The asks settled today: those an earlier brief settled, then the new ones, once each. */
export function settledToday(
  earlier: BriefData["asksClosed"],
  now: NonNullable<BriefData["asksClosed"]>,
): Pick<BriefData, "asksClosed"> {
  const byId = new Map((earlier ?? []).map((a) => [a.id, a]));
  for (const item of now) byId.set(item.id, item);
  return byId.size ? { asksClosed: [...byId.values()] } : {};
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

  // Before the asks are read, so one its evidence settles is not listed.
  const operator = operatorOf(config);
  const asksClosed = operator
    ? settleAsks(
        date,
        config,
        operator,
        { dryRun: options.dryRun, forWrap: false, time: "" },
        warnings,
      )
    : [];

  const {
    load: dayLoad,
    planned,
    usualDay,
    meetings,
    meetingHours: hours,
    pack,
    before,
  } = planDay(date, config, rows, warnings);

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
      ? waitingOf(
          operatorOf(config)!,
          date,
          config,
          readDay(date).brief,
          warnings,
        )
      : {}),
    caughtUp,
    ...settledToday(readDay(date).brief?.asksClosed, asksClosed),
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
  const held = heldOn(date);
  const asks = trackedAsks(
    operator,
    date,
    day.brief.waiting ?? [],
    day.brief.asks ?? [],
    warnings,
    undefined,
    undefined,
    new Set(planned),
    held.test,
  );
  if (!asks) throw new Error(warnings.join("\n"));
  const order = orderState(planned, date, day.brief.order, warnings);
  // The day's file is read again, so a stand-up confirmed meanwhile is kept.
  const now = readDay(date);
  const stored = now.brief ?? day.brief;
  const brief: BriefData = {
    ...stored,
    waiting: stored.waiting ?? [],
    waitingHeld: named(held.list(), readConfig()),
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
