/**
 * The Pull requests tab of the day pages. The evening page shows where every
 * open pull request stands, per client, with stacks drawn bottom first. The
 * morning page shows only what the operator can act on.
 */
import type { Asked, Pr, PrData, Stage } from "./prs.ts";

import { esc } from "./html.ts";
import {
  actions,
  belowOf,
  clientsOf,
  fault,
  pipeline,
  stacks,
  stage,
  STAGE_WORD,
  waitsOn,
} from "./prs.ts";

const TAG_CLASS: Readonly<Record<Stage, string>> = {
  draft: "",
  fix: "held",
  approved: "done",
  review: "moved",
  checks: "",
  none: "",
};

/** The longest title a row shows. */
const TITLE = 90;

const cut = (text: string, max = TITLE) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

const ref = (pr: { repo: string; number: number; url: string }) =>
  `<a href="${esc(/^https:\/\//.test(pr.url) ? pr.url : "#")}">${esc(pr.repo.split("/")[1] ?? pr.repo)}#${pr.number}</a>`;

function row(
  tag: string,
  cls: string,
  pr: { repo: string; number: number; url: string; title: string },
  why = "",
  whyCls = "",
  layer = false,
): string {
  return `<li${layer ? ` class="layer"` : ""}><span class="tag ${cls}">${esc(tag)}</span><span class="t">${ref(pr)} ${esc(cut(pr.title))}${why ? `<span class="why ${whyCls}">${esc(why)}</span>` : ""}</span></li>`;
}

const days = (day: string, since: string) => {
  const n = Math.floor(
    (Date.parse(`${day}T23:59:59Z`) - Date.parse(since)) / 86_400_000,
  );
  return Number.isFinite(n) ? `${Math.max(0, n)} d` : "";
};

/** What a pull request with nothing below it waits for, and how the line is coloured. */
function standing(pr: Pr, day: string): [string, string] {
  const at = stage(pr);
  if (at === "fix") return [fault(pr), "bad"];
  if (at === "approved")
    return pr.merge === "BEHIND"
      ? ["update branch, then merge", ""]
      : pr.merge === "CLEAN"
        ? ["ready to merge", "go"]
        : ["approved, GitHub still blocks the merge", ""];
  if (at === "review")
    return [
      [...pr.reviewers, days(day, pr.createdAt)].filter(Boolean).join(" · "),
      "",
    ];
  if (at === "none" && pr.merge === "CLEAN")
    return ["can merge, no review asked", "go"];
  return ["", ""];
}

/** The six numbers above the tab. */
export function prTiles(data: PrData): { k: string; v: string; s: string }[] {
  const todo = actions(data.open);
  return [
    { k: "Open", v: String(data.open.length), s: "yours, every org" },
    {
      k: "Ready to merge",
      v: String(todo.merge.length),
      s: "nothing below them",
    },
    {
      k: "Approved, stuck",
      v: String(todo.stuck.length),
      s: "wait on a PR below them",
    },
    {
      k: "Needs a fix",
      v: String(todo.fix.length),
      s: "failing or conflicting",
    },
    { k: "Reviews for you", v: String(data.asked.length), s: "others ask you" },
    { k: "Merged today", v: String(data.merged.length), s: "yours" },
  ];
}

const tiles = (data: PrData) =>
  `<div class="tiles flat">${prTiles(data)
    .map(
      (t) =>
        `<div class="tile"><div class="k">${esc(t.k)}</div><div class="v">${esc(t.v)}</div><div class="s">${esc(t.s)}</div></div>`,
    )
    .join("")}</div>`;

/** One client's open pull requests, stacks first and bottom first. */
function clientCard(client: string, data: PrData, day: string): string {
  const open = data.open.filter((pr) => pr.client === client);
  const merged = data.merged.filter((pr) => pr.client === client).length;
  const below = belowOf(data.open);
  const order: Stage[] = [
    "fix",
    "approved",
    "review",
    "checks",
    "none",
    "draft",
  ];
  const groups = stacks(open);
  const singles = groups
    .filter((g) => g.length === 1)
    .map((g) => g[0]!)
    .sort(
      (a, b) =>
        order.indexOf(stage(a)) - order.indexOf(stage(b)) ||
        a.repo.localeCompare(b.repo) ||
        a.number - b.number,
    );
  const items: string[] = [];
  for (const group of groups.filter((g) => g.length > 1)) {
    items.push(
      `<li class="stackhead"><span class="mono muted">stack · ${group.length} PRs · bottom first</span></li>`,
    );
    for (const pr of group) {
      const under = waitsOn(pr, below);
      const [why, cls] = under
        ? [
            stage(under) === "approved"
              ? `merge #${under.number} below first`
              : `waits on #${under.number} below (${STAGE_WORD[stage(under)]})`,
            "",
          ]
        : standing(pr, day);
      items.push(
        row(STAGE_WORD[stage(pr)], TAG_CLASS[stage(pr)], pr, why, cls, !!under),
      );
    }
  }
  for (const pr of singles)
    items.push(
      row(
        STAGE_WORD[stage(pr)],
        TAG_CLASS[stage(pr)],
        pr,
        ...standing(pr, day),
      ),
    );
  return `<div class="card"><h3>${esc(client)} <span class="n">${open.length} open · ${merged} merged today</span></h3><ul class="items">${
    items.join("") || `<li class="muted">No open pull request.</li>`
  }</ul></div>`;
}

