/**
 * The day pages: the morning brief and the evening report, as one HTML file
 * each, from a fixed template. Every value is escaped, so a task title or a
 * note cannot add markup. The styles are in page.css beside this file.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { BriefData, DayFile, WrapData } from "./io.ts";
import type { Ask, Cluster, Decided } from "./waiting.ts";
import type { TripWeather } from "./weather.ts";

import { clashes } from "./agenda.ts";
import { money, stackedBars, waterfall } from "./charts.ts";
import { esc } from "./html.ts";
import { addDays, longDate, shortDate, type Standup } from "./model.ts";
import { agenda } from "./render-agenda.ts";
import { briefPrs, eveningPrs, prPointer } from "./render-prs.ts";

export { esc };

const CSS = readFileSync(join(import.meta.dir, "page.css"), "utf8");

/** What a page shows in its fixed header. */
export interface Look {
  /** The name beside the logo. */
  brand: string;
  /** True when img/logo.png sits beside the page. */
  logo: boolean;
}

interface Tile {
  k: string;
  v: string;
  s?: string;
}

const tile = (t: Tile) =>
  `<div class="tile"><div class="k">${esc(t.k)}</div><div class="v">${esc(t.v)}</div><div class="s">${esc(t.s ?? "")}</div></div>`;

/** One row of tiles under its own rule. Every tile in it has the same width. */
const tileRow = (row: Tile[]) =>
  `<div class="tiles" style="--cols:${row.length}">${row.map(tile).join("")}</div>`;

export type Tab =
  | "tasks"
  | "prs"
  | "outcome"
  | "finance"
  | "travel"
  | "prep"
  | "decide"
  | "today"
  | "standup"
  | "admin";

interface TabDef {
  id: Tab;
  label: string;
}

/** The evening page's tabs. */
const EVENING_TABS: readonly TabDef[] = [
  { id: "tasks", label: "Tasks" },
  { id: "prs", label: "Pull requests" },
  { id: "outcome", label: "Outcome" },
  { id: "finance", label: "Finance" },
  { id: "travel", label: "Meetings and travel" },
  { id: "prep", label: "Preparation" },
];

/** The morning page's tabs. The whole brief is preparation, so it starts on the decision. */
const BRIEF_TABS: readonly TabDef[] = [
  { id: "decide", label: "Decide" },
  { id: "today", label: "Today" },
  { id: "prs", label: "Pull requests" },
  { id: "standup", label: "Stand-up" },
  { id: "admin", label: "Admin actions" },
];

function section(
  tab: Tab,
  eyebrow: string,
  title: string,
  lede: string,
  body: string,
): string {
  return `<section data-tab="${tab}"><div class="wrap">
  <span class="eyebrow">${esc(eyebrow)}</span>
  <h2>${esc(title)}</h2>
  ${lede ? `<p class="lede">${esc(lede)}</p>` : ""}
  ${body}
</div></section>`;
}

const notes = (lines: readonly string[] | undefined, cls = "note") =>
  (lines ?? []).map((line) => `<p class="${cls}">${esc(line)}</p>`).join("\n");

