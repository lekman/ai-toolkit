/**
 * The day pages: the morning brief and the evening report, as one HTML file
 * each, from a fixed template. Every value is escaped, so a task title or a
 * note cannot add markup. The styles are in page.css beside this file, and
 * the parts of a page are in parts/.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { DayFile, WrapData } from "./io.ts";
import type { Standup } from "./model.ts";
import type { TripWeather } from "./weather.ts";

import { clashes } from "./agenda.ts";
import { money, stackedBars, waterfall } from "./charts.ts";
import { esc } from "./html.ts";
import { addDays, longDate, shortDate } from "./model.ts";
import { clientName } from "./parts/brief-data.ts";
import { decideSection, waitingSection } from "./parts/decide.ts";
import { doneSection, wrapClients } from "./parts/done.ts";
import { briefHeader, eveningHeader, type Header, hero } from "./parts/hero.ts";
import { type AdminRow, rows } from "./parts/loose.ts";
import { effortSection, orderSection, proposedSection } from "./parts/order.ts";
import { notes, section } from "./parts/section.ts";
import {
  BRIEF_TABS,
  EVENING_TABS,
  type Tab,
  tabBar,
  type TabDef,
  tabScript,
} from "./parts/tabs.ts";
import { agenda } from "./render-agenda.ts";
import { briefPrs, eveningPrs, prPointer } from "./render-prs.ts";

export { esc };
export type { Tab };

const CSS = readFileSync(join(import.meta.dir, "page.css"), "utf8");

/** What a page shows in its fixed header. */
export interface Look {
  /** The name beside the logo. */
  brand: string;
  /** True when img/logo.png sits beside the page. */
  logo: boolean;
}

function page(input: {
  /** What the top of the page says. */
  header: Header;
  sections: string[];
  footer: string;
  look: Look;
  /** The page's tabs. The first shows when the address names none. */
  tabs: readonly TabDef[];
}): string {
  const { header } = input;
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
<title>${esc(header.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<script>document.documentElement.classList.add("js")</script>
<style>${CSS}</style>
</head>
<body>
<nav class="top"><div class="wrap"><a class="home" href="#">${
    input.look.logo ? `<img src="img/logo.png" alt="">` : ""
  }<span class="name">${esc(input.look.brand)}</span></a><span class="stamp">${esc(header.eyebrow)}</span></div></nav>
${hero(header)}
${tabBar(input.tabs)}
<main>
${input.tabs.map((tab) => sections.filter((html) => html.startsWith(`<section data-tab="${tab.id}"`)).join("\n")).join("\n")}
</main>
<footer><div class="wrap">${esc(input.footer)}</div></footer>
${tabScript(input.tabs)}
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

/** The morning page for a day that has a brief. */
export function renderBrief(day: DayFile, look: Look): string {
  const brief = day.brief!;
  const keyDates = brief.planned.filter((p) => p.urgency === "now");
  const clash = clashes(brief.meetings);

  return page({
    header: briefHeader(day),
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
      decideSection(day),
      orderSection(day),
      proposedSection(day),
      effortSection(day),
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
  const value = [...wrapClients(wrap)].map(([id, name]) => ({
    name,
    points: wrap.done
      .filter((d) => d.clientId === id)
      .reduce((sum, d) => sum + d.value, 0),
  }));
  value.sort((a, b) => b.points - a.points);
  const maxValue = Math.max(1, ...value.map((v) => v.points));

  const promises = day.standup?.promises ?? [];
  const doneIds = new Set(wrap.done.map((d) => d.id));

  return page({
    header: eveningHeader(day),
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
      waitingSection(day),
      doneSection(day),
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
