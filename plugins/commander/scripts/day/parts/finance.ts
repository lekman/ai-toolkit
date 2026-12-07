/**
 * The Finance tab of the evening report, from the Admin session's finance
 * pack. Amounts are shown as Admin wrote them. The pack has no fixed shape,
 * so each section reads what it needs and gives no markup when it is missing.
 */
import type { DayFile, WrapData } from "../io.ts";

import { money, stackedBars, waterfall } from "../charts.ts";
import { esc } from "../html.ts";
import { longDate } from "../model.ts";
import { css } from "./css.ts";
import { type AdminRow, rows } from "./loose.ts";
import { section } from "./section.ts";

type Admin = NonNullable<WrapData["admin"]>;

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

/** The money that moved on the day. */
function movedOf(admin: Admin): string {
  const movements = rows(admin.movements);
  return section(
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
  );
}

/** The month's earnings forecast: a chart of hours and a table per client. */
function forecastOf(admin: Admin): string {
  const forecast = admin.forecast as
    { rows?: unknown; note?: unknown; title?: unknown } | undefined;
  if (!forecast) return "";
  return section(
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
  );
}

/** The bank balances and the equity that can be released, as two cards. */
function cashOf(admin: Admin): string {
  const bank = admin.bank as
    { total?: unknown; accounts?: unknown } | undefined;
  const equity = admin.equity as
    { today?: unknown; rows?: unknown; note?: unknown } | undefined;
  if (!bank && !(equity && rows(equity.rows).length)) return "";
  return section(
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
  );
}

/** A warning when a full release leaves too little cash for the next tax payment. */
function taxCheckOf(admin: Admin): string {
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
  return warning
    ? section(
        "finance",
        "Equity",
        "Cash check to the next tax payment",
        "",
        warning,
      )
    : "";
}

/** The bank balance at the end of each month, as bars. */
function bankHistoryOf(admin: Admin): string {
  const bankHistory = months(admin.bankByMonth);
  return bankHistory.length
    ? section(
        "finance",
        "History",
        "Bank balance by month",
        String(admin.bankNote ?? ""),
        profitChart(
          bankHistory,
          String(admin.profitUnit ?? ""),
          "Bank balance by month",
        ),
      )
    : "";
}

/** The hours per client per month, as a table. */
function hoursOf(admin: Admin): string {
  const hours = hoursTable(rows(admin.hoursByMonth));
  return hours
    ? section("finance", "History", "Hours per client per month", "", hours)
    : "";
}

/** The profit of each month, as bars around a zero line. */
function profitOf(admin: Admin): string {
  const profit = months(admin.profitByMonth);
  return profit.length
    ? section(
        "finance",
        "Profit",
        "Profit per month",
        String(admin.profitNote ?? ""),
        profitChart(profit, String(admin.profitUnit ?? "")),
      )
    : "";
}

/** One section per waterfall chart in the pack. */
function waterfallsOf(admin: Admin): string[] {
  const out: string[] = [];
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

/** A section of the Finance tab from a day, or no markup when the day has no finance pack. */
const from =
  (part: (admin: Admin) => string) =>
  (day: DayFile): string =>
    day.wrap?.admin ? part(day.wrap.admin) : "";

/** The money that moved on the day. */
export const movedSection = from(movedOf);
/** The month's earnings forecast: a chart of hours and a table per client. */
export const forecastSection = from(forecastOf);
/** The bank balances and the equity that can be released, as two cards. */
export const cashSection = from(cashOf);
/** A warning when a full release leaves too little cash for the next tax payment. */
export const taxCheckSection = from(taxCheckOf);
/** The bank balance at the end of each month, as bars. */
export const bankHistorySection = from(bankHistoryOf);
/** The hours per client per month, as a table. */
export const hoursSection = from(hoursOf);
/** The profit of each month, as bars around a zero line. */
export const profitSection = from(profitOf);

/**
 * One section per waterfall chart in the pack.
 * @param day A day that has a wrap.
 * @returns The sections' markup, in the pack's order.
 */
export const waterfallSections = (day: DayFile): string[] =>
  day.wrap?.admin ? waterfallsOf(day.wrap.admin) : [];

/**
 * Every section of the Finance tab, in order.
 * @param day A day that has a wrap.
 * @returns The sections' markup. One section that says so when no finance pack was found.
 */
export function financeSections(day: DayFile): string[] {
  const admin = day.wrap!.admin;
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
  return [
    movedOf(admin),
    forecastOf(admin),
    cashOf(admin),
    taxCheckOf(admin),
    bankHistoryOf(admin),
    hoursOf(admin),
    profitOf(admin),
    ...waterfallsOf(admin),
  ].filter(Boolean);
}

/** The charts and their legend. Colours come from the design values through classes. */
export const financeStyles = css`
  .chart svg {
    width: 100%;
    height: auto;
  }
  .chart text {
    font-family: var(--font-mono);
    font-size: 11px;
    fill: var(--ink-3);
  }
  .chart .pos {
    fill: var(--ok);
  }
  .chart .neg {
    fill: var(--bad);
  }
  .chart .axis {
    stroke: var(--line-strong);
    stroke-width: 1;
  }
  .chart {
    margin: 8px 0 28px;
  }
  .chart svg {
    display: block;
  }
  .chart text.value {
    fill: var(--ink);
    font-size: 13px;
  }
  .chart .total {
    fill: var(--ink-2);
    opacity: 0.6;
  }
  .chart .first {
    fill: var(--accent);
  }
  .chart .second {
    fill: #5a2a2e;
  }
  .chart .link {
    stroke: var(--ink-3);
    stroke-dasharray: 3 3;
  }
  .legend {
    display: flex;
    gap: 22px;
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-3);
    margin-top: 10px;
  }
  .legend i {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 8px;
  }
  .legend i.first {
    background: var(--accent);
  }
  .legend i.second {
    background: #5a2a2e;
  }
`;
