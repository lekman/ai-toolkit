/**
 * Render the day pages from the made-up fixtures and write them to
 * .generated/pages.json, which the stories read.
 *
 * The pages are rendered here, under Bun, by the same functions the commander
 * plugin runs. Those functions read page.css from disk, so they cannot run in
 * the browser where a story runs. A story therefore shows this output and
 * calls no render code of its own.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { DayFile } from "../../../plugins/commander/scripts/day/io.ts";

import { briefDay } from "../../../plugins/commander/scripts/day/fixtures/brief-day.ts";
import { look } from "../../../plugins/commander/scripts/day/fixtures/shared.ts";
import { wrapDay } from "../../../plugins/commander/scripts/day/fixtures/wrap-day.ts";
import {
  renderBrief,
  renderEvening,
} from "../../../plugins/commander/scripts/day/render.ts";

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
    planned: briefDay.brief!.planned.filter((task) => !task.moveTo).slice(0, 3),
    summary: "Today has room. Three tasks are planned and none needs to move.",
  },
};

/** The wrap fixture on a day when no finance pack was found. */
const noFinance: DayFile = {
  ...wrapDay,
  wrap: { ...wrapDay.wrap!, admin: null },
};

const pages = {
  brief: renderBrief(briefDay, look),
  briefLight: renderBrief(lightDay, look),
  wrap: renderEvening(wrapDay, look),
  wrapNoFinance: renderEvening(noFinance, look),
};

const out = join(import.meta.dir, "..", ".generated");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "pages.json"), JSON.stringify(pages));
console.log(
  `day-report-storybook: rendered ${Object.keys(pages).length} pages`,
);
