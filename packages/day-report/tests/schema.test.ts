import Ajv from "ajv";
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import {
  CONTRACT_VERSION,
  type DayFile,
  PRIVATE_PARTS,
  withoutPrivate,
} from "../../../plugins/commander/scripts/day/contract.ts";
import { briefDay } from "../../../plugins/commander/scripts/day/fixtures/brief-day.ts";
import { wrapDay } from "../../../plugins/commander/scripts/day/fixtures/wrap-day.ts";
import { generate, schemaPath } from "../scripts/schema.system.ts";

const committed = JSON.parse(readFileSync(schemaPath, "utf8")) as Record<
  string,
  unknown
>;
// The made-up days hold fields the schema's own vocabulary does not know
// ("x-version", "x-private"), so strict mode is off.
const valid = new Ajv({ allErrors: true, strict: false }).compile(committed);
const errors = (day: unknown) => (valid(day) ? [] : (valid.errors ?? []));

describe("day.schema.json", () => {
  it("is what the types in contract.ts give", () => {
    // Run 'bun run schema' in packages/day-report when this fails.
    expect(committed).toEqual(generate());
  });

  it("names the contract's version and its private parts", () => {
    expect(committed["x-version"]).toBe(CONTRACT_VERSION);
    expect(committed["x-private"]).toEqual([
      "/brief/adminActions",
      "/wrap/admin",
      "/wrap/summary",
      "/links",
    ]);
    expect([...PRIVATE_PARTS]).toEqual([
      "brief.adminActions",
      "wrap.admin",
      "wrap.summary",
      "links",
    ]);
  });

  it("accepts no version and the current one, and no other", () => {
    expect(errors({ date: "2026-03-12" })).toEqual([]);
    expect(errors({ date: "2026-03-12", version: CONTRACT_VERSION })).toEqual(
      [],
    );
    for (const version of [1.5, CONTRACT_VERSION + 1, "1"])
      expect(errors({ date: "2026-03-12", version })).not.toEqual([]);
  });

  it("refuses a date that is not written as a day", () => {
    for (const date of ["Thursday", "2026-3-12", "12/03/2026"])
      expect(errors({ date })).not.toEqual([]);
  });

  it("accepts the made-up brief day and wrap day", () => {
    expect(errors(briefDay)).toEqual([]);
    expect(errors(wrapDay)).toEqual([]);
  });

  it("accepts a day with a field it does not know", () => {
    expect(errors({ ...wrapDay, mood: "calm" })).toEqual([]);
  });

  it("rejects a day with no date, and a wrap with no tasks done", () => {
    expect(errors({ ...wrapDay, date: undefined })).not.toEqual([]);
    expect(
      errors({ ...wrapDay, wrap: { ...wrapDay.wrap!, done: undefined } }),
    ).not.toEqual([]);
  });
});

describe("withoutPrivate", () => {
  const day: DayFile = {
    ...briefDay,
    links: { wrap: "https://example.test/archive/2026-03-12/wrap.html" },
    wrap: { ...wrapDay.wrap!, summary: "A usual day. Cash stands at 9,876." },
  };

  it("has money to leave out in the made-up days", () => {
    expect(day.brief!.adminActions!.length).toBeGreaterThan(0);
    expect(day.wrap!.admin).not.toBeNull();
  });

  it("leaves out the finance pack and the account actions", () => {
    const open = withoutPrivate(day);
    expect(open.wrap!.admin).toBeNull();
    expect("adminActions" in open.brief!).toBe(false);
    expect(open.version).toBe(CONTRACT_VERSION);
  });

  it("leaves out the summary, which names money, and the links to the pages", () => {
    const text = JSON.stringify(withoutPrivate(day));
    expect(text).not.toContain("9,876");
    expect(text).not.toContain("example.test");
  });

  it("keeps everything else, and does not change the day it was given", () => {
    const before = structuredClone(day);
    const open = withoutPrivate(day);
    expect(day).toEqual(before);
    expect(open).toEqual({
      ...day,
      brief: { ...day.brief!, adminActions: undefined },
      links: undefined,
      version: CONTRACT_VERSION,
      wrap: { ...day.wrap!, admin: null, summary: undefined },
    });
  });

  it("gives a day the schema accepts", () => {
    expect(errors(withoutPrivate(day))).toEqual([]);
  });

  it("holds none of the figures that stand only in the private parts", () => {
    const text = JSON.stringify(withoutPrivate(day));
    const secret = JSON.stringify([day.wrap!.admin, day.brief!.adminActions]);
    // The rest of the day, put together by hand. A figure that also stands
    // there, such as a date's year, is not a money figure.
    const rest = JSON.stringify({
      ...day,
      brief: { ...day.brief!, adminActions: undefined },
      wrap: { ...day.wrap!, admin: null },
    });
    const figures = (secret.match(/\d[\d,.]{3,}/g) ?? []).filter(
      (figure) => !rest.includes(figure),
    );
    expect(figures.length).toBeGreaterThan(5);
    for (const figure of figures) expect(text).not.toContain(figure);
  });
});
