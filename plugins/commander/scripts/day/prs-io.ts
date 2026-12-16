/**
 * Reads the operator's pull requests from GitHub through the `gh` command:
 * the open ones they wrote, the reviews asked of them and what merged on a
 * day. Every call passes its arguments as a list, with no shell.
 *
 * COMMANDER_PRS=off turns the reading off, for tests and for a machine
 * without `gh`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import type { Config } from "./io.ts";
import type { Asked, Merged, Pr, PrData } from "./prs.ts";

import { checkedDay, onPath } from "./io.ts";
import { clientIdOf, repoClients, teamReviewOwners } from "./prs.ts";

/** Runs `gh` with arguments and gives what it printed, or null when it failed with nothing usable. */
export type Gh = (args: string[], token?: string) => string | null;

const gh: Gh = (args, token) => {
  const program = onPath("gh");
  if (!program) return null;
  const result = spawnSync(program, args, {
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 64 * 1024 * 1024,
    env: token ? { ...process.env, GH_TOKEN: token } : process.env,
  });
  // A GraphQL answer with one repository refused still carries the others.
  return result.status === 0 || result.stdout?.trim().startsWith("{")
    ? (result.stdout ?? "")
    : null;
};

/** The gh-events config, which names the GitHub accounts and each owner's client, or null. */
export function ghEventsConfig(): unknown {
  const path =
    process.env.GH_EVENTS_CONFIG ??
    join(
      process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
      "gh-events",
      "config.json",
    );
  try {
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
  } catch {
    return null;
  }
}

const LOGIN = /^[A-Za-z0-9_-]{1,64}$/;

/** The logins a gh-events config names. */
export function logins(ghEvents: unknown): string[] {
  const accounts = (ghEvents as { accounts?: unknown } | null)?.accounts;
  return (Array.isArray(accounts) ? accounts : [])
    .map((a) => (a as { login?: unknown } | null)?.login)
    .filter((l): l is string => typeof l === "string" && LOGIN.test(l));
}

/**
 * The GitHub accounts to read with: those the gh-events config names, or the
 * one `gh` is logged in to. Each has its own token, which stays in this
 * process.
 */
function accountsOf(
  run: Gh,
  ghEvents: unknown,
  warnings: string[],
): { token?: string; login?: string }[] {
  const accounts: { token?: string; login?: string }[] = [];
  for (const login of logins(ghEvents)) {
    const token = run(["auth", "token", "--user", login])?.trim();
    if (token) accounts.push({ token, login });
    else warnings.push("gh has no login for one of the accounts in gh-events.");
  }
  return accounts.length ? accounts : [{}];
}

/** When a pull request was merged or an issue was closed, or null while it is open or cannot be read. */
export type Landed = { kind: "pull request" | "issue"; at: string } | null;

/**
 * A reader of whether a pull request or an issue, named as "owner/repo#12",
 * has landed. Each one is read once. A pull request that was closed without
 * a merge has not landed.
 */
export function landedReader(
  warnings: string[],
  run: Gh = gh,
  ghEvents: unknown = ghEventsConfig(),
): (ref: string) => Landed {
  if (run === gh && (process.env.COMMANDER_PRS === "off" || !onPath("gh")))
    return () => null;
  let accounts: ReturnType<typeof accountsOf> | undefined;
  const read = (ref: string): Landed => {
    const [, owner, name, number] =
      /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(ref) ?? [];
    if (!owner || !name || !number) return null;
    accounts ??= accountsOf(run, ghEvents, warnings);
    for (const { token } of accounts) {
      const text = run(
        ["api", `repos/${owner}/${name}/issues/${number}`],
        token,
      );
      if (!text) continue;
      try {
        const found = JSON.parse(text) as {
          number?: number;
          closed_at?: string | null;
          pull_request?: { merged_at?: string | null };
        };
        // An account with no access gets an answer with no number in it.
        if (!found.number) continue;
        const at = found.pull_request
          ? found.pull_request.merged_at
          : found.closed_at;
        return at
          ? { kind: found.pull_request ? "pull request" : "issue", at }
          : null;
      } catch {
        continue;
      }
    }
    return null;
  };
  const known = new Map<string, Landed>();
  return (ref) => {
    if (!known.has(ref)) known.set(ref, read(ref));
    return known.get(ref)!;
  };
}

