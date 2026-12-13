import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { check, entries, memoryFolders, overlap, report } from "./memory-check";

const kinds = (index: string, files: string[]) =>
  check(index, files).map((f) => f.kind);

test("a tidy index has no findings", () => {
  const index =
    "- [Tabs](tabs.md) — indent with tabs in the parser\n- [Deploys](deploys.md) — release on Tuesdays\n";
  expect(check(index, ["MEMORY.md", "tabs.md", "deploys.md"])).toEqual([]);
});

test("reads list entries and skips other lines", () => {
  const found = entries(
    "# Index\n\n- [One](one.md) — first hook\nprose line\n* [Two](two.md)\n",
  );
  expect(found.map((e) => [e.line, e.title, e.link])).toEqual([
    [3, "One", "one.md"],
    [5, "Two", "two.md"],
  ]);
});

test("reports two entries that say nearly the same", () => {
  const index =
    "- [Parser tabs](a.md) — indent parser files with tabs\n- [Tabs in parser](b.md) — parser files indent with tabs\n- [Deploys](c.md) — release on Tuesdays\n";
  const found = check(index, ["a.md", "b.md", "c.md"]);
  expect(found).toHaveLength(1);
  expect(found[0].kind).toBe("duplicate");
  expect(found[0].text).toContain("lines 1 and 2");
});

test("reports two entries that link the same file", () => {
  const index =
    "- [Tabs](a.md) — indent with tabs\n- [Releases](a.md) — ship on Tuesdays\n";
  expect(check(index, ["a.md"])[0].text).toContain("same file");
});

test("reports a link to a missing file and a file the index leaves out", () => {
  const index = "- [Gone](gone.md) — was here\n";
  expect(kinds(index, ["MEMORY.md", "extra.md", "notes.txt"])).toEqual([
    "dead-link",
    "unlisted",
  ]);
});

test("does not treat a web address as a missing file", () => {
  expect(
    check("- [Board](https://example.com/board) — the team board\n", []),
  ).toEqual([]);
});

test("reads a link with an encoded space and an anchor", () => {
  expect(
    check("- [Note](my%20note.md#top) — a hook\n", ["my note.md"]),
  ).toEqual([]);
});

test("reads a link that starts with ./ and keeps a broken percent escape", () => {
  expect(check("- [Tabs](./tabs.md) — a hook\n", ["tabs.md"])).toEqual([]);
  expect(check("- [Progress](100%.md) — a hook\n", ["100%.md"])).toEqual([]);
});

test("warns before the index passes what Claude Code loads", () => {
  const many =
    Array.from(
      { length: 170 },
      (_, i) => `- [T${i}](f${i}.md) — q${i}xyz`,
    ).join("\n") + "\n";
  const files = Array.from({ length: 170 }, (_, i) => `f${i}.md`);
  const found = check(many, files);
  expect(found.map((f) => f.kind)).toEqual(["size"]);
  expect(found[0].text).toContain("170 lines");

  const heavy = `- [Big](big.md) — ${"word ".repeat(4200)}\n`;
  expect(kinds(heavy, ["big.md"])).toEqual(["size", "long-entry"]);
});

test("overlap is the shared part of two word sets", () => {
  expect(overlap(new Set(["a", "b"]), new Set(["b", "c"]))).toBeCloseTo(1 / 3);
  expect(overlap(new Set(), new Set(["b"]))).toBe(0);
});

test("finds memory folders under every account folder and reports them", () => {
  const home = mkdtempSync(join(tmpdir(), "memory-check-"));
  const tidy = join(home, ".claude", "projects", "one", "memory");
  const messy = join(home, ".claude-b", "projects", "two", "memory");
  mkdirSync(tidy, { recursive: true });
  mkdirSync(messy, { recursive: true });
  mkdirSync(join(home, ".claude", "projects", "no-index", "memory"), {
    recursive: true,
  });
  writeFileSync(
    join(tidy, "MEMORY.md"),
    "- [Tabs](tabs.md) — indent with tabs\n",
  );
  writeFileSync(join(tidy, "tabs.md"), "x");
  writeFileSync(join(messy, "MEMORY.md"), "- [Gone](gone.md) — was here\n");

  mkdirSync(join(home, ".claude-c"));
  symlinkSync(
    join(home, ".claude", "projects"),
    join(home, ".claude-c", "projects"),
  );

  const folders = memoryFolders(home);
  expect(folders).toEqual([tidy, messy]);
  const text = report(folders);
  expect(text).toContain(`${messy}\n  dead-link: line 1 links to gone.md`);
  expect(text).not.toContain(`${tidy}\n`);
  expect(text).toContain(
    "Memory indexes checked: 2, with nothing to report: 1.",
  );
});
