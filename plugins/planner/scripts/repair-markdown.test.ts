import { expect, test } from "bun:test";

import { repair, repairLine } from "./repair-markdown";

test.each([
  [
    "escapes a bare tag",
    "org/ and accounts/<id>/, so",
    "org/ and accounts/\\<id>/, so",
  ],
  ["keeps a real HTML tag", "line<br>break", "line<br>break"],
  ["keeps code", "path `accounts/<id>/` here", "path `accounts/<id>/` here"],
  ["keeps a link target", "[x](a/<b>/c)", "[x](a/<b>/c)"],
  [
    "escapes a lone star in a word",
    "excludes api-test-*/fhir",
    "excludes api-test-\\*/fhir",
  ],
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

test("leaves a fenced code block as written", () => {
  const text =
    "before <id>\n```sh\nls accounts/<id>/ api-test-*\n```\nafter <id>";
  expect(repair(text, false).text).toBe(
    "before \\<id>\n```sh\nls accounts/<id>/ api-test-*\n```\nafter \\<id>",
  );
});

test("a second run changes nothing", () => {
  const text =
    "- [x] one accounts/<id>/ and api-test-*/fhir\n> - [ ] two *(moved)* x-*\n- [x] three";
  const once = repair(text, true);
  expect(once.fixes).toHaveLength(2);
  expect(repair(once.text, true)).toEqual({ fixes: [], text: once.text });
});

test.each([
  [
    "keeps a heading element",
    "<h1>Title</h1> and <blockquote>",
    "<h1>Title</h1> and <blockquote>",
  ],
  [
    "keeps a code span of two backticks",
    "see ``accounts/<id>/`` here",
    "see ``accounts/<id>/`` here",
  ],
  [
    "keeps a star between spaces",
    "2 * 3 and api-test-*/x",
    "2 * 3 and api-test-\\*/x",
  ],
  ["escapes tags that stand side by side", "<id><name>", "\\<id>\\<name>"],
  [
    "keeps emphasis inside a word next to a stray star",
    "foo*bar*baz api-test-*/x",
    "foo*bar*baz api-test-\\*/x",
  ],
])("%s", (_, input, expected) => {
  expect(repairLine(input)).toBe(expected);
  expect(repairLine(expected)).toBe(expected);
});

test("skips front matter in a file with CRLF line ends", () => {
  const text = "---\r\ntitle: <x>\r\n---\r\nbody <id>\r";
  expect(repair(text, false).text).toBe(
    "---\r\ntitle: <x>\r\n---\r\nbody \\<id>\r",
  );
});

test("a fence closes only on its own marker, at least as long", () => {
  const text = "````md\n```\n<id>\n```\n````\n<id>\n~~~\n```\n<id>\n~~~";
  expect(repair(text, false).text).toBe(
    "````md\n```\n<id>\n```\n````\n\\<id>\n~~~\n```\n<id>\n~~~",
  );
});

test("unquotes a whole run of stray items in one run", () => {
  const log = "> - [ ] a\n> - [ ] b\n- [ ] c\n\n> - [ ] quoted alone";
  const once = repair(log, true);
  expect(once.text).toBe("- [ ] a\n- [ ] b\n- [ ] c\n\n> - [ ] quoted alone");
  expect(repair(once.text, true).fixes).toEqual([]);
});
