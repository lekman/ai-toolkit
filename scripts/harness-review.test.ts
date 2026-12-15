import { describe, expect, test } from "bun:test";

import {
  changelogVersions,
  countBoosters,
  due,
  feedbackCounts,
  firstWorkingDay,
  home,
  imports,
  mainModels,
  noteName,
  plist,
  renderNote,
  type State,
  versionsSince,
} from "./harness-review";

const state = (over: Partial<State> = {}): State => ({
  claudeCode: "2.1.347",
  client: "acme",
  lastReview: "2026-12",
  models: ["claude-opus-5-5", "claude-sonnet-5-5"],
  ...over,
});

describe("firstWorkingDay", () => {
  test("skips a weekend at the start of the month", () => {
    // 1 May 2027 is a Saturday.
    expect(firstWorkingDay(new Date(2027, 4, 20)).getDate()).toBe(3);
  });

  test("is the 1st when that is a weekday", () => {
    // 1 December 2026 is a Tuesday.
    expect(firstWorkingDay(new Date(2026, 11, 15)).getDate()).toBe(1);
  });
});

describe("due", () => {
  const models = ["claude-opus-5-5", "claude-sonnet-5-5"];

  test("opens nothing in a month that already has a review", () => {
    expect(due(state(), new Date(2026, 11, 20), models)).toBeNull();
  });

  test("opens the monthly review on the first working day", () => {
    // 1 January 2027 is a Friday.
    expect(due(state(), new Date(2027, 0, 1), models)).toEqual({
      kind: "monthly",
    });
  });

  test("opens it on a later day when the job missed the first", () => {
    expect(due(state(), new Date(2027, 0, 12), models)).toEqual({
      kind: "monthly",
    });
  });

  test("waits for the first working day when the month starts on a weekend", () => {
    expect(
      due(state({ lastReview: "2027-04" }), new Date(2027, 4, 1), models),
    ).toBeNull();
    expect(
      due(state({ lastReview: "2027-04" }), new Date(2027, 4, 3), models),
    ).toEqual({
      kind: "monthly",
    });
  });

  test("opens a review for a new main model in a month already reviewed", () => {
    expect(
      due(state(), new Date(2026, 11, 20), [...models, "claude-fable-5-3"]),
    ).toEqual({ kind: "model", models: ["claude-fable-5-3"] });
  });

  test("does not count a model that left the list", () => {
    expect(
      due(state(), new Date(2026, 11, 20), ["claude-opus-5-5"]),
    ).toBeNull();
  });

  test("does not read every model as new when the state has none", () => {
    expect(
      due(state({ models: [] }), new Date(2026, 11, 20), models),
    ).toBeNull();
  });
});

test("mainModels keeps the main section only", () => {
  const json = JSON.stringify({
    catalog: {
      config: {
        models: [
          { id: "claude-opus-5-5", section: "main" },
          { id: "claude-opus-5", section: "overflow" },
          { id: "claude-haiku-5-5", section: "main" },
        ],
      },
    },
  });
  expect(mainModels(json)).toEqual(["claude-opus-5-5", "claude-haiku-5-5"]);
  expect(mainModels("{}")).toEqual([]);
});

describe("changelog", () => {
  const log =
    "# Changelog\n\n## 2.1.349\n\n- a\n\n## 2.1.348\n\n- b\n\n## 2.1.347\n\n- c\n";

  test("lists versions newest first", () => {
    expect(changelogVersions(log)).toEqual(["2.1.349", "2.1.348", "2.1.347"]);
  });

  test("lists the releases after the last review", () => {
    expect(versionsSince(changelogVersions(log), "2.1.347")).toEqual([
      "2.1.349",
      "2.1.348",
    ]);
    expect(versionsSince(changelogVersions(log), "2.1.349")).toEqual([]);
  });

  test("lists every release when the last one is not in the changelog", () => {
    expect(versionsSince(changelogVersions(log), "2.0.1")).toHaveLength(3);
  });
});

