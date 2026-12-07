import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { atVersion, CONTRACT_VERSION, withoutPrivate } from "./contract.ts";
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

  it("reads a file written before versions as it is", () => {
    mkdirSync(join(root, "days"), { recursive: true });
    writeFileSync(dayPath(briefDay.date, root), JSON.stringify(briefDay));
    expect(readDay(briefDay.date, root).version).toBeUndefined();
  });
});

describe("withoutPrivate", () => {
  it("drops the finance pack, the account actions, the summary and the links, and nothing else", () => {
    const day = {
      ...briefDay,
      links: { wrap: "https://example.test/wrap.html" },
      wrap: { ...wrapDay.wrap!, summary: "Cash stands at 9,876." },
    };
    const open = withoutPrivate(day);
    expect(open.links).toBeUndefined();
    expect(open.wrap!.summary).toBeUndefined();
    expect(open.wrap!.notes).toEqual(day.wrap!.notes);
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

describe("a day at another version", () => {
  const later = { date: "2026-03-12", version: CONTRACT_VERSION + 1 };

  it("is not given the current version's number", () => {
    expect(() => atVersion(later)).toThrow("version");
    expect(() => withoutPrivate(later)).toThrow("version");
    expect(atVersion({ date: "2026-03-12" }).version).toBe(CONTRACT_VERSION);
  });

  it("is not written over", () => {
    expect(() => writeDay(later, root)).toThrow("version");
    expect(existsSync(dayPath(later.date, root))).toBe(false);
  });
});

describe("the export command", () => {
  const run = (...args: string[]) => {
    const done = Bun.spawnSync(
      ["bun", join(import.meta.dir, "export.ts"), ...args],
      { env: { ...process.env, COMMANDER_HOME: root } },
    );
    return {
      code: done.exitCode,
      err: done.stderr.toString(),
      out: done.stdout.toString(),
    };
  };
  const store = (day: object & { date: string }) => {
    mkdirSync(join(root, "days"), { recursive: true });
    writeFileSync(dayPath(day.date, root), JSON.stringify(day));
  };

  it("prints a day without money or links, and with them when asked", () => {
    store({
      ...wrapDay,
      links: { wrap: "https://example.test/wrap.html" },
    });
    const open = run("--date", wrapDay.date);
    expect(open.code).toBe(0);
    expect(JSON.parse(open.out).wrap.admin).toBeNull();
    expect(open.out).not.toContain("example.test");
    const all = JSON.parse(run("--date", wrapDay.date, "--private").out);
    expect(all.wrap.admin).toEqual(wrapDay.wrap!.admin);
    expect(all.links.wrap).toContain("example.test");
  });

  it("prints a file that holds only its date", () => {
    store({ date: "2026-03-12" });
    expect(JSON.parse(run("--date", "2026-03-12").out)).toEqual({
      date: "2026-03-12",
      version: CONTRACT_VERSION,
    });
  });

  it("fails for a day with no file, a date with no day and another version", () => {
    expect(run("--date", "2026-03-13").code).toBe(1);
    store({ date: "2026-03-12", version: CONTRACT_VERSION + 1 });
    expect(run("--date", "2026-03-12").err).toContain("version");
    for (const args of [["--date"], ["--date", "--private"]]) {
      const bare = run(...args);
      expect(bare.code).toBe(1);
      expect(bare.err).toContain("--date needs a day");
    }
  });
});
