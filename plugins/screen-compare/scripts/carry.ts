#!/usr/bin/env bun
/**
 * Carry the differences of an earlier run into a new one.
 *
 *   bun carry.ts <work-dir> <earlier-work-dir>
 *
 * Writes `<work-dir>/earlier.json` with every difference the earlier run
 * found and every point it carried itself that was not fixed, by pair id,
 * and prints them numbered for the reviewers' briefs. The file holds the
 * text, so the new run does not need the earlier directory again. Both runs
 * need the same pair ids.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  pointsToCarry,
  readWork,
  refuseLostPoints,
  refuseMovedAnswers,
  unreviewed,
} from "./work.ts";

const [workArgument, earlierArgument] = process.argv.slice(2);
if (!workArgument || !earlierArgument) {
  console.error("usage: carry.ts <work-dir> <earlier-work-dir>");
  process.exit(2);
}
const before = readWork(earlierArgument);
const work = readWork(workArgument);
if (before.directory === work.directory) {
  console.error("The new run needs a work directory of its own.");
  process.exit(2);
}
const earlier = { from: before.directory, points: pointsToCarry(before) };
refuseMovedAnswers(work.earlier, earlier, work.findings);
refuseLostPoints(
  earlier,
  work.findings,
  work.config.pairs.map((pair) => pair.id),
);
writeFileSync(
  join(work.directory, "earlier.json"),
  `${JSON.stringify(earlier, null, 2)}\n`,
);

for (const [id, points] of Object.entries(earlier.points)) {
  console.log(`${id}`);
  points.forEach(({ note, state, text }, i) => {
    const mark =
      state === null ? "" : `[was ${state}${note === "" ? "" : `: ${note}`}] `;
    console.log(`  ${i + 1}. ${mark}${text}`);
  });
}
const open = unreviewed(before);
if (open.length > 0) {
  console.error(`The earlier run did not review: ${open.join(", ")}`);
}
