#!/usr/bin/env bun
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * wrap — the scripted part of /commander:wrap: what was done on a day, what
 * moves to the next working day, the day's row in the capacity log, and the
 * evening page.
 *
 * Usage:
 *   bun wrap.ts [--date YYYY-MM-DD] [--dry-run] [--no-share] [--open]
 *   bun wrap.ts --catch-up --date YYYY-MM-DD     record a past day; move nothing
 *   bun wrap.ts --backfill-from YYYY-MM-DD       catch up every day from then to yesterday
 *   bun wrap.ts render --date YYYY-MM-DD         render the page again from the day's file
 *                                                and from the asks that wait now
 *
 * A run moves each open item scheduled for the day or earlier to the next
 * working day of its client, unless another session has claimed it. Those are
 * listed as held, and the skill messages their claimers. Research items stay
 * where the owner put them. --dry-run reads everything, prints what it would
 * move and write, and changes nothing: it writes the
 * day's file and page under a temporary folder and prints where.
 *
 * It prints one JSON object: the day, the counts, the page's folder and its
 * share link. Exit codes: 0 done; 1 the task database could not be read.
 */
import type { Meeting } from "./model.ts";

import { calendarColours } from "./agenda.ts";
import { settleAsks } from "./close-asks.ts";
import {
  appendCapacity,
  calendarText,
  calendarWarnings,
  checkedDay,
  type Config,
  cutShort,
  doneIn,
  flag,
  home,
  look,
  move,
  openItems,
  outOfScope,
  readAdminPack,
  readCapacity,
  readConfig,
  readDay,
  report,
  show,
  type WrapData,
  type WrapItem,
  writeDay,
  writePage,
} from "./io.ts";
import {
  addDays,
  type CapacityRow,
  contractedHours,
  effortPoints,
  isDayOff,
  meetingHours,
  nextWorkingDay,
  parseMeetings,
  promiseKept,
  rollsForward,
  today,
  valuePoints,
  weekday,
  WORK_FROM,
  WORK_TO,
  wrapTarget,
} from "./model.ts";
import { readPrs } from "./prs-io.ts";
import { publishPage } from "./publish.ts";
import { renderEvening } from "./render.ts";
import {
  backOn,
  database,
  isToDo,
  named,
  operatorOf,
  waitingOn,
} from "./waiting-io.ts";
import {
  type ClosedAsk,
  type Cluster,
  type Held,
  refreshWaiting,
  sameSubject,
} from "./waiting.ts";
import { travel } from "./weather.ts";

const prsOf = (prs: ReturnType<typeof readPrs>) => (prs ? { prs } : {});

/** The next working day's meetings and a colour for each calendar, for the agenda. */
function agendaOf(
  date: string,
  config: Config,
  meetings: readonly Meeting[],
  warnings: string[],
): Pick<WrapData, "nextDay" | "calendarColours"> {
  const next = nextWorkingDay(date);
  const text = calendarText(next);
  if (text === null)
    warnings.push("The next working day's calendars could not be read.");
  warnings.push(
    ...calendarWarnings(text).map((line) => `${line} (next working day)`),
  );
  const ahead = parseMeetings(text ?? "");
  return {
    ...(text === null ? {} : { nextDay: { date: next, meetings: ahead } }),
    calendarColours: calendarColours(
      [...meetings, ...ahead].map((m) => m.calendar),
      config.clients,
    ),
  };
}

export interface WrapOptions {
  /** Move nothing and write nothing outside `root`. */
  dryRun?: boolean;
  /** A past day: record it, and move nothing. */
  catchUp?: boolean;
  /** Where the day's file and page go. */
  root?: string;
}