function page(input: {
  title: string;
  eyebrow: string;
  heading: string;
  lede: string;
  /** The rows of tiles, top to bottom. A row with no tiles is left out. */
  tiles: Tile[][];
  sections: string[];
  footer: string;
  look: Look;
  /** The page's tabs. The first shows when the address names none. */
  tabs: readonly TabDef[];
}): string {
  const sections = input.sections.filter(Boolean);
  for (const tab of input.tabs)
    if (
      !sections.some((html) => html.startsWith(`<section data-tab="${tab.id}"`))
    )
      sections.push(
        section(
          tab.id,
          tab.label,
          "Nothing here today",
          "",
          `<p class="muted">No data came for this tab.</p>`,
        ),
      );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(input.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<script>document.documentElement.classList.add("js")</script>
<style>${CSS}</style>
</head>
<body>
<nav class="top"><div class="wrap"><a class="home" href="#">${
    input.look.logo ? `<img src="img/logo.png" alt="">` : ""
  }<span class="name">${esc(input.look.brand)}</span></a><span class="stamp">${esc(input.eyebrow)}</span></div></nav>
<header class="hero">
  <div class="wrap">
    <span class="eyebrow">${esc(input.eyebrow)}</span>
    <h1>${esc(input.heading)}</h1>
    <p class="lead">${esc(input.lede)}</p>
    ${input.tiles
      .filter((row) => row.length)
      .map(tileRow)
      .join("\n    ")}
  </div>
</header>
<nav class="tabbar" aria-label="Sections"><div class="wrap">${input.tabs
    .map(
      (tab) => `<a href="#${tab.id}" data-t="${tab.id}">${esc(tab.label)}</a>`,
    )
    .join("")}</div></nav>
<main>
${input.tabs.map((tab) => sections.filter((html) => html.startsWith(`<section data-tab="${tab.id}"`)).join("\n")).join("\n")}
</main>
<footer><div class="wrap">${esc(input.footer)}</div></footer>
<script>
(function(){
  var ids=${JSON.stringify(input.tabs.map((tab) => tab.id))},first=${JSON.stringify(input.tabs[0]!.id)};
  function show(t){
    if(ids.indexOf(t)<0) t=first;
    document.querySelectorAll('section[data-tab]').forEach(function(s){s.classList.toggle('on',s.dataset.tab===t)});
    document.querySelectorAll('.tabbar a').forEach(function(a){if(a.dataset.t===t)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current')});
  }
  document.querySelectorAll('.tabbar a').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();history.replaceState(null,'','#'+a.dataset.t);show(a.dataset.t);window.scrollTo({top:document.querySelector('.tabbar').offsetTop-68,behavior:'smooth'})})});
  window.addEventListener('hashchange',function(){show(location.hash.slice(1))});
  show(location.hash.slice(1));
})();
</script>
</body>
</html>
`;
}

/** Shown on the Pull requests tab when GitHub could not be read. */
const NO_PRS = `<p class="pending">The pull requests could not be read from GitHub for this page.</p>`;

function standupBlock(standup: Standup | undefined): string {
  if (!standup)
    return `<p class="pending">No stand-up is stored for this day.</p>`;
  const state = standup.confirmed
    ? `<span class="tag done">confirmed</span>`
    : `<span class="tag moved">draft, not confirmed</span>`;
  return `<p>${state}</p>
  <dl class="standup">
    <dt>Yesterday's good</dt><dd>${esc(standup.yesterdaysGood)}</dd>
    <dt>Today's intention</dt><dd>${esc(standup.intention)}</dd>
    <dt>Promise kept from yesterday?</dt><dd>${esc(standup.promiseKept.answer)}. ${esc(standup.promiseKept.evidence)}</dd>
    <dt>Impediment and plans</dt><dd>${esc(standup.impediment)}</dd>
    <dt>Coordination cue</dt><dd>${esc(standup.coordination)}</dd>
    <dt>Today's promise</dt><dd>${standup.promises.length ? standup.promises.map((p) => esc(p.text)).join(" ") : "None."}</dd>
  </dl>`;
}

const VERDICT: Record<string, { word: string; cls: string }> = {
  overloaded: { word: "Overloaded", cls: "held" },
  full: { word: "Full", cls: "moved" },
  room: { word: "Room", cls: "done" },
  unknown: { word: "Unknown", cls: "" },
};

const clientName = (brief: BriefData, id: string) =>
  brief.clients.find((c) => c.clientId === id)?.name ?? id;

/** Trips in the next four weeks, each as a card with its rows and weather. */
function travelSection(
  tab: Tab,
  trips: readonly TripWeather[] | undefined,
): string {
  if (!trips?.length) return "";
  return section(
    tab,
    "Travel",
    "Trips in the next four weeks",
    "",
    trips
      .map(
        (
          trip,
        ) => `<div class="card"><h3>${esc(trip.name)} <span class="n">${esc(shortDate(trip.from))} to ${esc(shortDate(trip.to))}</span></h3>
    <table><tbody>${[
      ...(trip.details ?? []),
      { label: "Weather", text: trip.weather ?? "Not read." },
    ]
      .map(
        (row) => `<tr><td>${esc(row.label)}</td><td>${esc(row.text)}</td></tr>`,
      )
      .join("")}</tbody></table></div>`,
      )
      .join(""),
  );
}

/** What waits on the operator, one row per ask, with asks done today when given. */
function waitingSection(
  tab: Tab,
  day: string,
  waiting: readonly Cluster[] | undefined,
  nameOf: (clientId: string) => string,
  done: readonly { title: string; clientId: string }[] = [],
): string {
  if (!waiting?.length && !done.length) return "";
  const age = (since: string) => {
    const days = Math.round(
      (Date.parse(`${day}T12:00:00Z`) - Date.parse(`${since}T12:00:00Z`)) /
        86_400_000,
    );
    return Number.isFinite(days) ? `${Math.max(0, days)} d` : "";
  };
  return section(
    tab,
    "Waiting on you",
    `Waiting on you: ${waiting?.length ?? 0}`,
    "",
    `<table><thead><tr><th>Client</th><th>Ask</th><th class="num">Age</th><th>Raised by</th></tr></thead><tbody>${(
      waiting ?? []
    )
      .map(
        (w) =>
          `<tr><td>${esc(w.clientIds.map(nameOf).join(", "))}</td><td>${w.blocking ? `<span class="tag held">blocks</span> ` : ""}${esc(w.title)}</td><td class="num">${esc(age(w.since))}</td><td>${esc(w.raisedBy.join(", "))}</td></tr>`,
      )
      .join("")}${done
      .map(
        (d) =>
          `<tr><td>${esc(nameOf(d.clientId))}</td><td><span class="tag done">done today</span> ${esc(d.title)}</td><td></td><td></td></tr>`,
      )
      .join("")}</tbody></table>`,
  );
}

/** The chip for where an ask stands. */
function askChip(ask: Pick<Ask, "status" | "movedTo">): string {
  if (ask.status === "open") return `<span class="tag">open</span>`;
  if (ask.status === "done") return `<span class="tag done">done</span>`;
  if (ask.status === "moved")
    return `<span class="tag moved">moved to ${esc(ask.movedTo ? shortDate(ask.movedTo) : "later")}</span>`;
  return `<span class="tag">${ask.status}</span>`;
}

/** The brief's asks: open ones first, decided ones struck through below them. */
function asksSection(
  tab: Tab,
  day: string,
  asks: readonly Ask[],
  nameOf: (clientId: string) => string,
  readAt?: string,
): string {
  if (!asks.length) return "";
  const open = asks.filter((a) => a.status === "open").length;
  const age = (since: string) => {
    const days = Math.round(
      (Date.parse(`${day}T12:00:00Z`) - Date.parse(`${since}T12:00:00Z`)) /
        86_400_000,
    );
    return Number.isFinite(days) ? `${Math.max(0, days)} d` : "";
  };
  return section(
    tab,
    "Waiting on you",
    `Waiting on you: ${open} open, ${asks.length - open} decided`,
    readAt ? `Read again at ${readAt}.` : "",
    `<table class="asks"><thead><tr><th>Status</th><th>Client</th><th>Ask</th><th>Comment</th><th class="num">Age</th><th>Raised by</th></tr></thead><tbody>${asks
      .map((a) => {
        const decided = a.status !== "open";
        return `<tr${decided ? ` class="decided"` : ""}><td>${askChip(a)}${a.added ? ` <span class="tag new">new</span>` : ""}</td><td>${esc(a.clientIds.map(nameOf).join(", "))}</td><td>${a.blocking && !decided ? `<span class="tag held">blocks</span> ` : ""}${decided ? `<s>${esc(a.title)}</s>` : esc(a.title)}</td><td>${esc(a.comment ?? "")}</td><td class="num">${esc(age(a.since))}</td><td>${esc(a.raisedBy.join(", "))}</td></tr>`;
      })
      .join("")}</tbody></table>`,
  );
}

/** The morning page for a day that has a brief. */
export function renderBrief(day: DayFile, look: Look): string {
  const brief = day.brief!;
  const verdict = VERDICT[brief.load.verdict]!;
  const keep = brief.planned.filter((p) => !p.moveTo);
  const moves = brief.planned.filter((p) => p.moveTo);
  const keyDates = brief.planned.filter((p) => p.urgency === "now");
  const maxEffort = Math.max(1, ...brief.clients.map((c) => c.effort));
  const clash = clashes(brief.meetings);
  // A brief that was not read again shows every ask it started with as open.
  const asks: Ask[] =
    brief.asks ??
    (brief.waiting ?? []).map((w) => ({ ...w, status: "open" as const }));
  // A row of the order is decided when its task is, or when it is a decided ask.
  const stands = new Map<string, Decided>(Object.entries(brief.order ?? {}));
  for (const ask of asks)
    if (ask.status !== "open")
      for (const id of ask.ids)
        if (!stands.has(id)) stands.set(id, { ...ask, status: ask.status });

  const ordered = `<table>
    <thead><tr><th class="num">#</th><th>Task</th><th>Client</th><th>Value</th><th>Effort</th><th>Plan</th></tr></thead>
    <tbody>${brief.planned
      .map((p) => {
        const now = stands.get(p.id);
        return `<tr${now ? ` class="decided"` : ""}>
        <td class="num">${p.position}</td>
        <td>${now ? `<s>${esc(p.title)}</s>` : esc(p.title)}${p.trackerKey ? ` <span class="muted mono">${esc(p.trackerKey)}</span>` : ""}${p.claimedBy ? ` <span class="muted">· held by ${esc(p.claimedBy)}</span>` : ""}${now?.comment ? `<div class="said">${esc(now.comment)}</div>` : ""}</td>
        <td>${esc(clientName(brief, p.clientId))}</td>
        <td class="mono">${esc(p.businessValue ?? "not set")}</td>
        <td class="mono">${esc(p.effort ?? "not set")}</td>
        <td>${now ? askChip(now) : p.moveTo ? `<span class="tag moved">move to ${esc(shortDate(p.moveTo))}</span>` : `<span class="tag done">today</span>`}</td>
      </tr>`;
      })
      .join("")}</tbody>
  </table>`;

  return page({
    title: `Morning brief, ${shortDate(day.date)}`,
    eyebrow: "Morning brief",
    heading: longDate(day.date),
    lede: brief.summary || brief.load.reason,
    tiles: [
      [
        {
          k: "Today is",
          v: verdict.word,
          s:
            brief.load.ratio === null
              ? "no usual day yet"
              : `${Math.round(brief.load.ratio * 100)}% of a usual day`,
        },
        {
          k: "Planned effort",
          v: String(brief.load.planned),
          s:
            brief.load.capacity === null
              ? "capacity unknown"
              : `usual capacity ${brief.load.capacity}`,
        },
        {
          k: "Keep today",
          v: String(keep.length),
          s: `${moves.length} proposed for later`,
        },
        {
          k: "Meetings",
          v: `${brief.meetingHours} h`,
          s: `${brief.meetings.length} in the calendars`,
        },
        {
          k: "Key dates",
          v: String(keyDates.length),
          s: "due within two working days",
        },
      ],
    ],
    sections: [
      brief.warnings.length ||
      brief.caughtUp.length ||
      brief.notes.length ||
      clash.length ||
      brief.prs
        ? section(
            "decide",
            "Notes",
            "Before you start",
            "",
            notes(brief.notes) +
              notes(
                brief.caughtUp.map(
                  (d) =>
                    `A catch-up wrap closed ${longDate(d)} before this brief.`,
                ),
              ) +
              notes(clash, "note warn") +
              notes(brief.warnings, "note warn") +
              (brief.prs
                ? `<p class="note">Pull requests: ${esc(prPointer(brief.prs))}. <a href="#prs">Open the Pull requests tab</a>.</p>`
                : ""),
          )
        : "",
      asksSection(
        "decide",
        day.date,
        asks,
        (id) => clientName(brief, id),
        brief.asksAt,
      ),
      section(
        "decide",
        "Order",
        "Today's work, in order",
        "",
        brief.planned.length
          ? ordered
          : `<p class="muted">Nothing is scheduled for today or earlier.</p>`,
      ),
      moves.length
        ? section(
            "decide",
            "Move",
            `Proposed for later: ${moves.length}`,
            brief.order
              ? "These are proposals. A row that is struck through has been decided in the task database."
              : "These are proposals. Nothing has been moved in the task database.",
            `<ul class="items">${moves
              .map((p) =>
                stands.has(p.id)
                  ? `<li class="decided">${askChip(stands.get(p.id)!)}<s>${esc(p.title)}</s> <span class="muted">· ${esc(clientName(brief, p.clientId))}</span></li>`
                  : `<li><span class="tag moved">${esc(shortDate(p.moveTo!))}</span>${esc(p.title)} <span class="muted">· ${esc(clientName(brief, p.clientId))} · ${esc(p.why)}</span></li>`,
              )
              .join("")}</ul>`,
          )
        : "",
      section(
        "decide",
        "Clients",
        "Effort kept today, per client",
        "",
        brief.clients
          .map(
            (c) =>
              `<div class="bar"><span>${esc(c.name)}</span><div class="track"><div class="fill" style="width:${Math.round((c.effort / maxEffort) * 100)}%"></div></div><span class="num">${c.effort}${c.hours === null ? "" : ` · ${c.hours} h`}</span></div>`,
          )
          .join("") || `<p class="muted">No client has work today.</p>`,
      ),
      keyDates.length
        ? section(
            "decide",
            "Key dates",
            "Due within two working days",
            "",
            `<ul class="items">${keyDates
              .map(
                (p) =>
                  `<li><span class="tag held">due</span>${esc(p.title)} <span class="muted">· ${esc(clientName(brief, p.clientId))}</span></li>`,
              )
              .join("")}</ul>`,
          )
        : "",
      section(
        "today",
        "Calendar",
        "The day ahead",
        "Free blocks are stretches of an hour or more between 08:00 and 17:00.",
        agenda(
          [
            {
              date: day.date,
              label: "the day ahead",
              meetings: brief.meetings,
              free: true,
            },
          ],
          brief.calendarColours,
        ),
      ),
      travelSection("today", brief.travel),
      section(
        "prs",
        "Pull requests",
        "What to do today",
        "Only rows that need an act from you. The pull request that unblocks the most comes first.",
        brief.prs ? briefPrs(brief.prs, day.date) : NO_PRS,
      ),
      brief.adminActions?.length
        ? section(
            "admin",
            "Accounts",
            "To act on",
            "",
            `<ul class="items">${brief.adminActions
              .map(
                (a) =>
                  `<li><span class="tag moved">${esc(a.action)}</span>${esc(a.what)}</li>`,
              )
              .join("")}</ul>`,
          )
        : "",
      section(
        "standup",
        "Stand-up",
        "Internal stand-up",
        "",
        standupBlock(day.standup),
      ),
    ],
    look,
    tabs: BRIEF_TABS,
    footer: `Commander, ${brief.generatedAt}`,
  });
}

interface AdminRow {
  [key: string]: unknown;
}

const rows = (value: unknown): AdminRow[] =>
  Array.isArray(value) ? (value as AdminRow[]) : [];

/** Bars for each month around a zero line, so a loss hangs below it. */
export function profitChart(
  months: { month: string; amount: number }[],
  unit: string,
  label = "Profit per month",
): string {
  const width = 960;
  const height = 280;
  const pad = { top: 24, bottom: 34, side: 8 };
  const max = Math.max(0, ...months.map((m) => m.amount));
  const min = Math.min(0, ...months.map((m) => m.amount));
  const span = max - min || 1;
  const inner = height - pad.top - pad.bottom;
  const zero = pad.top + (max / span) * inner;
  const slot = (width - pad.side * 2) / months.length;
  const bars = months
    .map((m, i) => {
      const size = (Math.abs(m.amount) / span) * inner;
      const x = pad.side + i * slot + slot * 0.15;
      const y = m.amount >= 0 ? zero - size : zero;
      const label = `${m.amount < 0 ? "−" : ""}${unit}${Math.abs(Math.round(m.amount)).toLocaleString("en-GB")}`;
      return `<rect class="${m.amount >= 0 ? "pos" : "neg"}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(slot * 0.7).toFixed(1)}" height="${Math.max(1, size).toFixed(1)}"><title>${esc(m.month)}: ${esc(label)}</title></rect>
      <text x="${(x + slot * 0.35).toFixed(1)}" y="${(m.amount >= 0 ? y - 6 : y + size + 13).toFixed(1)}" text-anchor="middle">${esc(label)}</text>
      <text x="${(x + slot * 0.35).toFixed(1)}" y="${height - 8}" text-anchor="middle">${esc(m.month)}</text>`;
    })
    .join("");
  return `<div class="chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${bars}<line class="axis" x1="0" x2="${width}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}"/></svg></div>`;
}