interface Found {
  number: number;
  title: string;
  url: string;
  isDraft?: boolean;
  createdAt?: string;
  repository: { nameWithOwner: string };
  author?: { login?: string };
}

function search(run: Gh, token: string | undefined, args: string[]): Found[] {
  const text = run(["search", "prs", ...args], token);
  if (text === null) throw new Error(`gh search prs ${args[0]} failed`);
  const found: unknown = JSON.parse(text);
  if (!Array.isArray(found)) throw new Error("gh search prs gave no list");
  return found as Found[];
}

const NAME = /^[A-Za-z0-9._-]+$/;

/** How many pull requests one GraphQL call asks about. */
const BATCH = 25;

interface State {
  isDraft?: boolean;
  reviewDecision?: string | null;
  mergeStateStatus?: string | null;
  baseRefName?: string;
  headRefName?: string;
  reviewRequests?: {
    nodes?: ({
      requestedReviewer?: { login?: string; name?: string } | null;
    } | null)[];
  };
  commits?: {
    nodes?: ({
      commit?: { statusCheckRollup?: { state?: string } | null };
    } | null)[];
  };
}

const FIELDS = `isDraft reviewDecision mergeStateStatus baseRefName headRefName
reviewRequests(first:10){nodes{requestedReviewer{... on User{login} ... on Bot{login} ... on Mannequin{login} ... on Team{name}}}}
commits(last:1){nodes{commit{statusCheckRollup{state}}}}`;

/** The review, merge and check state of each pull request, by its address. */
function states(
  run: Gh,
  token: string | undefined,
  found: readonly Found[],
): Map<string, State> {
  const out = new Map<string, State>();
  const asked = found.filter((f) => {
    const [owner, name] = f.repository.nameWithOwner.split("/");
    return (
      NAME.test(owner ?? "") &&
      NAME.test(name ?? "") &&
      Number.isInteger(f.number)
    );
  });
  for (let at = 0; at < asked.length; at += BATCH) {
    const batch = asked.slice(at, at + BATCH);
    const query = `query{${batch
      .map((f, i) => {
        const [owner, name] = f.repository.nameWithOwner.split("/");
        return `p${i}:repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){pullRequest(number:${f.number}){${FIELDS}}}`;
      })
      .join("\n")}}`;
    const text = run(["api", "graphql", "-f", `query=${query}`], token);
    if (text === null) continue;
    let data: Record<string, { pullRequest?: State | null } | null> = {};
    try {
      data = (JSON.parse(text) as { data?: typeof data | null }).data ?? data;
    } catch {
      continue;
    }
    batch.forEach((f, i) => {
      const state = data[`p${i}`]?.pullRequest;
      if (state) out.set(f.url, state);
    });
  }
  return out;
}

/** GitHub's words for a check run that did not pass, and for one that has not finished. */
const FAILED = new Set(["FAILURE", "ERROR"]);
const RUNNING = new Set(["PENDING", "EXPECTED"]);

/**
 * The day's pull requests over every GitHub account in the gh-events config,
 * or over the account `gh` is logged in to when there is no such config.
 * Gives nothing, with a warning, when `gh` cannot be used.
 */
