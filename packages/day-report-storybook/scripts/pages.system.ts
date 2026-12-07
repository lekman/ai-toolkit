/**
 * Render the days in the plugin's fixtures/variants.ts and write them where the stories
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
  archive,
  days,
} from "../../../plugins/commander/scripts/day/fixtures/variants.ts";
import {
  renderBrief,
  renderEvening,
  renderIndex,
} from "../../../plugins/commander/scripts/day/render.ts";

const out = join(import.meta.dir, "..", ".generated");
const files = join(out, "static", "pages");
mkdirSync(files, { recursive: true });

const pages: Record<string, string> = {
  index: renderIndex(archive, look),
  indexEmpty: renderIndex([], look),
};
for (const [name, { day, kind }] of Object.entries(days))
  pages[name] =
    kind === "brief" ? renderBrief(day, look) : renderEvening(day, look);
for (const [name, html] of Object.entries(pages))
  writeFileSync(join(files, `${name}.html`), html);

// The index links to each archived page as "<name>/". The one made-up brief
// and the one made-up wrap stand in for every entry of their kind, so a link
// in the index story opens a page.
for (const entry of archive) {
  mkdirSync(join(files, entry.name), { recursive: true });
  writeFileSync(
    join(files, entry.name, "index.html"),
    entry.type === "brief" ? pages.brief! : pages.wrap!,
  );
}
writeFileSync(join(out, "pages.json"), JSON.stringify(pages));
console.log(
  `day-report-storybook: rendered ${Object.keys(pages).length} pages`,
);
