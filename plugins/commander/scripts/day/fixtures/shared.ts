/**
 * Made-up data that the brief day and the wrap day share. Every client,
 * person, pull request and figure here is invented. The repository is public,
 * so nothing real may be added to these files.
 */
import type { Meeting, Planned, Standup } from "../model.ts";
import type { PrData } from "../prs.ts";
import type { TripWeather } from "../weather.ts";

/** The day both fixtures describe, a Thursday. */
export const DAY = "2026-03-12";
/** The working day after it. */
export const NEXT_DAY = "2026-03-13";

export const look = { brand: "Example Ltd", logo: false };

export const calendarColours = {
  Acme: "#ff4d4d",
  Globex: "#4d9bff",
  Initech: "#8bd17c",
};

export const meetings: Meeting[] = [
  {
    start: "09:00",
    end: "09:30",
    title: "Stand-up",
    calendar: "Acme",
    hours: 0.5,
  },
  {
    start: "10:00",
    end: "11:00",
    title: "Release review",
    calendar: "Globex",
    hours: 1,
  },
  {
    start: "10:30",
    end: "11:30",
    title: "Cost walkthrough",
    calendar: "Acme",
    hours: 1,
  },
  {
    start: "14:00",
    end: "15:00",
    title: "Design session",
    calendar: "Initech",
    hours: 1,
  },
  {
    start: null,
    end: null,
    title: "Quarter planning week",
    calendar: "Globex",
    hours: 0,
  },
];

export const nextDayMeetings: Meeting[] = [
  {
    start: "09:00",
    end: "09:30",
    title: "Stand-up",
    calendar: "Acme",
    hours: 0.5,
  },
  {
    start: "13:00",
    end: "14:30",
    title: "Supplier call",
    calendar: "Initech",
    hours: 1.5,
  },
];

const pr = (
  repo: string,
  number: number,
  title: string,
  client: string,
  state: Partial<PrData["open"][number]> = {},
): PrData["open"][number] => ({
  repo,
  number,
  title,
  url: `https://github.com/${repo}/pull/${number}`,
  client,
  createdAt: "2026-03-10T08:00:00Z",
  draft: false,
  review: "REVIEW_REQUIRED",
  merge: "CLEAN",
  failing: false,
  pending: false,
  reviewers: [],
  base: "main",
  head: `feat/change-${number}`,
  ...state,
});

export const prs: PrData = {
  open: [
    pr("acme/app", 41, "Add the export button", "Acme", { review: "APPROVED" }),
    pr("acme/app", 42, "Export as a spreadsheet", "Acme", {
      base: "feat/change-41",
      pending: true,
    }),
    pr("acme/app", 43, "Export as a PDF", "Acme", {
      base: "feat/change-42",
      review: "APPROVED",
    }),
    pr("acme/infra", 7, "Lower the cache cost", "Acme", { failing: true }),
    pr("globex/portal", 118, "Show the audit log", "Globex", { draft: true }),
    pr("globex/portal", 119, "Filter the audit log by user", "Globex", {
      review: "CHANGES_REQUESTED",
      reviewers: ["sam-reviewer"],
    }),
    pr("initech/reports", 5, "Weekly report layout", "Initech", {
      merge: "DIRTY",
    }),
  ],
  asked: [
    {
      repo: "acme/app",
      number: 39,
      title: "Rename the settings page",
      url: "https://github.com/acme/app/pull/39",
      client: "Acme",
      author: "alex-dev",
    },
    {
      repo: "globex/portal",
      number: 120,
      title: "Update the sign-in copy",
      url: "https://github.com/globex/portal/pull/120",
      client: "Globex",
      author: "kim-dev",
    },
  ],
  merged: [
    {
      repo: "acme/app",
      number: 40,
      title: "Fix the date on the invoice page",
      url: "https://github.com/acme/app/pull/40",
      client: "Acme",
    },
    {
      repo: "initech/reports",
      number: 4,
      title: "Add the totals row",
      url: "https://github.com/initech/reports/pull/4",
      client: "Initech",
    },
  ],
  clientOrder: ["Acme", "Globex", "Initech"],
};

