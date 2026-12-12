import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { ICatalogStore } from "./interfaces";

/** The catalog file on disk, and its schema on disk or over HTTP. */
export class DiskCatalogStore implements ICatalogStore {
  /** The schema from a file, or over HTTP with a 15-second limit. */
  async loadSchema(location: string): Promise<Record<string, unknown>> {
    if (/^https?:\/\//.test(location)) {
      let res: Response;
      try {
        res = await fetch(location, { signal: AbortSignal.timeout(15_000) });
      } catch (e) {
        throw new Error(
          `Could not fetch the schema from ${location}: ${(e as Error).message}`,
          { cause: e },
        );
      }
      if (!res.ok)
        throw new Error(
          `Could not fetch the schema from ${location}: HTTP ${res.status}`,
        );
      try {
        return (await res.json()) as Record<string, unknown>;
      } catch (e) {
        throw new Error(
          `Could not read the schema from ${location}: ${(e as Error).message}`,
          { cause: e },
        );
      }
    }
    return JSON.parse(readFileSync(location, "utf8")) as Record<
      string,
      unknown
    >;
  }

  /** A file's text, or null when there is none. */
  read(path: string): null | string {
    try {
      return readFileSync(path, "utf8");
    } catch (e) {
      // Only a missing file is "no file". Any other error stops the run, so an
      // unreadable catalog is never replaced by a new one.
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  /** Writes the file, making its folder first. */
  write(path: string, text: string): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}
