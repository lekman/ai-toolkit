import { expect, test } from "bun:test";

import { repair, repairLine } from "./repair-markdown";

test.each([
  ["escapes a bare tag", "org/ and accounts/<id>/, so", "org/ and accounts/\\<id>/, so"],
  ["keeps a real HTML tag", "line<br>break", "line<br>break"],
  ["keeps code", "path `accounts/<id>/` here", "path `accounts/<id>/` here"],
  ["keeps a link target", "[x](a/<b>/c)", "[x](a/<b>/c)"],
  ["escapes a lone star in a word", "excludes api-test-*/fhir", "excludes api-test-\\*/fhir"],
  [
    "keeps an italic pair next to a stray star",
    "*(moved)* and api-test-*/x",
    "*(moved)* and api-test-\\*/x",
  ],
  ["keeps balanced italics", "a *word* here", "a *word* here"],
  ["keeps bold", "**Title.** text", "**Title.** text"],
])("%s", (_, input, expected) => {
  expect(repairLine(input)).toBe(expected);
});

test("unquotes a stray item in a work log list", () => {
  const log = "- [x] one\n> - [ ] two\n- [x] three";
  expect(repair(log, true).text).toBe("- [x] one\n- [ ] two\n- [x] three");
});

test("leaves quoted items on the dashboard", () => {
  const dash = "- [x] one\n> - [ ] two";
  expect(repair(dash, false).fixes).toEqual([]);
});

test("skips front matter", () => {
  expect(repair("---\ntags: <x>\n---\nbody", false).fixes).toEqual([]);
});
