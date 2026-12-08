import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Alert } from "../src/alerts";
import type { Config } from "../src/config";
import type { Item } from "../src/guard";

import { type Registry, runPoll, type Source, syncTasks } from "../src/poll";
import { issue, owners, pr, SHA_B } from "./fixtures";

const config: Config = {
  accounts: [{ login: "me", owners }],
  intervalSeconds: 60,
};

function files() {
  const dir = mkdtempSync(join(tmpdir(), "gh-events-"));
  return {
    events: join(dir, "events.jsonl"),
    registry: join(dir, "registry.json"),
    state: join(dir, "state.json"),
  };
}

function source(open: Item[], nodes: Item[] = []): Source {
  return {
    alert: async () => null,
    alerts: async () => ({ alerts: [], denied: false, dropped: 0 }),
    contains: async () => false,
    nodes: async (_a, ids) =>
      new Map(nodes.filter((n) => ids.includes(n.id)).map((n) => [n.id, n])),
    open: async () => ({
      cost: 1,
      dropped: 0,
      items: new Map(open.map((s) => [s.id, s])),
    }),
    releases: async (_a, repos) => new Map(repos.map((r) => [r, null])),
    repos: async () => [],
  };
}

const alert = (overrides: Partial<Alert> = {}): Alert => ({
  alertType: "dependabot",
  number: 4,
  package: "left-pad",
  repo: "acme/api",
  severity: "high",
  state: "OPEN",
  ...overrides,
});

/**
 * A source with one watched repo, `acme/api`. `open` maps `type` to the open
 * alerts a list call returns; `closed` answers the lookup of a single alert.
 */
function alertSource(
  open: Partial<Record<Alert["alertType"], Alert[]>>,
  closed: Alert[] = [],
  denied: Alert["alertType"][] = [],
): Source & { calls: string[] } {
  const calls: string[] = [];
  return {
    ...source([]),
    alert: async (_a, repo, type, number) => {
      calls.push(`alert ${repo} ${type} ${number}`);
      return (
        closed.find((a) => a.alertType === type && a.number === number) ?? null
      );
    },
    alerts: async (_a, repo, type) => {
      calls.push(`alerts ${repo} ${type}`);
      return denied.includes(type)
        ? { denied: true }
        : { alerts: open[type] ?? [], denied: false, dropped: 0 };
    },
    calls,
    repos: async () => {
      calls.push("repos");
      return [
        { nameWithOwner: "acme/api" },
        { nameWithOwner: "acme/thing-sandbox" },
      ];
    },
  };
}

const events = (path: string): { event: string; number: number }[] =>
  readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

const registry = (path: string): Registry =>
  JSON.parse(readFileSync(path, "utf8"));

