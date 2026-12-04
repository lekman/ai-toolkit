import { writeFileSync } from "node:fs";
/**
 * What happens to a rendered page: it is kept in the archive and served
 * from there, or, for a dry run, shared as temporary files. Either way the
 * run prints the page's link.
 */
import { basename } from "node:path";
import { join } from "node:path";

import {
  addEntry,
  archiveDir,
  DEFAULT_PORT,
  type Entry,
  oneLine,
  readEntries,
  serveArchive,
  stamp,
} from "./archive.ts";
import {
  type Config,
  dayPath,
  look,
  openOn,
  readDay,
  share,
  writeDay,
} from "./io.ts";
import { longDate } from "./model.ts";
import { renderIndex } from "./render.ts";

export interface Published {
  folder: string;
  /** The page's link. */
  url: string | null;
  /** The link of the list of every archived page. */
  indexUrl: string | null;
  /** A fixed link that always leads to the newest page of this kind. */
  latestUrl: string | null;
  shareError: string | null;
  openError: string | null;
}

/**
 * Publish a page that is already written to `folder`. `how` is "archive"
 * for a real run, "temporary" for a share that expires, and "none" to
 * leave the page on disk.
 */
export function publishPage(input: {
  date: string;
  type: Entry["type"];
  folder: string;
  summary: string;
  config: Config;
  root?: string;
  how: "archive" | "temporary" | "none";
  open: boolean;
  now?: Date;
}): Published {
  const { config, date, folder } = input;
  const out: Published = {
    folder,
    url: null,
    indexUrl: null,
    latestUrl: null,
    shareError: null,
    openError: null,
  };
  if (input.how === "temporary") {
    const shared = share(
      folder,
      `${input.type === "brief" ? "Morning brief" : "Evening wrap"}, ${longDate(date)}`,
      config.shareTtl,
    );
    // A shared folder is served under its own name, not at the share's root.
    out.url = shared.url
      ? `${shared.url.replace(/\/$/, "")}/${basename(folder)}/index.html`
      : null;
    out.shareError = shared.error;
  }
  if (input.how === "archive") {
    const dir = archiveDir(config);
    const stamped = `${stamp(input.now ?? new Date(), config.timezone)}-${input.type}`;
    // Two days rendered in the same minute must not share a folder.
    const taken = readEntries(dir).find((e) => e.name === stamped);
    const name =
      taken && taken.date !== date ? `${stamped}-for-${date}` : stamped;
    const entries = addEntry(
      dir,
      { name, date, type: input.type, summary: oneLine(input.summary) },
      folder,
      dayPath(date, input.root),
    );
    writeFileSync(join(dir, "index.html"), renderIndex(entries, look(config)));
    const served = serveArchive(dir, config.archivePort ?? DEFAULT_PORT);
    out.shareError = served.error;
    if (served.url) {
      out.indexUrl = `${served.url}/`;
      out.url = `${served.url}/${name}/`;
      out.latestUrl = `${served.url}/${input.type}/`;
      const day = readDay(date, input.root);
      writeDay(
        {
          ...day,
          links: { ...day.links, [input.type]: out.url, archive: out.indexUrl },
        },
        input.root,
      );
    }
  }
  if (out.url && input.open && config.openOn)
    out.openError = openOn(config.openOn, out.url);
  return out;
}