/** Collect one day, move what is open when allowed, and give the day's wrap. */
export function wrapDay(
  date: string,
  config: Config,
  options: WrapOptions = {},
): WrapData {
  const warnings: string[] = [];
  const names = new Map<string, string>();
  const operator = operatorOf(config);
  // First, so an ask closed here counts as done today and leaves the list.
  const asksClosed =
    operator && !options.catchUp
      ? settleAsks(
          date,
          config,
          operator,
          { dryRun: !!options.dryRun, forWrap: true, time: clock() },
          warnings,
        )
      : [];
  const found = report(date);
  for (const client of found.clients) names.set(client.id, client.name);
  if (cutShort(found))
    warnings.push(
      "The task report was cut short, so the done list, the capacity row and the promise check may miss tasks.",
    );

  const waitingDone: { title: string; clientId: string }[] = [];
  /** The to-dos for the operator that were closed today: answered questions, which are not work. */
  const answers: { id: string; clientId: string; ask: string }[] = [];
  const done: WrapItem[] = doneIn(found)
    .filter((d) => d.on === date)
    .flatMap((d) => {
      let detail: ReturnType<typeof show> | Record<string, never> = {};
      try {
        detail = show(d.id);
      } catch {
        warnings.push(`Value and effort of "${d.title}" could not be read.`);
      }
      const toDo =
        !!operator && isToDo({ summary: detail.summary ?? "" }, operator);
      if (
        operator &&
        (detail.blockedOn?.waitingFor?.toLowerCase() ===
          operator.toLowerCase() ||
          toDo)
      )
        waitingDone.push({ title: d.title, clientId: d.clientId });
      if (toDo) {
        answers.push({
          id: d.id,
          clientId: d.clientId,
          ask:
            / In full: ([\s\S]+)$/.exec(detail.summary ?? "")?.[1] ?? d.title,
        });
        return [];
      }
      return [
        {
          id: d.id,
          title: d.title,
          clientId: d.clientId,
          clientName: d.clientName,
          value: valuePoints(detail),
          effortSize: effortPoints(detail),
        },
      ];
    });

  const moved: WrapData["moved"] = [];
  const held: WrapData["held"] = [];
  if (!options.catchUp) {
    const open = openItems(date);
    if (open.cut)
      warnings.push(
        "More open items exist than one search returns; some were not looked at.",
      );
    const skipped = outOfScope(config);
    for (const item of open.items.filter(rollsForward)) {
      const clientName =
        names.get(item.clientId) ?? config.clients[item.clientId]?.name ?? "";
      if (
        skipped.has(item.clientId.toLowerCase()) ||
        skipped.has(clientName.toLowerCase())
      )
        continue;
      const to = wrapTarget(item, date);
      const base: WrapItem = {
        id: item.id,
        title: item.title,
        clientId: item.clientId,
        clientName:
          names.get(item.clientId) ??
          config.clients[item.clientId]?.name ??
          item.clientId,
        value: valuePoints(item),
        effortSize: effortPoints(item),
      };
      if (
        item.claimedBy &&
        item.claimedBy.toLowerCase() !== config.by.toLowerCase()
      ) {
        held.push({ ...base, claimedBy: item.claimedBy });
        continue;
      }
      if (!to) {
        warnings.push(
          `"${item.title}" is due ${item.due}, before the client's next working day, so it was not moved.`,
        );
        continue;
      }
      if (!options.dryRun) {
        try {
          move(item.id, to, config.by);
        } catch (error) {
          warnings.push(
            `"${item.title}" was not moved: ${(error as Error).message}`,
          );
          continue;
        }
      }
      moved.push({ ...base, from: item.scheduledFor ?? null, to });
    }
  }

  const calendar = calendarText(date);
  if (calendar === null) warnings.push("The calendars could not be read.");
  warnings.push(...calendarWarnings(calendar));
  const meetings = parseMeetings(calendar ?? "");
  const admin = readAdminPack(config, date);
  if (config.adminPack && !admin && !options.catchUp)
    warnings.push("No finance pack could be read for the day.");
  const logged = Number(admin?.hoursLogged);
  const row: CapacityRow = {
    date,
    weekday: weekday(date),
    done: done.length,
    valuePoints: done.reduce((sum, d) => sum + d.value, 0),
    effortSum: done.reduce((sum, d) => sum + d.effortSize, 0),
    hours: Number.isFinite(logged) ? logged : contractedHours(config, date),
    meetingHours: meetingHours(meetings),
    workMeetingHours: meetingHours(meetings, WORK_FROM, WORK_TO),
    ...(options.catchUp ? { catchUp: true } : {}),
  };

  const day = readDay(date, options.dryRun ? home() : options.root);
  const wrap: WrapData = {
    generatedAt:
      new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC",
    done,
    moved,
    held,
    row,
    meetings,
    ...(options.catchUp ? {} : agendaOf(date, config, meetings, warnings)),
    ...(options.catchUp ? {} : prsOf(readPrs(date, config, warnings))),
    promiseKept: day.standup
      ? promiseKept(
          day.standup.promises,
          new Set([...done.map((d) => d.id), ...answers.map((a) => a.id)]),
          day.standup.confirmed,
        )
      : null,
    travel: options.catchUp ? [] : travel(config.trips, date),
    ...(operator ? { answered: answeredCount(answers) } : {}),
    ...(operator && !options.catchUp
      ? {
          ...waitingFields(operator, date, config, warnings).fields,
          waitingDone,
          ...(asksClosed.length ? { asksClosed } : {}),
        }
      : {}),
    admin,
    warnings,
    ...(day.wrap?.summary ? { summary: day.wrap.summary } : {}),
    notes: day.wrap?.notes ?? [],
    tomorrow: day.wrap?.tomorrow ?? [],
  };
  // A day off adds no capacity row, so it never reads as a day of low capacity.
  if (!options.dryRun && !isDayOff(date)) appendCapacity(row);
  writeDay({ ...day, date, wrap }, options.root);
  return wrap;
}

/**
 * How many questions to the operator were answered: one for each ask of a
 * client, so the same ask closed twice counts once (see `sameSubject` in
 * waiting.ts). A dropped copy is not done, so it is not here at all.
 */
export function answeredCount(
  answers: readonly { clientId: string; ask: string }[],
): number {
  const kept: { clientId: string; ask: string }[] = [];
  for (const a of answers)
    if (
      !kept.some((k) => k.clientId === a.clientId && sameSubject(k.ask, a.ask))
    )
      kept.push(a);
  return kept.length;
}

