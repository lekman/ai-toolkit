import { describe, expect, test } from "bun:test";

import type { Config } from "./io.ts";
import type { Pr, PrData } from "./prs.ts";

import { type Gh, logins, readPrs } from "./prs-io.ts";
import {
  actions,
  belowOf,
  clientIdOf,
  clientsOf,
  pipeline,
  repoClients,
  stacks,
  stage,
  teamReviewOwners,
  waitsOn,
} from "./prs.ts";
import { briefPrs, eveningPrs, prPointer, prTiles } from "./render-prs.ts";

const pr = (number: number, over: Partial<Pr> = {}): Pr => ({
  repo: "acme/web-portal",
  number,
  title: `Change ${number}`,
  url: `https://github.com/acme/web-portal/pull/${number}`,
  client: "Acme",
  createdAt: "2026-03-01T09:00:00Z",
  draft: false,
  review: "",
  merge: "CLEAN",
  failing: false,
  pending: false,
  reviewers: [],
  base: "main",
  head: `branch-${number}`,
  ...over,
});

describe("stage", () => {
  test("the first rule that fits decides", () => {
    expect(stage(pr(1, { draft: true, failing: true }))).toBe("draft");
    expect(stage(pr(1, { failing: true, review: "APPROVED" }))).toBe("fix");
    expect(stage(pr(1, { merge: "DIRTY", review: "APPROVED" }))).toBe("fix");
    expect(stage(pr(1, { review: "APPROVED", reviewers: ["sam"] }))).toBe(
      "approved",
    );
    expect(stage(pr(1, { reviewers: ["sam"], pending: true }))).toBe("review");
    expect(stage(pr(1, { review: "REVIEW_REQUIRED" }))).toBe("review");
    expect(stage(pr(1, { pending: true }))).toBe("checks");
    expect(stage(pr(1))).toBe("none");
  });
});

/** 1 is in review; 2 and 3 are approved on top of it; 4 is in review on top of 3. */
const stacked = [
  pr(3, { base: "branch-2", review: "APPROVED" }),
  pr(1, { reviewers: ["sam"] }),
  pr(4, { base: "branch-3", reviewers: ["sam"] }),
  pr(2, { base: "branch-1", review: "APPROVED" }),
  pr(9, { review: "APPROVED", merge: "BEHIND" }),
  pr(8, { failing: true }),
  pr(7, { repo: "acme/api", base: "branch-1" }),
];

describe("stacks", () => {
  test("a stack is drawn bottom first, and larger stacks come first", () => {
    const found = stacks(stacked).map((s) => s.map((p) => p.number));
    expect(found[0]).toEqual([1, 2, 3, 4]);
    expect(found.slice(1).every((s) => s.length === 1)).toBe(true);
    expect(found.flat().sort()).toEqual([1, 2, 3, 4, 7, 8, 9]);
  });

  test("the same branch name in another repository is not a stack", () => {
    expect(belowOf(stacked).has(stacked[6]!)).toBe(false);
  });

  test("a pull request waits on the lowest one below it that is not approved", () => {
    const below = belowOf(stacked);
    const by = (n: number) => stacked.find((p) => p.number === n)!;
    expect(waitsOn(by(4), below)?.number).toBe(1);
    expect(waitsOn(by(2), below)?.number).toBe(1);
    expect(waitsOn(by(1), below)).toBeNull();
  });

  test("when all below are approved it waits on the bottom", () => {
    const all = [
      pr(1, { review: "APPROVED" }),
      pr(2, { base: "branch-1", review: "APPROVED" }),
      pr(3, { base: "branch-2" }),
    ];
    expect(waitsOn(all[2]!, belowOf(all))?.number).toBe(1);
  });

  test("branches that point at each other do not loop", () => {
    const loop = [pr(1, { base: "branch-2" }), pr(2, { base: "branch-1" })];
    expect(stacks(loop).flat()).toHaveLength(2);
    expect(waitsOn(loop[0]!, belowOf(loop))?.number).toBe(2);
  });
});

