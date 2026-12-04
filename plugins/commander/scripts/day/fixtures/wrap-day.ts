/** A made-up evening: the same day closed, with a finance pack of invented figures. */
import type { DayFile, WrapItem } from "../io.ts";

import {
  calendarColours,
  DAY,
  meetings,
  NEXT_DAY,
  nextDayMeetings,
  prs,
  standup,
  travel,
} from "./shared.ts";

const item = (
  id: string,
  title: string,
  clientId: string,
  clientName: string,
  value: number,
  effortSize: number,
): WrapItem => ({ id, title, clientId, clientName, value, effortSize });

/** Twelve months that end in the fixture's month, as "YYYY-MM". */
const MONTHS = Array.from({ length: 12 }, (_, i) => {
  const month = ((i + 3) % 12) + 1;
  return `${month > 3 ? 2025 : 2026}-${String(month).padStart(2, "0")}`;
});
const PROFIT = [
  900, 1200, -400, 700, 1500, 300, -200, 1100, 1300, 600, 900, 1000,
];

/** The finance pack. Round, invented figures in an invented currency unit. */
const admin = {
  date: DAY,
  readAt: `${DAY} 17:05 UTC`,
  currency: "GBP",
  profitUnit: "£",
  tiles: [
    { k: "Bank", v: "£10,000", s: "2 accounts" },
    { k: "Equity release", v: "£4,000", s: "tax check passes" },
    { k: "March forecast", v: "£6,000", s: "80 h" },
    { k: "Open invoices", v: "£3,000", s: "2 invoices" },
    { k: "Owed to you", v: "£50", s: "1 expense" },
  ],
  movements: [
    { date: DAY, what: "Invoice paid, Acme", amount: "£2,000" },
    { date: "2026-03-11", what: "Software subscription", amount: "-£40" },
  ],
  movementsNote: "Movements in the last seven days.",
  forecast: {
    title: "March forecast",
    note: "Logged hours so far, and the estimate to the end of the month.",
    rows: [
      {
        client: "Acme",
        rate: "£75",
        loggedHours: 20,
        estimateHours: 40,
        amount: "£3,000",
        amountValue: 3000,
      },
      {
        client: "Globex",
        rate: "£75",
        loggedHours: 12,
        estimateHours: 30,
        amount: "£2,250",
        amountValue: 2250,
      },
      {
        client: "Initech",
        rate: "£75",
        loggedHours: 4,
        estimateHours: 10,
        amount: "£750",
        amountValue: 750,
      },
    ],
    totalValue: 6000,
  },
  bank: {
    total: "£10,000",
    totalValue: 10000,
    accounts: [
      { name: "Current account", amount: "£7,000" },
      { name: "Tax reserve", amount: "£3,000" },
    ],
  },
  equity: {
    today: "£4,000",
    todayValue: 4000,
    cash: 10000,
    nextTaxDue: "2026-10-01",
    nextTaxAmount: 3000,
    cashAfterTax: 7000,
    checkPassed: true,
    note: "Cash covers the next tax payment.",
    rows: [
      { label: "Cash", amount: "£10,000" },
      { label: "Tax reserve", amount: "-£3,000" },
      { label: "Buffer", amount: "-£3,000" },
      { label: "Can be released", amount: "£4,000" },
    ],
  },
  profitByMonth: MONTHS.map((month, i) => ({ month, amount: PROFIT[i]! })),
  profitNote: "Profit by month, last twelve months.",
  bankByMonth: MONTHS.map((month, i) => ({
    month,
    amount: PROFIT[i]!,
    balance: 6000 + i * 350,
    asAt: `${month}-28`,
  })),
  hoursByMonth: MONTHS.slice(-4).flatMap((month, i) => [
    { month, client: "Acme", hours: 40 + i * 2, amount: 3000, currency: "GBP" },
    { month, client: "Globex", hours: 30 - i, amount: 2250, currency: "GBP" },
    { month, client: "Initech", hours: 10, amount: 750, currency: "GBP" },
  ]),
  waterfalls: [
    {
      title: "Cash after reserves",
      unit: "£",
      steps: [
        { label: "Cash", value: 10000, kind: "total" },
        { label: "Tax", value: -3000, kind: "delta" },
        { label: "Buffer", value: -3000, kind: "delta" },
        { label: "Free", value: 4000, kind: "total" },
      ],
    },
  ],
};

export const wrapDay: DayFile = {
  date: DAY,
  standup,
  wrap: {
    generatedAt: `${DAY} 17:10 UTC`,
    summary:
      "Five tasks closed for 13 value points, with 3.5 hours of meetings. The cost summary went to the Acme sponsor and the audit log filter is fixed. Two tasks moved to Friday.",
    done: [
      item("t1", "Send the cost summary to the sponsor", "acme", "Acme", 4, 1),
      item("t2", "Review the export pull requests", "acme", "Acme", 3, 1),
      item("t3", "Fix the audit log filter", "globex", "Globex", 3, 2),
      item("t7", "Answer the access request", "globex", "Globex", 2, 1),
      item("t8", "Add the totals row", "initech", "Initech", 1, 1),
    ],
    moved: [
      {
        ...item("t5", "Write the migration guide", "globex", "Globex", 3, 4),
        from: DAY,
        to: NEXT_DAY,
      },
      {
        ...item("t6", "Tidy the old feature flags", "acme", "Acme", 1, 3),
        from: DAY,
        to: NEXT_DAY,
      },
    ],
    held: [
      {
        ...item("t9", "Upgrade the build image", "acme", "Acme", 2, 2),
        claimedBy: "Acme session",
      },
    ],
    row: {
      date: DAY,
      weekday: 4,
      done: 5,
      valuePoints: 13,
      effortSum: 6,
      hours: 7.5,
      meetingHours: 3.5,
    },
    meetings,
    nextDay: { date: NEXT_DAY, meetings: nextDayMeetings },
    calendarColours,
    prs,
    promiseKept: {
      answer: "Yes",
      evidence: "The cost summary was sent and the filter fix merged.",
    },
    travel,
    waiting: [
      {
        title: "Choose the report format, table or chart",
        clientIds: ["initech"],
        since: "2026-03-11",
        raisedBy: ["Initech session"],
        blocking: false,
        ids: ["w2"],
      },
    ],
    waitingDone: [
      { title: "Approve the cache change for production", clientId: "acme" },
    ],
    admin,
    warnings: [],
    notes: [
      "Acme took more of the day than planned, because of the cost walkthrough.",
    ],
    tomorrow: [
      "Start with the migration guide. It needs a quiet morning.",
      "Read the supplier's offer before the call at one.",
    ],
  },
};