/** Hours logged and still estimated for each client of a forecast. */
function forecastChart(found: AdminRow[]): string {
  const bars = found
    .map((r) => ({
      label: String(r.client ?? ""),
      first: Number(r.loggedHours),
      second: Number(r.estimateHours),
    }))
    .filter((r) => Number.isFinite(r.first) && Number.isFinite(r.second));
  return stackedBars(
    "Forecast hours",
    bars,
    ["Logged", "Estimate to month end"],
    " h",
  );
}

/** The most months one chart shows. */
const CHART_MONTHS = 13;

/** The last months of a history, each with its amount or balance. */
const months = (value: unknown) =>
  rows(value)
    .map((r) => ({
      month: String(r.month ?? ""),
      amount: Number(r.amount ?? r.balance),
    }))
    .filter((r) => Number.isFinite(r.amount))
    .slice(-CHART_MONTHS);

/** Months down, clients across, from rows such as { month: "2026-11", client: "Acme", hours: 80 }. */
function hoursTable(found: AdminRow[]): string {
  const cells = found
    .map((r) => ({
      month: String(r.month ?? ""),
      client: String(r.client ?? ""),
      hours: Number(r.hours),
    }))
    .filter((r) => r.client && Number.isFinite(r.hours));
  const all = [...new Set(cells.map((c) => c.month))]
    .sort()
    .slice(-CHART_MONTHS);
  const kept = cells.filter((c) => all.includes(c.month));
  const clients = [...new Set(kept.map((c) => c.client))].sort();
  if (!clients.length) return "";
  const at = (month: string, client: string) =>
    kept
      .filter((c) => c.month === month && c.client === client)
      .reduce((sum, c) => sum + c.hours, 0);
  return `<table><thead><tr><th>Month</th>${clients.map((c) => `<th class="num">${esc(c)}</th>`).join("")}</tr></thead><tbody>${all
    .map(
      (month) =>
        `<tr><td class="mono">${esc(month)}</td>${clients.map((c) => `<td class="num">${esc(at(month, c) || "")}</td>`).join("")}</tr>`,
    )
    .join("")}</tbody></table>`;
}