test("countBoosters counts emphasis words and leaves condition markers", () => {
  expect(
    countBoosters(
      "**NEVER** do X. You MUST do Y. **WHEN** Z, **AFTER** W. Never mind.",
    ),
  ).toBe(2);
});

test("feedbackCounts counts outcomes from a date on", () => {
  const log = [
    JSON.stringify({ date: "2026-11-30", outcome: "ok" }),
    JSON.stringify({ date: "2026-12-01", outcome: "ok" }),
    JSON.stringify({ date: "2026-12-02", outcome: "failed" }),
    "not json",
    "",
  ].join("\n");
  expect(feedbackCounts(log, "2026-12-01")).toEqual({
    failed: 1,
    ok: 1,
    unreadable: 1,
  });
});

test("imports resolves the standards' imports to repository paths", () => {
  expect(
    imports("# Title\n\n@SOUL.md\n\n@../rules/sharing.md\n\n[note]\n"),
  ).toEqual(["standards/SOUL.md", "rules/sharing.md"]);
});

describe("renderNote", () => {
  const numbers = {
    alwaysLoaded: { chars: 43000, files: 15 },
    boosters: [
      { count: 0, file: "standards/SOUL.md" },
      { count: 2, file: "standards/BIAS.md" },
    ],
    claudeCode: { now: "2.1.349", since: ["2.1.349", "2.1.348"] },
    feedback: { failed: 1, ok: 9 },
    models: { added: [], main: ["claude-opus-5-5"] },
  };

  test("a monthly note names the month and the release range", () => {
    const note = renderNote({ kind: "monthly" }, numbers, new Date(2027, 0, 4));
    expect(note).toContain("# Harness Review 2027-01");
    expect(note).toContain(
      "| Releases since the last review | 2 (2.1.348 to 2.1.349) |",
    );
    expect(note).toContain("| Booster words | 2 (`standards/BIAS.md` 2) |");
    expect(note).toContain("| Skill outcomes this month | 1 failed, 9 ok |");
    expect(note).toContain("/doctor prompt-audit");
  });

  test("a model note names the model", () => {
    const note = renderNote(
      { kind: "model", models: ["claude-fable-5-3"] },
      {
        ...numbers,
        models: { added: ["claude-fable-5-3"], main: ["claude-fable-5-3"] },
      },
      new Date(2027, 1, 17),
    );
    expect(note).toContain("# Harness Review 2027-02-17");
    expect(note).toContain("lists a new main model: claude-fable-5-3");
    expect(note).toContain("| New main models | claude-fable-5-3 |");
  });
});

test("plist runs the command every morning and escapes it for XML", () => {
  const body = plist(
    "exec bun 'a&b.ts' run",
    "/tmp/log",
    "/usr/bin",
    "/tmp/state",
  );
  expect(body).toContain("<string>exec bun 'a&amp;b.ts' run</string>");
  expect(body).toContain("<key>StartCalendarInterval</key>");
  expect(body).toContain("<integer>9</integer>");
  expect(body).toContain(
    "<key>HARNESS_REVIEW_HOME</key>\n    <string>/tmp/state</string>",
  );
});

test("noteName gives each model its own note and each month one note", () => {
  const day = new Date(2027, 1, 17);
  expect(noteName({ kind: "monthly" }, day)).toBe("2027-02");
  expect(noteName({ kind: "model", models: ["claude-fable-5-3"] }, day)).toBe(
    "model claude-fable-5-3",
  );
  expect(noteName({ kind: "model", models: ["claude-opus-6"] }, day)).not.toBe(
    noteName({ kind: "model", models: ["claude-fable-5-3"] }, day),
  );
});

test("home resolves a relative state folder to an absolute path", () => {
  const before = process.env.HARNESS_REVIEW_HOME;
  process.env.HARNESS_REVIEW_HOME = "./state";
  try {
    expect(home()).toBe(`${process.cwd()}/state`);
  } finally {
    if (before === undefined) delete process.env.HARNESS_REVIEW_HOME;
    else process.env.HARNESS_REVIEW_HOME = before;
  }
});
