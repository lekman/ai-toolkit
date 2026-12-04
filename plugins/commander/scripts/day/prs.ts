/**
 * The operator's pull requests, sorted for the day pages: where each one
 * stands, which stacks it sits in, and what the operator can do about it.
 * Nothing here reads GitHub; prs-io.ts does.
 */

/** One open pull request the operator wrote. */
export interface Pr {
  /** "owner/name". */
  repo: string;
  number: number;
  title: string;
  url: string;
  /** The client's name, or the repository's owner when no client is set for it. */
  client: string;
  /** When it was opened, as GitHub gives it. */
  createdAt: string;
  draft: boolean;
  /** GitHub's review decision: "APPROVED", "REVIEW_REQUIRED", "CHANGES_REQUESTED" or "". */
  review: string;
  /** GitHub's merge state: "CLEAN", "BLOCKED", "BEHIND", "DIRTY", "UNSTABLE" or "UNKNOWN". */
  merge: string;
  /** A check failed. */
  failing: boolean;
  /** A check still runs. */
  pending: boolean;
  /** Who was asked to review. */
  reviewers: string[];
  /** The branch it merges into. */
  base: string;
  /** Its own branch. */
  head: string;
}

/** A pull request by someone else that asks the operator for a review. */
export interface Asked {
  repo: string;
  number: number;
  title: string;
  url: string;
  client: string;
  author: string;
}

/** A pull request of the operator's that merged on the day. */
export interface Merged {
  repo: string;
  number: number;
  title: string;
  url: string;
  client: string;
}

/** What a day's file keeps about pull requests. */
export interface PrData {
  open: Pr[];
  asked: Asked[];
  merged: Merged[];
  /** Client names in the order their cards are shown. A name left out comes after these. */
  clientOrder: string[];
}

export type Stage = "draft" | "fix" | "approved" | "review" | "checks" | "none";

/** Where a pull request stands. The first rule that fits decides. */
export function stage(pr: Pr): Stage {
  if (pr.draft) return "draft";
  if (pr.failing || pr.merge === "DIRTY") return "fix";
  if (pr.review === "APPROVED") return "approved";
  if (pr.reviewers.length || pr.review === "REVIEW_REQUIRED") return "review";
  if (pr.pending) return "checks";
  return "none";
}

/** A stage as the page words it. */
export const STAGE_WORD: Readonly<Record<Stage, string>> = {
  draft: "draft",
  fix: "fix",
  approved: "approved",
  review: "in review",
  checks: "checks",
  none: "no reviewer",
};

const branch = (repo: string, name: string) => `${repo}\n${name}`;

/** The open pull request each one is stacked on: the one whose branch is its base. */
export function belowOf(open: readonly Pr[]): Map<Pr, Pr> {
  const byHead = new Map<string, Pr>();
  for (const pr of open) if (pr.head) byHead.set(branch(pr.repo, pr.head), pr);
  const below = new Map<Pr, Pr>();
  for (const pr of open) {
    const under = byHead.get(branch(pr.repo, pr.base));
    if (under && under !== pr) below.set(pr, under);
  }
  return below;
}

/**
 * The pull requests grouped into stacks, each bottom first. A pull request
 * with nothing below or above it is a stack of one. Larger stacks come first.
 */
export function stacks(open: readonly Pr[]): Pr[][] {
  const below = belowOf(open);
  const above = new Map<Pr, Pr[]>();
  for (const [pr, under] of below)
    above.set(under, [...(above.get(under) ?? []), pr]);
  const seen = new Set<Pr>();
  const walk = (pr: Pr, into: Pr[]) => {
    if (seen.has(pr)) return;
    seen.add(pr);
    into.push(pr);
    for (const next of (above.get(pr) ?? []).sort(
      (a, b) => a.number - b.number,
    ))
      walk(next, into);
  };
  const out: Pr[][] = [];
  const start = (pr: Pr) => {
    const stack: Pr[] = [];
    walk(pr, stack);
    if (stack.length) out.push(stack);
  };
  for (const pr of open) if (!below.has(pr)) start(pr);
  // Branches that point at each other have no bottom; each is shown from where it is found.
  for (const pr of open) start(pr);
  return out.sort((a, b) => b.length - a.length);
}

/**
 * The pull request another one waits on: the lowest one below it that is not
 * approved, or the bottom of the stack when all below it are approved.
 */
export function waitsOn(pr: Pr, below: ReadonlyMap<Pr, Pr>): Pr | null {
  const chain: Pr[] = [];
  for (
    let under = below.get(pr);
    under && !chain.includes(under) && under !== pr;
    under = below.get(under)
  )
    chain.push(under);
  if (!chain.length) return null;
  return (
    [...chain].reverse().find((p) => stage(p) !== "approved") ?? chain.at(-1)!
  );
}

/** Why a pull request that needs a fix needs it. */
export const fault = (pr: Pr) =>
  [
    pr.merge === "DIRTY" ? "merge conflict" : "",
    pr.failing ? "checks failing" : "",
  ]
    .filter(Boolean)
    .join(", ");