describe("actions", () => {
  const todo = actions(stacked);

  test("the bottom that holds up the most approved pull requests comes first", () => {
    expect(todo.unblock.map((u) => [u.pr.number, u.unblocks])).toEqual([
      [1, 2],
    ]);
    expect(todo.stuck.map((p) => p.number).sort()).toEqual([2, 3]);
  });

  test("merge lists what has nothing below it and is approved or needs no review", () => {
    expect(todo.merge.map((p) => p.number).sort()).toEqual([7, 9]);
  });

  test("an approved pull request that GitHub blocks is not offered for merge", () => {
    for (const merge of ["BLOCKED", "UNKNOWN"])
      expect(actions([pr(1, { review: "APPROVED", merge })]).merge).toEqual([]);
    expect(
      actions([pr(1, { review: "APPROVED", merge: "BEHIND" })]).merge,
    ).toHaveLength(1);
  });

  test("fix lists failed checks and conflicts", () => {
    expect(todo.fix.map((p) => p.number)).toEqual([8]);
  });
});

const data: PrData = {
  open: stacked,
  asked: [
    {
      repo: "globex/tools",
      number: 5,
      title: "Bump <a> library",
      url: "https://github.com/globex/tools/pull/5",
      client: "Globex",
      author: "dependabot[bot]",
    },
  ],
  merged: [
    {
      repo: "acme/api",
      number: 6,
      title: "Merged change",
      url: "https://github.com/acme/api/pull/6",
      client: "Acme",
    },
  ],
  clientOrder: ["Globex", "Acme"],
};

describe("the tab", () => {
  test("the strip counts each step", () => {
    expect(pipeline(data).map((l) => l.v)).toEqual([0, 1, 1, 2, 3, 1]);
  });

  test("the tiles count what the lists hold", () => {
    expect(prTiles(data).map((t) => t.v)).toEqual([
      "7",
      "2",
      "2",
      "1",
      "1",
      "1",
    ]);
  });

  test("clients follow the configured order", () => {
    expect(clientsOf(data)).toEqual(["Globex", "Acme"]);
  });

  test("the pointer for the Decide tab", () => {
    expect(prPointer(data)).toBe(
      "2 to merge, 1 stack to unblock, 1 to fix, 1 review asked of you",
    );
    expect(prPointer({ ...data, open: [], asked: [] })).toBe(
      "nothing to act on",
    );
  });

  test("the evening tab draws the stack and says what each one waits on", () => {
    const html = eveningPrs(data, "2026-03-03");
    expect(html).toContain("stack · 4 PRs · bottom first");
    expect(html).toContain("waits on #1 below (in review)");
    expect(html).toContain("7 open · 1 merged today");
    expect(html).toContain("sam · 2 d");
    expect(html).toContain("update branch, then merge");
    expect(html).toContain("Bump &lt;a&gt; library");
    expect(html).not.toContain("<a> library");
  });

  test("the morning tab holds the three lists and the reviews", () => {
    const html = briefPrs(data, "2026-03-03");
    expect(html).toContain("unblocks 2 approved above it");
    expect(html).toContain("checks failing");
    expect(html).toContain("Globex");
    expect(html).not.toContain("stack ·");
  });

  test("an address that is not https is not linked", () => {
    const html = eveningPrs(
      { ...data, open: [pr(1, { url: "javascript:alert(1)" })] },
      "2026-03-03",
    );
    expect(html).not.toContain("javascript:");
  });
});

const ghEvents = {
  accounts: [
    {
      login: "sam-dev",
      owners: [
        { name: "Acme", client: "acme", repos: { Tools: "globex" } },
        { name: "nobody", client: null },
      ],
    },
  ],
};

describe("clients of repositories", () => {
  const map = repoClients(ghEvents, { "initech/site": "initech" });

  test("a single repository wins over its owner", () => {
    expect(clientIdOf("acme/web-portal", map)).toBe("acme");
    expect(clientIdOf("ACME/tools", map)).toBe("globex");
    expect(clientIdOf("initech/site", map)).toBe("initech");
    expect(clientIdOf("nobody/x", map)).toBeNull();
    expect(clientIdOf("other/x", map)).toBeNull();
  });

  test("a config of another shape gives an empty map", () => {
    expect(repoClients(null).size).toBe(0);
    expect(repoClients({ accounts: [null, { owners: [3] }] }).size).toBe(0);
  });

  test("logins are read from the accounts", () => {
    expect(logins(ghEvents)).toEqual(["sam-dev"]);
    expect(logins({ accounts: [{ login: "a b" }] })).toEqual([]);
  });
});

