/**
 * The finance charts, drawn as SVG from the numbers in Admin's pack. No
 * chart is a screenshot, so nothing from an accounts screen can reach the
 * page by accident. Colours come from page.css through classes.
 */
const esc = (value: unknown) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** "−£1,234" for a unit of "£". */
export const money = (value: number, unit: string) =>
  `${value < 0 ? "−" : ""}${unit}${Math.abs(Math.round(value)).toLocaleString("en-GB")}`;

/** One bar of a waterfall: a total that starts from zero, or a change to the running sum. */
export interface Step {
  label: string;
  value: number;
  kind: "total" | "delta";
}

/** Totals and the changes between them, each bar starting where the last one ended. */
export function waterfall(
  title: string,
  steps: readonly Step[],
  unit = "",
): string {
  if (!steps.length) return "";
  const width = 1100;
  const height = 320;
  const pad = 60;
  const top = 30;
  const inner = height - top - 50;
  let run = 0;
  const bars = steps.map((step) => {
    const from = step.kind === "total" ? 0 : run;
    run = step.kind === "total" ? step.value : run + step.value;
    return { ...step, from, to: run };
  });
  const high = Math.max(0, ...bars.flatMap((b) => [b.from, b.to]));
  const low = Math.min(0, ...bars.flatMap((b) => [b.from, b.to]));
  const y = (v: number) => top + (inner * (high - v)) / (high - low || 1);
  const slot = (width - pad * 2) / bars.length;
  const out = bars.map((bar, i) => {
    const x = pad + i * slot + slot * 0.18;
    const w = slot * 0.64;
    const [y1, y2] = [y(bar.from), y(bar.to)].sort((a, b) => a - b) as [
      number,
      number,
    ];
    const cls = bar.kind === "total" ? "total" : bar.value >= 0 ? "pos" : "neg";
    const link =
      i < bars.length - 1
        ? `<line class="link" x1="${(x + w).toFixed(1)}" x2="${(x + slot).toFixed(1)}" y1="${y(bar.to).toFixed(1)}" y2="${y(bar.to).toFixed(1)}"/>`
        : "";
    return `<rect class="${cls}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(y2 - y1, 1).toFixed(1)}"/>
<text class="value" x="${(x + w / 2).toFixed(1)}" y="${(y1 - 8).toFixed(1)}" text-anchor="middle">${esc(money(bar.value, unit))}</text>
<text x="${(x + w / 2).toFixed(1)}" y="${height - 22}" text-anchor="middle">${esc(bar.label)}</text>${link}`;
  });
  return `<div class="chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}"><line class="axis" x1="${pad}" x2="${width - pad}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>${out.join("")}</svg></div>`;
}

/** One row of stacked bars: a first part, such as hours logged, and a second, such as the estimate. */
export interface Row {
  label: string;
  first: number;
  second: number;
}

/** Horizontal bars in two parts, with each row's total and a legend. */
export function stackedBars(
  title: string,
  rows: readonly Row[],
  legend: readonly [string, string],
  unit = "",
): string {
  if (!rows.length) return "";
  const width = 1100;
  const left = 190;
  const rowHeight = 44;
  const max = Math.max(1, ...rows.map((r) => r.first + r.second));
  const scale = (width - left - 120) / max;
  const out = rows.map((row, i) => {
    const yy = 10 + i * rowHeight;
    const total = row.first + row.second;
    return `<text class="value" x="0" y="${yy + 20}">${esc(row.label)}</text>
<rect class="first" x="${left}" y="${yy + 6}" width="${(row.first * scale).toFixed(1)}" height="20"/>
<rect class="second" x="${(left + row.first * scale).toFixed(1)}" y="${yy + 6}" width="${(row.second * scale).toFixed(1)}" height="20"/>
<text class="value" x="${(left + total * scale + 10).toFixed(1)}" y="${yy + 21}">${esc(`${total.toLocaleString("en-GB")}${unit}`)}</text>`;
  });
  return `<div class="chart"><svg viewBox="0 0 ${width} ${rows.length * rowHeight + 30}" role="img" aria-label="${esc(title)}">${out.join("")}</svg><div class="legend"><span><i class="first"></i>${esc(legend[0])}</span><span><i class="second"></i>${esc(legend[1])}</span></div></div>`;
}

/** The numbers of the equity check, as Admin sends them. */
export interface Equity {
  /** Cash in the bank today. */
  cash: number;
  /** What the company owes the operator: expenses and loans. */
  owed: number;
  /** Distributable reserves. This is the figure that may be released. */
  legalLimit: number;
  /** Open invoices that fall due on or before the tax date. */
  invoicesByDue: number;
  nextTaxAmount: number;
  /** The day the next corporation tax payment is due. */
  nextTaxDue?: string;
}

/**
 * The release is the legal limit. The cash check asks whether the tax on
 * its due date is still covered after paying what is owed and releasing
 * all of it, counting the invoices that fall due before then. `left` below
 * zero means it is not.
 */
export function equityCheck(equity: Equity): { steps: Step[]; left: number } {
  const then =
    equity.cash - equity.owed - equity.legalLimit + equity.invoicesByDue;
  const left = then - equity.nextTaxAmount;
  return {
    left,
    steps: [
      { label: "Cash today", value: equity.cash, kind: "total" },
      { label: "Owed to you", value: -equity.owed, kind: "delta" },
      { label: "Full release", value: -equity.legalLimit, kind: "delta" },
      {
        label: "Invoices by due date",
        value: equity.invoicesByDue,
        kind: "delta",
      },
      { label: "Cash then", value: then, kind: "total" },
      {
        label: "Tax on its due date",
        value: -equity.nextTaxAmount,
        kind: "delta",
      },
      { label: "Left", value: left, kind: "total" },
    ],
  };
}

/** The equity numbers from a pack, or null when one is missing or not a number. */
export function readEquity(value: unknown): Equity | null {
  const e = (value ?? {}) as Record<string, unknown>;
  const keys = [
    "cash",
    "owed",
    "legalLimit",
    "invoicesByDue",
    "nextTaxAmount",
  ] as const;
  if (keys.some((k) => typeof e[k] !== "number" || !Number.isFinite(e[k])))
    return null;
  return {
    cash: e.cash as number,
    owed: e.owed as number,
    legalLimit: e.legalLimit as number,
    invoicesByDue: e.invoicesByDue as number,
    nextTaxAmount: e.nextTaxAmount as number,
    ...(typeof e.nextTaxDue === "string" ? { nextTaxDue: e.nextTaxDue } : {}),
  };
}