describe("runPoll", () => {
  test("the first poll is a silent baseline", async () => {
    const f = files();
    const [report] = await runPoll(config, source([pr({ ci: "FAILURE" })]), f);
    expect(report?.events).toBe(0);
    expect(() => readFileSync(f.events)).toThrow();
    expect(statSync(f.state).mode & 0o777).toBe(0o600);
  });

  test("writes transitions, merges, closed issues, and never the same key twice", async () => {
    const f = files();
    await runPoll(
      config,
      source([pr({ id: "PR_1" }), pr({ id: "PR_2", number: 13 }), issue()]),
      f,
    );
    await runPoll(
      config,
      source(
        [pr({ id: "PR_1", review: "APPROVED" })],
        [
          pr({ id: "PR_2", number: 13, state: "MERGED" }),
          issue({ closedAt: "2026-01-02T03:04:05Z", state: "CLOSED" }),
        ],
      ),
      f,
    );
    // PR_1 drops out of search briefly and comes back still approved.
    await runPoll(config, source([]), f);
    await runPoll(config, source([pr({ id: "PR_1", review: "APPROVED" })]), f);
    expect(events(f.events)).toEqual([
      expect.objectContaining({ event: "approved", number: 12 }),
      expect.objectContaining({ event: "merged", number: 13 }),
      expect.objectContaining({ event: "issue_closed", number: 7 }),
    ]);
  });

  test("a failing account keeps its items and is marked failed", async () => {
    const f = files();
    await runPoll(config, source([pr({ id: "PR_1" })]), f);
    const broken: Source = {
      ...source([]),
      open: async () => {
        throw new Error("GitHub GraphQL HTTP 502");
      },
    };
    const [report] = await runPoll(config, broken, f);
    expect(report?.error).toBe("GitHub GraphQL HTTP 502");
    expect(registry(f.registry).accounts[0]).toEqual(
      expect.objectContaining({
        error: "GitHub GraphQL HTTP 502",
        login: "me",
        ok: false,
      }),
    );
    expect(registry(f.registry).items).toHaveLength(1);
    await runPoll(config, source([pr({ ci: "FAILURE", id: "PR_1" })]), f);
    expect(events(f.events)).toEqual([
      expect.objectContaining({ event: "ci_failed" }),
    ]);
  });

  test("an account that fails before any success takes its baseline later", async () => {
    const f = files();
    const broken: Source = {
      ...source([]),
      open: async () => {
        throw new Error("down");
      },
    };
    await runPoll(config, broken, f);
    await runPoll(config, source([pr({ ci: "FAILURE" })]), f);
    expect(() => readFileSync(f.events)).toThrow();
  });

  test("the baseline marks UNKNOWN PRs as settling", async () => {
    const f = files();
    await runPoll(config, source([pr({ mergeable: "UNKNOWN" })]), f);
    await runPoll(config, source([pr({ mergeable: "CONFLICTING" })]), f);
    expect(() => readFileSync(f.events)).toThrow();
  });

  test("a version 1 state keeps its keys and takes a new baseline", async () => {
    const f = files();
    writeFileSync(
      f.state,
      JSON.stringify({
        accounts: { me: { prs: {} } },
        seen: ["old"],
        version: 1,
      }),
    );
    await runPoll(config, source([pr({ ci: "FAILURE" })]), f);
    expect(() => readFileSync(f.events)).toThrow();
    expect(JSON.parse(readFileSync(f.state, "utf8")).seen).toEqual(["old"]);
  });
});

describe("released", () => {
  const MERGE = "c".repeat(40);
  const TAG_OLD = "d".repeat(40);
  const TAG_NEW = "e".repeat(40);

  function releasing(tag: null | string, contains: (tag: string) => boolean) {
    const compared: string[] = [];
    const base = source([], [pr({ mergeSha: MERGE, state: "MERGED" })]);
    const s: Source = {
      ...base,
      contains: async (_a, _repo, from, to) => {
        expect(from).toBe(MERGE);
        compared.push(to);
        return contains(to);
      },
      releases: async (_a, repos) => new Map(repos.map((r) => [r, tag])),
    };
    return { compared, s };
  }

  test("a merged PR gives released once a release contains its merge commit", async () => {
    const f = files();
    await runPoll(config, source([pr()]), f);
    const old = releasing(TAG_OLD, () => false);
    const [merged] = await runPoll(config, old.s, f);
    expect(merged?.shipping).toBe(1);
    // The same release is not compared twice.
    await runPoll(config, old.s, f);
    expect(old.compared).toEqual([TAG_OLD]);
    const fresh = releasing(TAG_NEW, (t) => t === TAG_NEW);
    const [released] = await runPoll(config, fresh.s, f);
    expect(released?.shipping).toBe(0);
    expect(events(f.events)).toEqual([
      expect.objectContaining({ event: "merged", number: 12 }),
      expect.objectContaining({
        event: "released",
        key: `acme/api#12:released:${"a".repeat(40)}`,
        number: 12,
      }),
    ]);
  });

  test("a repo marked unreleased is not watched for a release", async () => {
    const f = files();
    const repo = "acme/infra-dns";
    await runPoll(config, source([pr({ repo })]), f);
    const [report] = await runPoll(
      config,
      source([], [pr({ mergeSha: MERGE, repo, state: "MERGED" })]),
      f,
    );
    expect(report?.shipping).toBe(0);
  });

  test("a GitHub error while checking releases keeps the PR waiting", async () => {
    const f = files();
    await runPoll(config, source([pr()]), f);
    const broken: Source = {
      ...releasing(TAG_NEW, () => true).s,
      releases: async () => {
        throw new Error("GitHub GraphQL HTTP 502");
      },
    };
    const [report] = await runPoll(config, broken, f);
    expect(report?.error).toBeUndefined();
    expect(report?.shipping).toBe(1);
  });

  test("a PR merged long ago is given up", async () => {
    const f = files();
    await runPoll(config, source([pr()]), f, new Date("2026-01-01T00:00:00Z"));
    await runPoll(
      config,
      releasing(null, () => false).s,
      f,
      new Date("2026-01-02T00:00:00Z"),
    );
    const [report] = await runPoll(
      config,
      releasing(SHA_B, () => true).s,
      f,
      new Date("2026-08-01T00:00:00Z"),
    );
    expect(report?.shipping).toBe(0);
    expect(events(f.events).map((e) => e.event)).toEqual(["merged"]);
  });
});