/** The reviews asked of the operator, one card per client. */
function askedCards(data: PrData): string {
  if (!data.asked.length)
    return `<p class="muted">Nobody asks you for a review.</p>`;
  const by = new Map<string, Asked[]>();
  for (const pr of data.asked)
    by.set(pr.client, [...(by.get(pr.client) ?? []), pr]);
  return `<div class="cards">${clientsOf(data)
    .filter((client) => by.has(client))
    .map(
      (client) =>
        `<div class="card"><h3>${esc(client)} <span class="n">${by.get(client)!.length}</span></h3><ul class="items">${by
          .get(client)!
          .map((pr) => row("review", "moved", pr, pr.author))
          .join("")}</ul></div>`,
    )
    .join("")}</div>`;
}

/** The evening page's tab: every open pull request, per client. */
export function eveningPrs(data: PrData, day: string): string {
  const clients = clientsOf({ ...data, asked: [] });
  return `${tiles(data)}
  <div class="pipe">${pipeline(data)
    .map(
      (lane, i, all) =>
        `<div class="lane${i === all.length - 1 ? " done" : ""}"><div class="k">${esc(lane.k)}</div><div class="v">${lane.v}</div></div>`,
    )
    .join("")}</div>
  ${
    clients.length
      ? `<div class="cards">${clients.map((client) => clientCard(client, data, day)).join("")}</div>`
      : `<p class="muted">No open pull request, and none merged today.</p>`
  }
  <h3 class="sub">Reviews others ask of you</h3>
  ${askedCards(data)}`;
}

/** One line for the Decide tab, such as "1 to merge, 5 stacks to unblock, 4 to fix". */
export function prPointer(data: PrData): string {
  const todo = actions(data.open);
  const parts = [
    todo.merge.length ? `${todo.merge.length} to merge` : "",
    todo.unblock.length
      ? `${todo.unblock.length} ${todo.unblock.length === 1 ? "stack" : "stacks"} to unblock`
      : "",
    todo.fix.length ? `${todo.fix.length} to fix` : "",
    data.asked.length
      ? `${data.asked.length} ${data.asked.length === 1 ? "review" : "reviews"} asked of you`
      : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "nothing to act on";
}

/** The morning page's tab: only the rows that need an act from the operator. */
export function briefPrs(data: PrData, day: string): string {
  const todo = actions(data.open);
  const list = (items: string[], none: string) =>
    `<ul class="items">${items.join("") || `<li class="muted">${esc(none)}</li>`}</ul>`;
  const unblock = todo.unblock.map(({ pr, unblocks }) => {
    const fix = stage(pr) === "fix";
    return row(
      fix ? "fix" : stage(pr) === "draft" ? "finish" : "ask",
      fix ? "held" : "moved",
      pr,
      `${fix ? `${fault(pr)}; ` : ""}unblocks ${unblocks} approved above it`,
    );
  });
  return `${tiles(data)}
  <div class="split">
    <div class="card"><h3>Unblock a stack <span class="n">unblocks the most</span></h3>${list(unblock, "No approved pull request waits on one below it.")}</div>
    <div class="card"><h3>Merge <span class="n">${todo.merge.length}</span></h3>${list(
      todo.merge.map((pr) => row("merge", "done", pr, standing(pr, day)[0])),
      "Nothing can merge now.",
    )}
    <h3 class="sub">Fix <span class="n">${todo.fix.length}</span></h3>${list(
      todo.fix.map((pr) => row("fix", "held", pr, fault(pr), "bad")),
      "Nothing fails or conflicts.",
    )}</div>
  </div>
  <h3 class="sub">Reviews others ask of you</h3>
  ${askedCards(data)}`;
}