export const travel: TripWeather[] = [
  {
    name: "Workshop in Springfield",
    from: "2026-03-23",
    to: "2026-03-25",
    latitude: 0,
    longitude: 0,
    details: [
      { label: "Travel", text: "Train on Monday morning" },
      { label: "Stay", text: "Two nights near the office" },
    ],
    weather: "Mild and dry, 9 to 14 degrees.",
  },
];

const task = (
  position: number,
  id: string,
  title: string,
  clientId: string,
  value: number,
  effortSize: number,
  moveTo: string | null,
  why: string,
): Planned => ({
  id,
  title,
  clientId,
  state: "todo",
  businessValue: (["low", "medium", "high", "veryHigh"] as const)[value - 1],
  effort: (["XS", "S", "M", "L", "XL"] as const)[effortSize - 1],
  priority: "normal",
  scheduledFor: DAY,
  value,
  effortSize,
  ratio: value / effortSize,
  base: "normal",
  sized: true,
  position,
  moveTo,
  why,
});

export const planned: Planned[] = [
  task(
    1,
    "t1",
    "Send the cost summary to the sponsor",
    "acme",
    4,
    1,
    null,
    "Quick and valuable.",
  ),
  task(
    2,
    "t2",
    "Review the export pull requests",
    "acme",
    3,
    1,
    null,
    "Quick and valuable.",
  ),
  task(
    3,
    "t3",
    "Fix the audit log filter",
    "globex",
    3,
    2,
    null,
    "Valuable, small.",
  ),
  task(
    4,
    "t4",
    "Draft the weekly report layout",
    "initech",
    2,
    2,
    null,
    "Fits today.",
  ),
  task(
    5,
    "t5",
    "Write the migration guide",
    "globex",
    3,
    4,
    NEXT_DAY,
    "Large. It does not fit today.",
  ),
  task(
    6,
    "t6",
    "Tidy the old feature flags",
    "acme",
    1,
    3,
    NEXT_DAY,
    "Low value for its size.",
  ),
];

export const standup: Standup = {
  yesterdaysGood: "Closed the cache cost review with the Acme team.",
  intention: "I will send the cost summary before the release review.",
  virtue: "wisdom",
  promiseKept: {
    answer: "Yes",
    evidence: "The export button change merged yesterday.",
  },
  impediment:
    "The Globex test environment is slow. I will ask for a second one.",
  coordination: "Alex reviews the export work with me at ten.",
  promises: [
    { text: "Send the cost summary to the sponsor.", taskId: "t1" },
    { text: "Fix the audit log filter.", taskId: "t3" },
  ],
  confirmed: true,
};

const CLIENT_NAMES: Record<string, string> = {
  acme: "Acme",
  globex: "Globex",
  initech: "Initech",
};
const CLIENT_HOURS: Record<string, number> = { acme: 4, globex: 3, initech: 1 };

/**
 * The per-client totals of the tasks kept today, as the brief stores them.
 * A task proposed for another day does not count.
 * @param tasks The day's order.
 * @returns One row per client that keeps a task, in first-seen order.
 */
export function clientsOf(tasks: Planned[]) {
  const rows = new Map<
    string,
    {
      clientId: string;
      name: string;
      items: number;
      effort: number;
      hours: number | null;
    }
  >();
  for (const t of tasks.filter((t) => !t.moveTo)) {
    const row = rows.get(t.clientId) ?? {
      clientId: t.clientId,
      name: CLIENT_NAMES[t.clientId] ?? t.clientId,
      items: 0,
      effort: 0,
      hours: CLIENT_HOURS[t.clientId] ?? null,
    };
    row.items += 1;
    row.effort += t.effortSize;
    rows.set(t.clientId, row);
  }
  return [...rows.values()];
}