describe("tasks", () => {
  test("a poll queues PRs that moved, and a sync clears the queue", async () => {
    const f = files();
    await runPoll(config, source([pr()]), f);
    await runPoll(config, source([pr({ review: "APPROVED" })]), f);
    const moves: string[] = [];
    const result = await syncTasks(f.state, {
      search: async (key) => [
        { id: "t1", pullRequests: [key], revision: 1, state: "review" },
      ],
      update: async (id, _revision, state) => {
        moves.push(`${id}:${state}`);
      },
    });
    expect(result).toEqual({ error: undefined, moved: 1, pending: 0 });
    expect(moves).toEqual(["t1:approved"]);
    const saved = JSON.parse(readFileSync(f.state, "utf8"));
    expect(saved.bridge).toEqual({
      pending: [],
      stages: { "acme/api#12": "approved" },
    });
  });
});

describe("registry.json", () => {
  test("lists every item with client, url and first-seen time", async () => {
    const f = files();
    const now = new Date("2026-01-02T03:04:05Z");
    await runPoll(
      config,
      source([
        pr({ closes: [7], state: "DRAFT" }),
        issue(),
        pr({ id: "PR_3", number: 3, repo: "globex/api" }),
        issue({ id: "I_2", number: 2, repo: "acme/special-api" }),
      ]),
      f,
      now,
    );
    const reg = registry(f.registry);
    expect(reg.version).toBe(1);
    expect(reg.generatedAt).toBe("2026-01-02T03:04:05.000Z");
    expect(reg.accounts).toEqual([
      {
        error: null,
        login: "me",
        ok: true,
        polledAt: "2026-01-02T03:04:05.000Z",
      },
    ]);
    expect(
      reg.items.map((i) => [i.repo, i.number, i.kind, i.client, i.url]),
    ).toEqual([
      ["acme/api", 7, "issue", "acme", "https://github.com/acme/api/issues/7"],
      ["acme/api", 12, "pr", "acme", "https://github.com/acme/api/pull/12"],
      [
        "acme/special-api",
        2,
        "issue",
        "special",
        "https://github.com/acme/special-api/issues/2",
      ],
      ["globex/api", 3, "pr", null, "https://github.com/globex/api/pull/3"],
    ]);
    expect(reg.items[1]).toEqual(
      expect.objectContaining({
        closes: [7],
        since: "2026-01-02T03:04:05.000Z",
        state: "DRAFT",
      }),
    );
    expect(statSync(f.registry).mode & 0o777).toBe(0o600);
  });

  test("keeps first-seen time across polls", async () => {
    const f = files();
    await runPoll(config, source([pr()]), f, new Date("2026-01-01T00:00:00Z"));
    await runPoll(config, source([pr()]), f, new Date("2026-01-02T00:00:00Z"));
    expect(registry(f.registry).items[0]?.since).toBe(
      "2026-01-01T00:00:00.000Z",
    );
  });
});