/** Admin's finance pack as sections. Amounts are shown as Admin wrote them. */
function adminSections(admin: WrapData["admin"]): string[] {
  if (!admin)
    return [
      section(
        "finance",
        "Admin",
        "Money",
        "",
        `<p class="pending">No finance pack from the Admin session was found for this day.</p>`,
      ),
    ];
  const out: string[] = [];
  const movements = rows(admin.movements);
  out.push(
    section(
      "finance",
      "Admin",
      "Money moved",
      String(admin.movementsNote ?? ""),
      movements.length
        ? `<table><thead><tr><th>Date</th><th>What</th><th class="num">Amount</th></tr></thead><tbody>${movements
            .map(
              (m) =>
                `<tr><td class="mono">${esc(m.date)}</td><td>${esc(m.what)}</td><td class="num">${esc(m.amount)}</td></tr>`,
            )
            .join("")}</tbody></table>`
        : `<p class="muted">No movements in the pack.</p>`,
    ),
  );
  const forecast = admin.forecast as
    { rows?: unknown; note?: unknown; title?: unknown } | undefined;
  if (forecast)
    out.push(
      section(
        "finance",
        "Forecast",
        String(forecast.title ?? "Earnings forecast"),
        String(forecast.note ?? ""),
        forecastChart(rows(forecast.rows)) +
          `<table><thead><tr><th>Client</th><th>Rate</th><th class="num">Logged h</th><th class="num">Estimate h</th><th class="num">Amount</th></tr></thead><tbody>${rows(
            forecast.rows,
          )
            .map(
              (r) =>
                `<tr><td>${esc(r.client)}</td><td class="mono">${esc(r.rate)}</td><td class="num">${esc(r.loggedHours)}</td><td class="num">${esc(r.estimateHours)}</td><td class="num">${esc(r.amount)}</td></tr>`,
            )
            .join("")}</tbody></table>`,
      ),
    );
  const bank = admin.bank as
    { total?: unknown; accounts?: unknown } | undefined;
  const equity = admin.equity as
    { today?: unknown; rows?: unknown; note?: unknown } | undefined;
  if (bank || (equity && rows(equity.rows).length))
    out.push(
      section(
        "finance",
        "Cash",
        "Equity available and money in the bank",
        String(equity?.note ?? ""),
        `<div class="cards">${
          bank
            ? `<div class="card"><h3>Bank balances <span class="n">${esc(bank.total)}</span></h3><table><tbody>${rows(
                bank.accounts,
              )
                .map(
                  (a) =>
                    `<tr><td>${esc(a.name)}</td><td class="num">${esc(a.amount)}</td></tr>`,
                )
                .join("")}</tbody></table></div>`
            : ""
        }${
          equity && rows(equity.rows).length
            ? `<div class="card"><h3>Equity release <span class="n">${esc(equity.today)}</span></h3><table><tbody>${rows(
                equity.rows,
              )
                .map(
                  (r) =>
                    `<tr><td>${esc(r.label)}</td><td class="num">${esc(r.amount)}</td></tr>`,
                )
                .join("")}</tbody></table></div>`
            : ""
        }</div>`,
      ),
    );
  const check = admin.equity as
    | { checkPassed?: unknown; cashAfterTax?: unknown; nextTaxDue?: unknown }
    | undefined;
  const short = Number(check?.cashAfterTax);
  const warning =
    check?.checkPassed === false
      ? `<p class="note warn">A full release does not leave enough cash for the tax${
          typeof check.nextTaxDue === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(check.nextTaxDue) &&
          !Number.isNaN(Date.parse(`${check.nextTaxDue}T12:00:00Z`))
            ? ` due on ${esc(longDate(check.nextTaxDue))}`
            : ""
        }${Number.isFinite(short) && short < 0 ? `: short by ${esc(money(-short, String(admin.profitUnit ?? "")))}` : ""}.</p>`
      : "";
  if (warning)
    out.push(
      section(
        "finance",
        "Equity",
        "Cash check to the next tax payment",
        "",
        warning,
      ),
    );
  const bankHistory = months(admin.bankByMonth);
  if (bankHistory.length)
    out.push(
      section(
        "finance",
        "History",
        "Bank balance by month",
        String(admin.bankNote ?? ""),
        profitChart(
          bankHistory,
          String(admin.profitUnit ?? ""),
          "Bank balance by month",
        ),
      ),
    );
  const hours = hoursTable(rows(admin.hoursByMonth));
  if (hours)
    out.push(
      section("finance", "History", "Hours per client per month", "", hours),
    );
  const profit = months(admin.profitByMonth);
  if (profit.length)
    out.push(
      section(
        "finance",
        "Profit",
        "Profit per month",
        String(admin.profitNote ?? ""),
        profitChart(profit, String(admin.profitUnit ?? "")),
      ),
    );
  for (const chart of rows(admin.waterfalls)) {
    const steps = rows(chart.steps)
      .map((step) => ({
        label: String(step.label ?? ""),
        value: Number(step.value),
        kind: step.kind === "total" ? ("total" as const) : ("delta" as const),
      }))
      .filter((step) => Number.isFinite(step.value));
    if (steps.length)
      out.push(
        section(
          "finance",
          "Chart",
          String(chart.title ?? ""),
          String(chart.note ?? ""),
          waterfall(
            String(chart.title ?? ""),
            steps,
            String(chart.unit ?? admin.profitUnit ?? ""),
          ),
        ),
      );
  }
  return out;
}

