/**
 * Render the days in the plugin's fixtures/variants.ts as whole pages, and
 * write them where Storybook serves them:
 *
 *   .generated/static/pages/<name>.html
 *
 * A whole page is served as a file because its tab script changes the
 * address, which a frame filled from text does not allow. A story of one
 * part needs no file: it calls the part's function itself.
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
console.log(
  `day-report-storybook: rendered ${Object.keys(pages).length} pages`,
);
