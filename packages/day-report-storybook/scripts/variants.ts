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

/** Each page a story can show, by name, with the kind of page it is. */
export const days = {
  brief: { kind: "brief", day: briefDay },
  briefLight: { kind: "brief", day: lightDay },
  wrap: { kind: "wrap", day: wrapDay },
  wrapNoFinance: { kind: "wrap", day: noFinance },
} as const satisfies Record<string, { kind: "brief" | "wrap"; day: DayFile }>;
