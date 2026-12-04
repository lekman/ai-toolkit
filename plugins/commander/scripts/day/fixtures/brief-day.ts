/** A made-up morning: an overloaded day with asks, an order and pull requests. */
import type { DayFile } from "../io.ts";

import {
  calendarColours,
  DAY,
  meetings,
  NEXT_DAY,
  planned,
  prs,
  standup,
  travel,
} from "./shared.ts";

export const briefDay: DayFile = {
  date: DAY,
  brief: {
    generatedAt: `${DAY} 07:15 UTC`,
    summary:
      "Today is overloaded. Four tasks fit, and two are proposed for Friday. The cost summary for Acme comes first, before the release review at ten.",
    load: {
      verdict: "overloaded",
      planned: 13,
      capacity: 8.5,
      ratio: 1.53,
      reason:
        "Planned effort 13 against a usual 8.5 (6 past Thursdays, 3.5 h of meetings today).",
    },
    usual: {
      basis: "weekday",
      days: 6,
      done: 5,
      valuePoints: 11,
      effortSum: 9,
      meetingHours: 2,
    },
    planned,
    clients: [
      { clientId: "acme", name: "Acme", items: 3, effort: 5, hours: 4 },
      { clientId: "globex", name: "Globex", items: 2, effort: 6, hours: 3 },
      { clientId: "initech", name: "Initech", items: 1, effort: 2, hours: 1 },
    ],
    meetings,
    meetingHours: 3.5,
    calendarColours,
    prs,
    travel,
    adminActions: [
      {
        what: "One invoice is ready to send.",
        action: "Send the March invoice",
      },
      {
        what: "An expense claim waits for a receipt.",
        action: "Add the receipt",
      },
    ],
    waiting: [
      {
        title: "Approve the cache change for production",
        clientIds: ["acme"],
        since: "2026-03-10",
        raisedBy: ["Acme session"],
        blocking: true,
        ids: ["w1"],
      },
      {
        title: "Choose the report format, table or chart",
        clientIds: ["initech"],
        since: "2026-03-11",
        raisedBy: ["Initech session"],
        blocking: false,
        ids: ["w2"],
      },
    ],
    asks: [
      {
        title: "Approve the cache change for production",
        clientIds: ["acme"],
        since: "2026-03-10",
        raisedBy: ["Acme session"],
        blocking: true,
        ids: ["w1"],
        status: "done",
        comment: "Approved for Thursday evening.",
      },
      {
        title: "Choose the report format, table or chart",
        clientIds: ["initech"],
        since: "2026-03-11",
        raisedBy: ["Initech session"],
        blocking: false,
        ids: ["w2"],
        status: "open",
      },
      {
        title:
          "Confirm who signs the Globex access request, and say whether the old request from February should be withdrawn first",
        clientIds: ["globex"],
        since: DAY,
        raisedBy: ["Globex session", "Commander"],
        blocking: true,
        ids: ["w3"],
        status: "open",
        added: true,
      },
      {
        title: "Decide whether the flag tidy-up goes ahead",
        clientIds: ["acme"],
        since: "2026-03-09",
        raisedBy: ["Acme session"],
        blocking: false,
        ids: ["w4"],
        status: "moved",
        movedTo: NEXT_DAY,
        comment: "After the release.",
      },
      {
        title: "Renew the test licence",
        clientIds: ["globex"],
        since: "2026-03-06",
        raisedBy: ["Globex session"],
        blocking: false,
        ids: ["w5"],
        status: "dropped",
        comment: "No longer needed.",
      },
    ],
    asksAt: "11:40 UTC",
    order: {
      t1: { status: "done", comment: "Sent at 09:40." },
      t4: { status: "dropped", comment: "Initech paused the report." },
      t5: {
        status: "moved",
        movedTo: NEXT_DAY,
        comment: "Needs the release first.",
      },
    },
    caughtUp: ["2026-03-11"],
    warnings: ["The Initech calendar could not be read."],
    notes: [
      "The release review and the cost walkthrough overlap at half past ten.",
    ],
  },
  standup,
};
