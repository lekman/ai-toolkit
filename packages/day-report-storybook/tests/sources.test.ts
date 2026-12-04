/**
 * The Storybook is published on the web, so its sources may read only the
 * made-up fixtures. These tests fail when a story, a fixture or a script of
 * this package could read a real day file or anything else on the machine.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const day = join(import.meta.dir, "../../../plugins/commander/scripts/day");

const sources = (dir: string) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));

/** What reaches outside the repository: the home folder, the environment, a command or the network. */
const OUTSIDE =
  /homedir|\.claude\b|COMMANDER_HOME|process\.env\.(?!CHROME_PATH)|child_process|Bun\.spawn|\bfetch\(/;

describe("the Storybook's sources", () => {
  it("stories and fixtures read no file and nothing outside the repository", () => {
    for (const dir of ["stories", "fixtures"])
      for (const { name, text } of sources(join(day, dir))) {
        expect(`${dir}/${name}: ${/node:fs|Bun\.file/.test(text)}`).toBe(
          `${dir}/${name}: false`,
        );
        expect(`${dir}/${name}: ${OUTSIDE.test(text)}`).toBe(
          `${dir}/${name}: false`,
        );
      }
  });

  it("stories import only the frame helper and Storybook's types", () => {
    for (const { name, text } of sources(join(day, "stories"))) {
      const imports = [...text.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
      for (const from of imports)
        expect(`${name}: ${from}`).toMatch(
          /: (\.\/frame\.ts|@storybook\/html-vite|day-report-pages)$/,
        );
    }
  });

  it("the scripts take their days from the fixtures alone", () => {
    for (const { name, text } of sources(join(import.meta.dir, "../scripts"))) {
      expect(`${name}: ${OUTSIDE.test(text)}`).toBe(`${name}: false`);
      for (const [, from] of text.matchAll(/from "(\.[^"]+)"/g))
        expect(`${name}: ${from}`).toMatch(
          /: (\.\/variants\.ts|\.\.\/\.\.\/\.\.\/plugins\/commander\/scripts\/day\/(fixtures\/[\w-]+\.ts|render\.ts|io\.ts))$/,
        );
    }
  });
});
