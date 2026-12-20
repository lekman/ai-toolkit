#!/usr/bin/env bun
/**
 * Write the comparison as one JSON file for other tooling.
 *
 *   bun export.ts <work-dir>
 *
 * A repository that keeps its own report format reads
 * `<work-dir>/screens.json` and not compare.json, so it does not repeat how
 * ids and image names are derived. The file holds every pair with its id,
 * its two screens, the path of each image, and its findings or null. Run it
 * again after compare.json or a findings file changes.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { exported, readWork } from "./work.ts";

const [workArgument] = process.argv.slice(2);
if (!workArgument) {
  console.error("usage: export.ts <work-dir>");
  process.exit(2);
}
const work = readWork(workArgument);
const out = join(work.directory, "screens.json");
writeFileSync(out, `${JSON.stringify(exported(work), null, 2)}\n`);
console.log(out);
