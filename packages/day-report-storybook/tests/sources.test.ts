/**
 * The Storybook is published on the web, so its sources may read only the
 * made-up fixtures. These tests hold every story, fixture and script of this
 * package to the rules in policy.ts, and check that the rules catch the ways
 * a real day file could reach a page.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  dataOnly,
  pageProducer,
  pictureComparer,
  pictureTaker,
} from "./policy.ts";

const day = join(import.meta.dir, "../../../plugins/commander/scripts/day");
const scripts = join(import.meta.dir, "../scripts");

const sources = (dir: string) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));

const DAY = "../../../plugins/commander/scripts/day";

describe("the Storybook's sources", () => {
  it("stories import only the frame helper, the parts and the fixtures, and hold no file or outside access", () => {
    const allowed =
      /^(\.\/frame\.ts|@storybook\/html-vite|\.\.\/(parts|fixtures)\/[\w-]+\.ts)$/;
    for (const { name, text } of sources(join(day, "stories")))
      expect({ name, reasons: dataOnly(text, allowed) }).toEqual({
        name,
        reasons: [],
      });
  });

  it("fixtures import only each other and the plugin's types", () => {
    const allowed =
      /^(\.\/[\w-]+\.ts|\.\.\/(io|model|prs|weather|waiting)\.ts)$/;
    for (const { name, text } of sources(join(day, "fixtures"))) {
      expect({ name, reasons: dataOnly(text, allowed) }).toEqual({
        name,
        reasons: [],
      });
      // From the plugin's own modules a fixture takes types and nothing that runs.
      for (const [, type, from] of text.matchAll(
        /import\s+(type\s+)?[^;]*?\s+from\s+"(\.\.\/[^"]+)"/g,
      ))
        expect(`${name}: ${from} ${type ? "type" : "run time"}`).toBe(
          `${name}: ${from} type`,
        );
    }
  });

  // A story runs a part in the browser, so a part may reach nothing but
  // its data. From the modules that can read a real day it takes types only.
  it("parts read no file, and take only modules that read none", () => {
    const pure = [
      "agenda",
      "charts",
      "html",
      "model",
      "prs",
      "render-agenda",
      "render-prs",
    ];
    const allowed = new RegExp(
      `^(\\./[\\w-]+\\.ts|\\.\\./(${pure.join("|")}|io|waiting|weather)\\.ts)$`,
    );
    for (const { name, text } of sources(join(day, "parts"))) {
      expect({ name, reasons: dataOnly(text, allowed) }).toEqual({
        name,
        reasons: [],
      });
      for (const [, type, from] of text.matchAll(
        /import\s+(type\s+)?[^;]*?\s+from\s+"\.\.\/((?:io|waiting|weather)\.ts)"/g,
      ))
        expect(`${name}: ${from} ${type ? "type" : "run time"}`).toBe(
          `${name}: ${from} type`,
        );
    }
    for (const name of pure)
      expect({
        name,
        reasons: dataOnly(
          readFileSync(join(day, `${name}.ts`), "utf8"),
          new RegExp(`^\\./(${pure.join("|")})\\.ts$`),
        ),
      }).toEqual({ name, reasons: [] });
  });

  it("the scripts that decide what a page holds read no file", () => {
    const names = sources(scripts)
      .map((s) => s.name)
      .sort();
    expect(names).toEqual([
      "compare.system.ts",
      "compare.ts",
      "pages.system.ts",
      "pictures.system.ts",
    ]);
    const rules: Record<string, (text: string) => string[]> = {
      "compare.system.ts": pictureComparer,
      // Arithmetic on pixels: no import and no file.
      "compare.ts": (text) => dataOnly(text, /^$/),
      "pictures.system.ts": pictureTaker,
    };
    for (const { name, text } of sources(scripts))
      expect({
        name,
        reasons: (rules[name] ?? pageProducer)(text),
      }).toEqual({ name, reasons: [] });
  });
});

describe("the rules", () => {
  const ok = `import type { DayFile } from "${DAY}/io.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { briefDay } from "${DAY}/fixtures/brief-day.ts";
import { renderBrief } from "${DAY}/render.ts";`;

  it("accept a script that renders fixtures and writes files", () => {
    expect(pageProducer(ok)).toEqual([]);
  });

  it("reject a read of a file outside the fixtures", () => {
    expect(
      pageProducer(
        `import { readFileSync } from "node:fs";\nconst html = readFileSync("/tmp/report.html", "utf8");`,
      ),
    ).not.toEqual([]);
    expect(
      pageProducer(
        `${ok}\nconst html = await Bun.file("/tmp/report.html").text();`,
      ),
    ).toContain("reads a file");
    expect(pageProducer(`import * as fs from "node:fs";`)).not.toEqual([]);
    expect(pageProducer(`const fs = await import("node:fs");`)).toContain(
      "reads a file",
    );
  });

  it("reject io.ts at run time, which can read a real day", () => {
    expect(
      pageProducer(
        `import { readDay } from "${DAY}/io.ts";\nconst day = readDay("2026-03-12");`,
      ),
    ).toEqual(["imports io.ts at run time, which can read a real day"]);
  });

  it("reject the plugin's other modules, the environment and the network", () => {
    expect(pageProducer(`import { readPrs } from "${DAY}/prs-io.ts";`)).toEqual(
      [`imports ${DAY}/prs-io.ts`],
    );
    expect(pageProducer(`const home = process.env.HOME;`)).toContain(
      "reads the environment",
    );
    expect(
      pageProducer(`const r = await fetch("https://example.com");`),
    ).toContain("uses the network");
    expect(pictureTaker(`import { days } from "./variants.ts";`)).toEqual([
      "imports ./variants.ts",
    ]);
    expect(
      pictureComparer(
        `import { briefDay } from "${DAY}/fixtures/brief-day.ts";`,
      ),
    ).toEqual([`imports ${DAY}/fixtures/brief-day.ts`]);
    expect(dataOnly(`import { readFileSync } from "node:fs";`, /^$/)).toContain(
      "reads or writes a file",
    );
  });
});