describe("readPrs", () => {
  const config = {
    timezone: "UTC",
    workdayHours: 8,
    by: "Commander",
    clients: {
      acme: { name: "Acme", rank: 2 },
      globex: { name: "Globex", rank: 1 },
    },
  } as Config;
  const found = (number: number, repo = "acme/web-portal") => ({
    number,
    title: `Change ${number}`,
    url: `https://github.com/${repo}/pull/${number}`,
    repository: { nameWithOwner: repo },
    createdAt: "2026-03-01T09:00:00Z",
    author: { login: "kim" },
  });
  const calls: string[][] = [];
  const run: Gh = (args, token) => {
    calls.push([...args, token ?? ""]);
    if (args[0] === "auth") return "token-for-test\n";
    if (args[0] === "search" && args.includes("user-review-requested:@me"))
      return JSON.stringify([found(5, "globex/tools")]);
    if (args[0] === "search" && args.includes("--review-requested"))
      return JSON.stringify([
        found(5, "globex/tools"),
        found(7, "acme/web-portal"),
        found(8, "globex/tools"),
        found(9, "nobody/notes"),
      ]);
    if (args[0] === "search" && args.includes("--merged"))
      return JSON.stringify([found(6)]);
    if (args[0] === "search") return JSON.stringify([found(1), found(2)]);
    return JSON.stringify({
      data: {
        p0: {
          pullRequest: {
            isDraft: false,
            reviewDecision: "APPROVED",
            mergeStateStatus: "CLEAN",
            baseRefName: "main",
            headRefName: "one",
            reviewRequests: {
              nodes: [{ requestedReviewer: { login: "sam" } }],
            },
            commits: {
              nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
            },
          },
        },
        p1: null,
      },
      errors: [{ message: "no access" }],
    });
  };

  test("reads each account with its token and maps repositories to clients", () => {
    const warnings: string[] = [];
    const got = readPrs("2026-03-03", config, warnings, run, ghEvents)!;
    expect(warnings).toEqual([
      'The review and check state of 1 of 2 pull requests could not be read, so they show as "no reviewer".',
    ]);
    expect(
      got.open.map((p) => [p.number, p.client, p.failing, p.head]),
    ).toEqual([
      [1, "Acme", true, "one"],
      [2, "Acme", false, ""],
    ]);
    expect(got.open[0]!.reviewers).toEqual(["sam"]);
    expect(got.open[1]!.merge).toBe("UNKNOWN");
    expect(got.asked[0]!.client).toBe("Globex");
    // 5 is asked by name. 7 and 9 reach a team in owners the account lists.
    // 8 reaches a team in an owner it does not list, so it is left out.
    expect(got.asked.map((a) => a.number)).toEqual([5, 7, 9]);
    expect(got.merged).toHaveLength(1);
    expect(got.clientOrder).toEqual(["Globex", "Acme"]);
    expect(
      calls
        .filter((c) => c[0] === "search")
        .every((c) => c.at(-1) === "token-for-test"),
    ).toBe(true);
    expect(
      calls.some((c) => c.includes("--merged-at") && c.includes("2026-03-03")),
    ).toBe(true);
  });

  test("an owner with no client set takes the client of the same name", () => {
    const got = readPrs("2026-03-03", config, [], run, null)!;
    expect(got.asked[0]!.client).toBe("Globex");
  });

  test("with no gh-events config every review request counts", () => {
    const got = readPrs("2026-03-03", config, [], run, null)!;
    expect(got.asked.map((a) => a.number)).toEqual([5, 7, 8, 9]);
  });

  test("an owner set to named counts only reviews asked by name", () => {
    const named = {
      accounts: [
        {
          login: "sam-dev",
          owners: [
            { name: "Acme", reviews: "named" },
            { name: "nobody", reviews: "teams" },
          ],
        },
      ],
    };
    expect(teamReviewOwners(named, "sam-dev")).toEqual(new Set(["nobody"]));
    expect(teamReviewOwners(named, "kim-dev")).toBeNull();
    const got = readPrs("2026-03-03", config, [], run, named)!;
    expect(got.asked.map((a) => a.number)).toEqual([5, 9]);
    // With every owner set to named, the search that includes teams is not run.
    calls.length = 0;
    const none = {
      accounts: [
        { login: "sam-dev", owners: [{ name: "Acme", reviews: "named" }] },
      ],
    };
    expect(
      readPrs("2026-03-03", config, [], run, none)!.asked.map((a) => a.number),
    ).toEqual([5]);
    expect(calls.some((c) => c.includes("--review-requested"))).toBe(false);
  });

  test("a failed search gives nothing and a warning", () => {
    const warnings: string[] = [];
    expect(
      readPrs("2026-03-03", config, warnings, () => null, null),
    ).toBeUndefined();
    expect(warnings[0]).toContain("could not be read");
  });

  test("a day that is not a date is refused", () => {
    expect(() => readPrs("today", config, [], run, null)).toThrow();
  });
});
