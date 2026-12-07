import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONTRACT_VERSION, withoutPrivate } from "./contract.ts";
import { briefDay } from "./fixtures/brief-day.ts";
import { wrapDay } from "./fixtures/wrap-day.ts";
import { dayPath, readDay, writeDay } from "./io.ts";

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "day-contract-"));
});
afterEach(() => rmSync(root, { force: true, recursive: true }));

describe("the day file's version", () => {
  it("is written first in every day file", () => {
    const path = writeDay(wrapDay, root);
    const text = readFileSync(path, "utf8");
    expect(text.startsWith(`{\n  "version": ${CONTRACT_VERSION},`)).toBe(true);
    expect(readDay(wrapDay.date, root)).toEqual({
      version: CONTRACT_VERSION,
      ...wrapDay,
    });
  });

  it("replaces the version a day was read with", () => {
    writeDay({ ...wrapDay, version: 0 }, root);
    expect(readDay(wrapDay.date, root).version).toBe(CONTRACT_VERSION);
  });

  it("reads a file written before versions as it is", () => {
    mkdirSync(join(root, "days"), { recursive: true });
    writeFileSync(dayPath(briefDay.date, root), JSON.stringify(briefDay));
    expect(readDay(briefDay.date, root).version).toBeUndefined();
  });
});

describe("withoutPrivate", () => {
  it("drops the finance pack and the account actions, and nothing else", () => {
    const day = { ...briefDay, wrap: wrapDay.wrap };
    const open = withoutPrivate(day);
    expect(open.wrap!.admin).toBeNull();
    expect(open.brief!.adminActions).toBeUndefined();
    expect(open.wrap!.done).toEqual(day.wrap!.done);
    expect(open.brief!.planned).toEqual(day.brief!.planned);
    expect(open.standup).toEqual(day.standup);
  });

  it("handles a day with only a stand-up", () => {
    expect(withoutPrivate({ date: "2026-03-12" })).toEqual({
      date: "2026-03-12",
      version: CONTRACT_VERSION,
    });
  });
});
