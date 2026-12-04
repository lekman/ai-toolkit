/**
 * Render the days in scripts/variants.ts and write them where the stories
 * read them:
 *
 *   .generated/pages.json           every page as text, for a story that shows one part
 *   .generated/static/pages/*.html  every page as a file, which Storybook serves
 *
 * The pages are rendered here, under Bun, by the same functions the commander
 * plugin runs. Those functions read page.css from disk, so they cannot run in
 * the browser where a story runs. A story therefore shows this output and
 * calls no render code of its own.
 *
 * A whole page is served as a file because its tab script changes the
 * address, which a frame filled from text does not allow.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { look } from "../../../plugins/commander/scripts/day/fixtures/shared.ts";
import {
  renderBrief,
  renderEvening,
} from "../../../plugins/commander/scripts/day/render.ts";
import { days } from "./variants.ts";

const out = join(import.meta.dir, "..", ".generated");
const files = join(out, "static", "pages");
mkdirSync(files, { recursive: true });

const pages: Record<string, string> = {};
for (const [name, { day, kind }] of Object.entries(days)) {
  const html =
    kind === "brief" ? renderBrief(day, look) : renderEvening(day, look);
  pages[name] = html;
  writeFileSync(join(files, `${name}.html`), html);
}
writeFileSync(join(out, "pages.json"), JSON.stringify(pages));
console.log(
  `day-report-storybook: rendered ${Object.keys(pages).length} pages`,
);
