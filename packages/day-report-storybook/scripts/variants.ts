/**
 * The days the stories show: the two made-up fixtures, and the variants of
 * them that a story needs. Data only. scripts/pages.system.ts renders them.
 */
import type { DayFile } from "../../../plugins/commander/scripts/day/io.ts";

import { briefDay } from "../../../plugins/commander/scripts/day/fixtures/brief-day.ts";
import { clientsOf } from "../../../plugins/commander/scripts/day/fixtures/shared.ts";
import { wrapDay } from "../../../plugins/commander/scripts/day/fixtures/wrap-day.ts";

const keptOnLightDay = briefDay
  .brief!.planned.filter((task) => !task.moveTo)
  .slice(0, 3);

/** The brief fixture as a day with room: less planned and nothing to move. */
const lightDay: DayFile = {
  ...briefDay,
  brief: {
    ...briefDay.brief!,
    load: {
      verdict: "room",
      planned: 5,
      capacity: 8.5,
      ratio: 0.59,
      reason: "Planned effort 5 against a usual 8.5 (6 past Thursdays).",
    },
    planned: keptOnLightDay,
    clients: clientsOf(keptOnLightDay),
    summary: "Today has room. Three tasks are planned and none needs to move.",
  },
};

/** The wrap fixture on a day when no finance pack was found. */
const noFinance: DayFile = {
  ...wrapDay,
  wrap: { ...wrapDay.wrap!, admin: null },
};

/** The brief as it is first thing: every ask open and nothing decided. */
const morning: DayFile = {
  ...briefDay,
  brief: {
    ...briefDay.brief!,
    asks: undefined,
    asksAt: undefined,
    order: undefined,
  },
};

/** The brief on a day when GitHub could not be read. */
const noPrs: DayFile = {
  ...briefDay,
  brief: { ...briefDay.brief!, prs: undefined },
};

/** Each page a story can show, by name, with the kind of page it is. */
export const days = {
  brief: { kind: "brief", day: briefDay },
  briefLight: { kind: "brief", day: lightDay },
  briefMorning: { kind: "brief", day: morning },
  briefNoPrs: { kind: "brief", day: noPrs },
  wrap: { kind: "wrap", day: wrapDay },
  wrapNoFinance: { kind: "wrap", day: noFinance },
} as const satisfies Record<string, { kind: "brief" | "wrap"; day: DayFile }>;

/** The archive's list of pages, newest first, as the index page takes it. */
export const archive = [
  {
    name: "2026-03-12-1710-wrap",
    date: "2026-03-12",
    type: "wrap",
    summary: wrapDay.wrap!.summary!,
  },
  {
    name: "2026-03-12-0715-brief",
    date: "2026-03-12",
    type: "brief",
    summary: briefDay.brief!.summary!,
  },
  {
    name: "2026-03-11-1700-wrap",
    date: "2026-03-11",
    type: "wrap",
    summary: "Four tasks closed for 9 value points. The export button merged.",
  },
  {
    name: "2026-03-11-0715-brief",
    date: "2026-03-11",
    type: "brief",
    summary: "Today is full. Five tasks fit and none needs to move.",
  },
] as const;