export function readPrs(
  date: string,
  config: Config,
  warnings: string[],
  run: Gh = gh,
  ghEvents: unknown = ghEventsConfig(),
): PrData | undefined {
  if (run === gh && process.env.COMMANDER_PRS === "off") return undefined;
  if (run === gh && !onPath("gh")) {
    warnings.push("gh is not on PATH, so the pull requests could not be read.");
    return undefined;
  }
  const day = checkedDay(date);
  const map = repoClients(ghEvents, config.repoClients);
  const nameOf = (repo: string) => {
    const owner = repo.split("/")[0]!;
    // An owner with no client set still belongs to the client that carries its name.
    const id =
      clientIdOf(repo, map) ??
      Object.entries(config.clients).find(([key, rule]) =>
        [key, rule.name ?? ""].some(
          (n) => n.toLowerCase() === owner.toLowerCase(),
        ),
      )?.[0];
    return id ? (config.clients[id]?.name ?? id) : owner;
  };

  const accounts = accountsOf(run, ghEvents, warnings);

  const open = new Map<string, Pr>();
  const asked = new Map<string, Asked>();
  const merged = new Map<string, Merged>();
  let read = 0;
  for (const { token, login } of accounts) {
    try {
      const mine = search(run, token, [
        "--author",
        "@me",
        "--state",
        "open",
        "--limit",
        "200",
        "--json",
        "number,repository,title,url,isDraft,createdAt",
      ]);
      const state = states(run, token, mine);
      const unread = mine.filter((f) => !state.has(f.url)).length;
      if (unread)
        warnings.push(
          `The review and check state of ${unread} of ${mine.length} pull requests could not be read, so they show as "no reviewer".`,
        );
      for (const f of mine) {
        const s = state.get(f.url) ?? {};
        const checks = s.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state;
        open.set(f.url, {
          repo: f.repository.nameWithOwner,
          number: f.number,
          title: f.title,
          url: f.url,
          client: nameOf(f.repository.nameWithOwner),
          createdAt: f.createdAt ?? "",
          draft: s.isDraft ?? f.isDraft ?? false,
          review: s.reviewDecision ?? "",
          merge: s.mergeStateStatus ?? "UNKNOWN",
          failing: FAILED.has(checks ?? ""),
          pending: RUNNING.has(checks ?? ""),
          reviewers: (s.reviewRequests?.nodes ?? [])
            .map(
              (n) => n?.requestedReviewer?.login ?? n?.requestedReviewer?.name,
            )
            .filter((r): r is string => !!r),
          base: s.baseRefName ?? "",
          head: s.headRefName ?? "",
        });
      }
      // A review asked of the operator by name counts everywhere. One asked
      // of a team they are in counts only in the owners listed for the account.
      const reviews = [
        "--state",
        "open",
        "--limit",
        "100",
        "--json",
        "number,repository,title,url,author",
      ];
      const teamOwners = teamReviewOwners(ghEvents, login);
      const byName = teamOwners
        ? search(run, token, ["user-review-requested:@me", ...reviews])
        : [];
      const named = new Set(byName.map((f) => f.url));
      const anyWay =
        !teamOwners || teamOwners.size
          ? search(run, token, ["--review-requested", "@me", ...reviews])
          : [];
      for (const f of [...byName, ...anyWay]) {
        const owner = f.repository.nameWithOwner.split("/")[0]!.toLowerCase();
        if (teamOwners && !named.has(f.url) && !teamOwners.has(owner)) continue;
        asked.set(f.url, {
          repo: f.repository.nameWithOwner,
          number: f.number,
          title: f.title,
          url: f.url,
          client: nameOf(f.repository.nameWithOwner),
          author: f.author?.login ?? "",
        });
      }
      for (const f of search(run, token, [
        "--author",
        "@me",
        "--merged",
        "--merged-at",
        day,
        "--limit",
        "200",
        "--json",
        "number,repository,title,url",
      ]))
        merged.set(f.url, {
          repo: f.repository.nameWithOwner,
          number: f.number,
          title: f.title,
          url: f.url,
          client: nameOf(f.repository.nameWithOwner),
        });
      read++;
    } catch (error) {
      warnings.push(
        `Pull requests of one GitHub account could not be read: ${(error as Error).message}.`,
      );
    }
  }
  if (!read) return undefined;
  return {
    open: [...open.values()],
    asked: [...asked.values()],
    merged: [...merged.values()],
    clientOrder: Object.entries(config.clients)
      .sort(
        ([a, x], [b, y]) =>
          (x.rank ?? Infinity) - (y.rank ?? Infinity) || a.localeCompare(b),
      )
      .map(([id, rule]) => rule.name ?? id),
  };
}