/** The evening page for a day that has a wrap. */
export function renderEvening(day: DayFile, look: Look): string {
  const wrap = day.wrap!;
  const clients = new Map<string, string>();
  for (const item of [...wrap.done, ...wrap.moved, ...wrap.held])
    clients.set(item.clientId, item.clientName);
  const value = [...clients].map(([id, name]) => ({
    name,
    points: wrap.done
      .filter((d) => d.clientId === id)
      .reduce((sum, d) => sum + d.value, 0),
  }));
  value.sort((a, b) => b.points - a.points);
  const maxValue = Math.max(1, ...value.map((v) => v.points));
  const movedTo = wrap.moved[0]?.to;

  const cards = [...clients]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, name]) => {
      const done = wrap.done.filter((d) => d.clientId === id);
      const moved = wrap.moved.filter((d) => d.clientId === id);
      const held = wrap.held.filter((d) => d.clientId === id);
      const count = [
        done.length ? `${done.length} done` : "",
        moved.length ? `${moved.length} moved` : "",
        held.length ? `${held.length} held` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return `<div class="card"><h3>${esc(name)} <span class="n">${esc(count)}</span></h3><ul class="items">${[
        ...done.map(
          (d) => `<li><span class="tag done">done</span>${esc(d.title)}</li>`,
        ),
        ...moved.map(
          (d) => `<li><span class="tag moved">moved</span>${esc(d.title)}</li>`,
        ),
        ...held.map(
          (d) =>
            `<li><span class="tag held">held</span>${esc(d.title)} <span class="muted">· ${esc(d.claimedBy)}</span></li>`,
        ),
      ].join("")}</ul></div>`;
    })
    .join("");

  const adminTiles = rows(wrap.admin?.tiles).map((t) => ({
    k: String(t.k ?? ""),
    v: String(t.v ?? ""),
    s: String(t.s ?? ""),
  }));

  const promises = day.standup?.promises ?? [];
  const doneIds = new Set(wrap.done.map((d) => d.id));

  return page({
    title: `Evening report, ${shortDate(day.date)}`,
    eyebrow: "Evening report",
    heading: longDate(day.date),
    lede:
      wrap.summary ||
      `${wrap.done.length} tasks done over ${new Set(wrap.done.map((d) => d.clientId)).size} clients, worth ${wrap.row.valuePoints} value points.`,
    tiles: [
      [
        {
          k: "Tasks done",
          v: String(wrap.done.length),
          s: `effort ${wrap.row.effortSum}`,
        },
        {
          k: movedTo ? `Moved to ${shortDate(movedTo)}` : "Moved",
          v: String(wrap.moved.length),
          s: `${wrap.held.length} held by other sessions`,
        },
        {
          k: "Value closed",
          v: String(wrap.row.valuePoints),
          s: "points, low 1 to very high 4",
        },
        {
          k: "Hours",
          v: `${wrap.row.hours} h`,
          s: `${wrap.row.meetingHours} h in meetings`,
        },
      ],
      adminTiles,
    ],
    sections: [
      wrap.notes.length || wrap.warnings.length
        ? section(
            "prep",
            "Notes",
            "About today",
            "",
            notes(wrap.notes) + notes(wrap.warnings, "note warn"),
          )
        : "",
      waitingSection(
        "tasks",
        day.date,
        wrap.waiting,
        (id) => clients.get(id) ?? id,
        wrap.waitingDone,
      ),
      section(
        "tasks",
        "Tasks",
        "Done and moved, per client",
        "",
        cards
          ? `<div class="cards">${cards}</div>`
          : `<p class="muted">Nothing was done or moved.</p>`,
      ),
      section(
        "outcome",
        "Value",
        `Business value closed: ${wrap.row.valuePoints} points`,
        "",
        value
          .map(
            (v) =>
              `<div class="bar"><span>${esc(v.name)}</span><div class="track"><div class="fill" style="width:${Math.round((v.points / maxValue) * 100)}%"></div></div><span class="num">${v.points}</span></div>`,
          )
          .join("") || `<p class="muted">No value was closed.</p>`,
      ),
      section(
        "outcome",
        "Promises",
        "Did I keep my word today?",
        day.standup
          ? day.standup.confirmed
            ? "From this morning's stand-up, as confirmed."
            : "From this morning's stand-up. The intention and promise were a draft that was not confirmed."
          : "No stand-up was recorded this morning.",
        day.standup
          ? `<p class="note">${esc(day.standup.intention)}</p>
          <table><thead><tr><th>Promise</th><th>Kept</th></tr></thead><tbody>${promises
            .map(
              (p) =>
                `<tr><td>${esc(p.text)}</td><td>${
                  p.taskId
                    ? doneIds.has(p.taskId)
                      ? `<span class="tag done">yes</span>`
                      : `<span class="tag held">no</span>`
                    : `<span class="tag">read the evidence</span>`
                }</td></tr>`,
            )
            .join("")}</tbody></table>
          ${wrap.promiseKept ? `<p class="muted">${esc(wrap.promiseKept.answer)}. ${esc(wrap.promiseKept.evidence)}</p>` : ""}`
          : `<p class="pending">Run the morning brief to record an intention and a promise.</p>`,
      ),
      ...adminSections(wrap.admin),
      section(
        "prs",
        "Pull requests",
        "Where every open pull request stands",
        "Stacks are drawn bottom first, with the reason a pull request cannot move.",
        wrap.prs ? eveningPrs(wrap.prs, day.date) : NO_PRS,
      ),
      section(
        "travel",
        "Calendar",
        wrap.nextDay ? "Today and the next working day" : "Today's meetings",
        "",
        agenda(
          [
            { date: day.date, label: "today", meetings: wrap.meetings },
            ...(wrap.nextDay
              ? [
                  {
                    date: wrap.nextDay.date,
                    label:
                      wrap.nextDay.date === addDays(day.date, 1)
                        ? "tomorrow"
                        : "next working day",
                    meetings: wrap.nextDay.meetings,
                  },
                ]
              : []),
          ],
          wrap.calendarColours,
        ),
      ),
      travelSection("travel", wrap.travel),
      wrap.tomorrow.length
        ? section(
            "prep",
            "Tomorrow",
            "Prepare for the next working day",
            "",
            notes(wrap.tomorrow),
          )
        : "",
    ],
    look,
    tabs: EVENING_TABS,
    footer: `Commander, ${wrap.generatedAt}`,
  });
}