test("a PR closed without merging gives closed, keyed by its head SHA", async () => {
  const f = files();
  await runPoll(config, source([pr({ id: "PR_9", number: 9 })]), f);
  await runPoll(
    config,
    source([], [pr({ id: "PR_9", number: 9, state: "CLOSED" })]),
    f,
  );
  const [line] = readFileSync(f.events, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  expect(line).toEqual(
    expect.objectContaining({
      event: "closed",
      key: `acme/api#9:closed:${"a".repeat(40)}`,
      kind: "pr",
    }),
  );
  expect(registry(f.registry).items).toEqual([]);
});

describe("review events", () => {
  test("review_requested and changes_requested reach the log", async () => {
    const f = files();
    await runPoll(config, source([pr({ authored: true })]), f);
    await runPoll(
      config,
      source([
        pr({ authored: true, review: "CHANGES_REQUESTED" }),
        pr({ id: "PR_5", number: 5, reviewRequested: true }),
      ]),
      f,
    );
    expect(events(f.events)).toEqual([
      expect.objectContaining({
        event: "changes_requested",
        key: `acme/api#12:changes_requested:${"a".repeat(40)}`,
        kind: "pr",
      }),
      expect.objectContaining({
        event: "review_requested",
        key: `acme/api#5:review_requested:${"a".repeat(40)}`,
        kind: "pr",
      }),
    ]);
  });
});

describe("alerts", () => {
  test("the first check is a baseline, then opened, fixed and dismissed", async () => {
    const f = files();
    const now = new Date("2026-01-02T03:04:05Z");
    await runPoll(config, alertSource({ dependabot: [alert()] }), f, now);
    expect(() => readFileSync(f.events)).toThrow();

    const second = alertSource({
      code_scanning: [
        alert({
          alertType: "code_scanning",
          number: 30,
          package: null,
          severity: "medium",
        }),
      ],
      dependabot: [alert(), alert({ number: 5, severity: "critical" })],
    });
    const [report] = await runPoll(config, second, f, now);
    expect(report).toEqual(
      expect.objectContaining({
        alertChecks: 3,
        alertErrors: 0,
        alerts: 3,
        alertsDenied: 0,
      }),
    );
    // The repo list is refreshed hourly, not every poll.
    expect(second.calls).not.toContain("repos");

    const reg = registry(f.registry);
    expect(reg.items.find((i) => i.number === 5)).toEqual({
      account: "me",
      alert_type: "dependabot",
      ci: null,
      client: "acme",
      closes: [],
      kind: "alert",
      mergeable: null,
      number: 5,
      package: "left-pad",
      repo: "acme/api",
      review: null,
      severity: "critical",
      sha: null,
      since: "2026-01-02T03:04:05.000Z",
      state: "OPEN",
      url: "https://github.com/acme/api/security/dependabot/5",
    });

    await runPoll(
      config,
      alertSource({ dependabot: [alert({ number: 5 })] }, [
        alert({ state: "FIXED" }),
        alert({
          alertType: "code_scanning",
          number: 30,
          package: null,
          state: "DISMISSED",
        }),
      ]),
      f,
      now,
    );
    expect(
      events(f.events).map((e) => [e.event, (e as { key?: string }).key]),
    ).toEqual([
      ["opened", "acme/api#alert-dependabot-5:opened"],
      ["opened", "acme/api#alert-code_scanning-30:opened"],
      ["fixed", "acme/api#alert-dependabot-4:fixed"],
      ["dismissed", "acme/api#alert-code_scanning-30:dismissed"],
    ]);
    expect(
      registry(f.registry).items.map((i) => `${i.kind}:${i.number}`),
    ).toEqual(["alert:5"]);
  });

  test("a repo without access is skipped quietly and counted", async () => {
    const f = files();
    const s = alertSource({}, [], ["code_scanning", "secret_scanning"]);
    const [first] = await runPoll(config, s, f);
    expect(first).toEqual(
      expect.objectContaining({ alertChecks: 3, alertsDenied: 2 }),
    );
    expect(first?.error).toBeUndefined();
    // Denied pairs wait a day; only Dependabot is checked again.
    const again = alertSource({}, [], ["code_scanning", "secret_scanning"]);
    const [second] = await runPoll(config, again, f);
    expect(again.calls).toEqual(["alerts acme/api dependabot"]);
    expect(second).toEqual(
      expect.objectContaining({ alertChecks: 1, alertsDenied: 2 }),
    );
  });

  test("a failing alert call keeps the open alerts and never fails the poll", async () => {
    const f = files();
    await runPoll(config, alertSource({ dependabot: [alert()] }), f);
    const broken: Source = {
      ...alertSource({}),
      alerts: async () => {
        throw new Error("GitHub alerts HTTP 502");
      },
    };
    const [report] = await runPoll(config, broken, f);
    expect(report?.error).toBeUndefined();
    expect(report?.alertErrors).toBe(3);
    expect(registry(f.registry).items.map((i) => i.kind)).toEqual(["alert"]);
  });

  test("a list that answers unchanged keeps the open alerts, with no event", async () => {
    const f = files();
    const page = { etag: 'W/"one"', url: "https://api.github.com/x" };
    const seen: (readonly unknown[] | undefined)[] = [];
    const first: Source = {
      ...alertSource({}),
      alerts: async (_a, _r, type, known) => {
        seen.push(known);
        return type === "dependabot"
          ? { alerts: [alert()], denied: false, dropped: 0, pages: [page] }
          : { alerts: [], denied: false, dropped: 0 };
      },
    };
    await runPoll(config, first, f);
    const same: Source = {
      ...alertSource({}),
      alerts: async (_a, _r, type, known) => {
        seen.push(known);
        return type === "dependabot"
          ? { denied: false, unchanged: true }
          : { alerts: [], denied: false, dropped: 0 };
      },
    };
    const [report] = await runPoll(config, same, f);
    expect(report?.alertErrors).toBe(0);
    expect(() => readFileSync(f.events)).toThrow();
    expect(registry(f.registry).items.map((i) => i.kind)).toEqual(["alert"]);
    // The second poll sends the pages of the first read, for that pair only.
    expect(seen.filter(Boolean)).toEqual([[page]]);
    // A third poll still has them to send.
    await runPoll(config, same, f);
    expect(seen.filter(Boolean)).toEqual([[page], [page]]);
  });

  test("an alert that waits for its lookup gets a full read next time", async () => {
    const f = files();
    const page = { etag: 'W/"one"', url: "https://api.github.com/x" };
    const withPages =
      (open: Alert[]): Source["alerts"] =>
      async (_a, _r, type) =>
        type === "dependabot"
          ? { alerts: open, denied: false, dropped: 0, pages: [page] }
          : { alerts: [], denied: false, dropped: 0 };
    await runPoll(
      config,
      { ...alertSource({}), alerts: withPages([alert()]) },
      f,
    );
    const seen: unknown[] = [];
    const failing: Source = {
      ...alertSource({}),
      alert: async () => {
        throw new Error("GitHub alert HTTP 502");
      },
      alerts: withPages([]),
    };
    await runPoll(config, failing, f);
    const after: Source = {
      ...alertSource({}),
      alerts: async (_a, _r, type, known) => {
        if (type === "dependabot") seen.push(known);
        return { alerts: [], denied: false, dropped: 0 };
      },
    };
    await runPoll(config, after, f);
    expect(seen).toEqual([undefined]);
  });

  test("an alert that cannot be looked up is dropped without an event", async () => {
    const f = files();
    await runPoll(config, alertSource({ dependabot: [alert()] }), f);
    await runPoll(config, alertSource({}), f);
    expect(() => readFileSync(f.events)).toThrow();
    expect(registry(f.registry).items).toEqual([]);
  });
});