/** What the operator can do today, in three lists. */
export interface Actions {
  /** Bottoms of stacks, with the approved pull requests each one holds up. Most first. */
  unblock: { pr: Pr; unblocks: number }[];
  /** Pull requests that can merge now. One that GitHub blocks, or whose state is unknown, is left out. */
  merge: Pr[];
  /** Pull requests with a failed check or a merge conflict. */
  fix: Pr[];
  /** Approved pull requests that wait on one below them. */
  stuck: Pr[];
}

/** Merge states in which an approved pull request can merge, after a branch update when it is behind. */
const MERGEABLE = new Set(["CLEAN", "BEHIND", "UNSTABLE", "HAS_HOOKS"]);

/** Sorts the open pull requests into what the operator can do about them. */
export function actions(open: readonly Pr[]): Actions {
  const below = belowOf(open);
  const held = new Map<Pr, number>();
  const stuck: Pr[] = [];
  for (const pr of open) {
    if (stage(pr) !== "approved") continue;
    const under = waitsOn(pr, below);
    if (!under) continue;
    stuck.push(pr);
    if (stage(under) !== "approved")
      held.set(under, (held.get(under) ?? 0) + 1);
  }
  return {
    unblock: [...held]
      .map(([pr, unblocks]) => ({ pr, unblocks }))
      .sort((a, b) => b.unblocks - a.unblocks || a.pr.number - b.pr.number),
    merge: open.filter(
      (pr) =>
        !below.has(pr) &&
        ((stage(pr) === "approved" && MERGEABLE.has(pr.merge)) ||
          (stage(pr) === "none" && pr.merge === "CLEAN")),
    ),
    fix: open.filter((pr) => stage(pr) === "fix"),
    stuck,
  };
}

/** How many pull requests are at each step, for the strip above the cards. */
export function pipeline(data: PrData) {
  const count = (...stages: Stage[]) =>
    data.open.filter((pr) => stages.includes(stage(pr))).length;
  return [
    { k: "Draft", v: count("draft") },
    { k: "Checks or no reviewer", v: count("checks", "none") },
    { k: "Needs a fix", v: count("fix") },
    { k: "In review", v: count("review") },
    { k: "Approved", v: count("approved") },
    { k: "Merged today", v: data.merged.length },
  ];
}

/** The clients that have a pull request, in the order their cards are shown. */
export function clientsOf(data: PrData): string[] {
  const names = new Set(
    [...data.open, ...data.asked, ...data.merged].map((pr) => pr.client),
  );
  const place = (name: string) => {
    const at = data.clientOrder.indexOf(name);
    return at < 0 ? data.clientOrder.length : at;
  };
  return [...names].sort((a, b) => place(a) - place(b) || a.localeCompare(b));
}

/** A client for each repository: by "owner/name" first, then by owner. Keys are lower case. */
export type RepoClients = ReadonlyMap<string, string>;

/** The client id of a repository, or null when none is set for it or its owner. */
export function clientIdOf(repo: string, map: RepoClients): string | null {
  const key = repo.toLowerCase();
  return map.get(key) ?? map.get(key.split("/")[0]!) ?? null;
}

/**
 * The map from a gh-events config (owners with a client, and single
 * repositories that differ) and from `repoClients` in the day config, which
 * wins. Anything that is not the expected shape is skipped.
 */
export function repoClients(
  ghEvents: unknown,
  own: Readonly<Record<string, string>> = {},
): Map<string, string> {
  const map = new Map<string, string>();
  const accounts = (ghEvents as { accounts?: unknown } | null)?.accounts;
  for (const account of Array.isArray(accounts) ? accounts : []) {
    const owners = (account as { owners?: unknown } | null)?.owners;
    for (const owner of Array.isArray(owners) ? owners : []) {
      const { name, client, repos } = (owner ?? {}) as {
        name?: unknown;
        client?: unknown;
        repos?: unknown;
      };
      if (typeof name !== "string") continue;
      if (typeof client === "string") map.set(name.toLowerCase(), client);
      if (repos && typeof repos === "object")
        for (const [repo, id] of Object.entries(repos))
          if (typeof id === "string")
            map.set(`${name}/${repo}`.toLowerCase(), id);
    }
  }
  for (const [key, id] of Object.entries(own))
    if (typeof id === "string") map.set(key.toLowerCase(), id);
  return map;
}

/**
 * The owners in which a review asked of one of an account's teams counts,
 * in lower case, or null when there is no account to look up. They are the
 * owners the gh-events config lists for the account, without those set to
 * `"reviews": "named"`. In any other owner the account can see, only a
 * review asked of the operator by name counts.
 */
export function teamReviewOwners(
  ghEvents: unknown,
  login: string | undefined,
): Set<string> | null {
  const accounts = (ghEvents as { accounts?: unknown } | null)?.accounts;
  const account = (Array.isArray(accounts) ? accounts : []).find(
    (a) => login && (a as { login?: unknown } | null)?.login === login,
  ) as { owners?: unknown } | undefined;
  if (!account) return null;
  const out = new Set<string>();
  for (const owner of Array.isArray(account.owners) ? account.owners : []) {
    const { name, reviews } = (owner ?? {}) as {
      name?: unknown;
      reviews?: unknown;
    };
    if (typeof name === "string" && reviews !== "named")
      out.add(name.toLowerCase());
  }
  return out;
}