/** The archive's list of pages, newest first. */
export function renderIndex(
  entries: readonly {
    name: string;
    date: string;
    type: "brief" | "wrap";
    summary: string;
  }[],
  look: Look,
): string {
  const list = entries.length
    ? `<table><thead><tr><th>Day</th><th>Page</th><th>Summary</th></tr></thead><tbody>${entries
        .map(
          (e) =>
            `<tr><td class="mono">${esc(shortDate(e.date))} ${esc(e.date.slice(0, 4))}</td><td><a href="${esc(e.name)}/">${e.type === "brief" ? "Morning brief" : "Evening wrap"}</a> <span class="muted mono">${esc(e.name.slice(11, 13))}:${esc(e.name.slice(13, 15))}</span></td><td>${esc(e.summary)}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : `<p class="muted">No page is archived yet.</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Day pages</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<nav class="top"><div class="wrap"><a class="home" href="./">${
    look.logo && entries[0]
      ? `<img src="${esc(entries[0].name)}/img/logo.png" alt="">`
      : ""
  }<span class="name">${esc(look.brand)}</span></a><span class="stamp">Day pages</span></div></nav>
<header class="hero"><div class="wrap">
  <span class="eyebrow">Archive</span>
  <h1>Day pages</h1>
  <p class="lead">${entries.length} pages, newest first.</p>
</div></header>
<main><section><div class="wrap">${list}</div></section></main>
</body>
</html>
`;
}