/** The days from `from` to the day before `until` that have no row in the log, days off left out. */
export function missingDays(
  from: string,
  until: string,
  logged: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  for (let d = from; d < until; d = addDays(d, 1))
    if (!logged.has(d) && !isDayOff(d)) out.push(d);
  return out;
}

/** The time now, as "HH:MM UTC". */
const clock = () => `${new Date().toISOString().slice(11, 16)} UTC`;

/**
 * What waits on the operator for the next working day, and what the page
 * holds back: asks of a client that is off that day, and asks planned for
 * a later day.
 */
function waitingFields(
  operator: string,
  date: string,
  config: Config,
  warnings: string[],
): { fields: { waiting: Cluster[]; waitingHeld: Held[] }; failed: boolean } {
  const next = nextWorkingDay(date);
  const { waiting, held, failed } = waitingOn(
    operator,
    next,
    backOn(next),
    warnings,
  );
  return { fields: { waiting, waitingHeld: named(held, config) }, failed };
}

/**
 * The waiting list read again for a second render, or nothing when the day
 * has none or the task database cannot be read. It changes no task.
 */
function waitingNow(
  wrap: { waiting?: Cluster[]; waitingDone?: ClosedAsk[] },
  date: string,
  config: Config,
  warnings: string[],
): { waiting?: Cluster[]; waitingDone?: ClosedAsk[]; waitingHeld?: Held[] } {
  const operator = operatorOf(config);
  if (!operator || !wrap.waiting) return {};
  const { fields, failed } = waitingFields(operator, date, config, warnings);
  if (failed) return {};
  return {
    ...refreshWaiting(wrap, fields.waiting, (id) => {
      try {
        return database.show(id).state === "done";
      } catch {
        return false;
      }
    }),
    waitingHeld: fields.waitingHeld,
  };
}

/** Render a day's evening page, share it and open it, and give where it went. */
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
    "evening",
    renderEvening(day, header),
    options.root,
    header.images,
  );
  const wrap = day.wrap;
  return publishPage({
    date,
    type: "wrap",
    folder,
    summary:
      wrap?.summary ||
      (wrap
        ? `${wrap.done.length} tasks done, worth ${wrap.row.valuePoints} value points.${wrap.answered ? ` ${wrap.answered} ${wrap.answered === 1 ? "question" : "questions"} answered.` : ""}`
        : ""),
    config,
    root: options.root,
    how: options.how,
    open: options.open,
  });
}

if (import.meta.main) {
  const config = readConfig();
  const now = today(config.timezone);
  const date =
    typeof flag("date") === "string" ? checkedDay(flag("date") as string) : now;
  const dryRun = flag("dry-run") === true;
  const wantShare = flag("no-share") !== true;
  const open = flag("open") === true;
  try {
    if (process.argv[2] === "render") {
      // Admin may have sent the pack after the wrap ran, so it is read again.
      const stored = readDay(date);
      const pack = readAdminPack(config, date);
      if (stored.wrap) {
        // A wrap written before the page had pull requests or an agenda gets them now.
        const late: string[] = [];
        const added = {
          ...(pack ? { admin: pack } : {}),
          ...(stored.wrap.nextDay
            ? {}
            : agendaOf(date, config, stored.wrap.meetings, late)),
          ...(stored.wrap.prs ? {} : prsOf(readPrs(date, config, late))),
          // An agent may have closed an ask since the wrap ran.
          ...waitingNow(stored.wrap, date, config, late),
        };
        if (Object.keys(added).length)
          writeDay({
            ...stored,
            wrap: {
              ...stored.wrap,
              ...added,
              warnings: [...new Set([...stored.wrap.warnings, ...late])],
            },
          });
      }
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
    } else if (typeof flag("backfill-from") === "string") {
      const logged = new Set(readCapacity().map((r) => r.date));
      const days = missingDays(
        checkedDay(flag("backfill-from") as string),
        now,
        logged,
      );
      const rows = days.map((d) =>
        dryRun ? { date: d } : wrapDay(d, config, { catchUp: true }).row,
      );
      console.log(JSON.stringify({ backfilled: rows, dryRun }, null, 2));
    } else {
      const catchUp = flag("catch-up") === true;
      const root = dryRun
        ? mkdtempSync(join(tmpdir(), "commander-wrap-"))
        : undefined;
      const wrap = wrapDay(date, config, { dryRun, catchUp, root });
      const out = publish(date, config, {
        root,
        how: dryRun || !wantShare ? "none" : "archive",
        open: open && !dryRun,
      });
      console.log(
        JSON.stringify(
          {
            date,
            dryRun,
            catchUp,
            done: wrap.done.length,
            ...(wrap.answered === undefined ? {} : { answered: wrap.answered }),
            moved: wrap.moved.map((m) => ({
              id: m.id,
              title: m.title,
              client: m.clientName,
              to: m.to,
            })),
            held: wrap.held.map((h) => ({
              id: h.id,
              title: h.title,
              client: h.clientName,
              claimedBy: h.claimedBy,
            })),
            row: wrap.row,
            promiseKept: wrap.promiseKept,
            warnings: wrap.warnings,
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
