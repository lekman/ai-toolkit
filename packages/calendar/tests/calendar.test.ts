// Config, account and event mapping tests. HOME points at a scratch folder,
// so no test reads the config or tokens on this machine, and none calls Graph.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  accountName,
  allPages,
  AuthError,
  configPath,
  type GraphPage,
  isDate,
  loadConfig,
  pendingPath,
  tokenPath,
} from "../src/client";
import { nextDay, toEvents } from "../src/events";

let home: string;
let oldHome: string | undefined;

beforeEach(() => {
  oldHome = process.env.HOME;
  home = mkdtempSync(join(tmpdir(), "calendar-test-"));
  process.env.HOME = home;
  mkdirSync(join(home, ".claude"));
});
afterEach(() => {
  process.env.HOME = oldHome;
  rmSync(home, { recursive: true, force: true });
});

function config(data: unknown): void {
  writeFileSync(configPath(), JSON.stringify(data));
}

test("the default account keeps today's file names", () => {
  expect(configPath()).toBe(join(home, ".claude", "calendar.json"));
  expect(tokenPath()).toBe(join(home, ".claude", "calendar-token.json"));
  expect(pendingPath()).toBe(join(home, ".claude", "calendar-devicecode.json"));
});

test("a named account has its own token and pending files", () => {
  expect(tokenPath("globex")).toBe(
    join(home, ".claude", "calendar-token-globex.json"),
  );
  expect(pendingPath("globex")).toBe(
    join(home, ".claude", "calendar-devicecode-globex.json"),
  );
});

test("the account comes from --account, else CALENDAR_ACCOUNT, else none", () => {
  expect(accountName(["bun", "x.ts", "--account", "globex"], {})).toBe(
    "globex",
  );
  expect(accountName(["bun", "x.ts"], { CALENDAR_ACCOUNT: "acme" })).toBe(
    "acme",
  );
  expect(
    accountName(["bun", "x.ts", "--account", "globex"], {
      CALENDAR_ACCOUNT: "acme",
    }),
  ).toBe("globex");
  expect(accountName(["bun", "x.ts"], {})).toBeUndefined();
  expect(() => accountName(["bun", "x.ts", "--account", "../etc"], {})).toThrow(
    AuthError,
  );
});

test("--account with no name fails, and never falls back to CALENDAR_ACCOUNT", () => {
  const env = { CALENDAR_ACCOUNT: "acme" };
  expect(() => accountName(["bun", "x.ts", "--account"], env)).toThrow(
    /needs a name/,
  );
  expect(() =>
    accountName(["bun", "x.ts", "--account", "--from", "2026-12-08"], env),
  ).toThrow(/needs a name/);
  expect(() => accountName(["bun", "x.ts", "--account", ""], env)).toThrow(
    /needs a name/,
  );
});

test("isDate accepts real dates and rejects impossible ones", () => {
  expect(isDate("2026-12-08")).toBe(true);
  expect(isDate("2028-02-29")).toBe(true);
  expect(isDate("2026-02-30")).toBe(false);
  expect(isDate("2026-02-29")).toBe(false);
  expect(isDate("2026-13-01")).toBe(false);
  expect(isDate("2026-12-8")).toBe(false);
  expect(isDate("")).toBe(false);
});

test("allPages follows @odata.nextLink until the last page", async () => {
  const served: Record<string, GraphPage<string>> = {
    "/me/calendars": {
      value: ["a", "b"],
      "@odata.nextLink": "https://graph.example/page2",
    },
    "https://graph.example/page2": {
      value: ["c"],
      "@odata.nextLink": "https://graph.example/page3",
    },
    "https://graph.example/page3": { value: ["d"] },
  };
  const asked: string[] = [];
  const got = await allPages("/me/calendars", async (p) => {
    asked.push(p);
    const page = served[p];
    if (!page) throw new Error(`unexpected ${p}`);
    return page;
  });
  expect(got).toEqual(["a", "b", "c", "d"]);
  expect(asked).toEqual([
    "/me/calendars",
    "https://graph.example/page2",
    "https://graph.example/page3",
  ]);
});

test("the top level is the default account, as before", () => {
  config({
    tenant: "t-acme",
    clientId: "c-acme",
    timezone: "Europe/Stockholm",
    calendars: [{ name: "Calendar", kind: "meetings" }],
  });
  expect(loadConfig()).toEqual({
    tenant: "t-acme",
    clientId: "c-acme",
    timezone: "Europe/Stockholm",
    calendars: [{ name: "Calendar", kind: "meetings" }],
  });
});

test("a named account reads its own tenant and app, and inherits the timezone", () => {
  config({
    tenant: "t-acme",
    clientId: "c-acme",
    timezone: "Europe/Stockholm",
    calendars: [{ name: "Calendar", kind: "meetings" }],
    accounts: { globex: { tenant: "t-globex", clientId: "c-globex" } },
  });
  expect(loadConfig("globex")).toEqual({
    tenant: "t-globex",
    clientId: "c-globex",
    timezone: "Europe/Stockholm",
    calendars: [],
  });
});

test("a missing account or app fails with what to run", () => {
  config({
    tenant: "t-acme",
    clientId: "c-acme",
    accounts: { half: { tenant: "t" } },
  });
  expect(() => loadConfig("globex")).toThrow(
    /ACCOUNT=globex scripts\/setup-entra\.sh/,
  );
  expect(() => loadConfig("half")).toThrow(/no tenant or clientId/);
});

test("events are mapped to UTC with the names of the people invited, cancelled ones dropped, sorted by start", () => {
  const got = toEvents([
    {
      subject: "Review",
      start: { dateTime: "2026-12-08T13:00:00.0000000" },
      end: { dateTime: "2026-12-08T14:00:00.0000000" },
      location: { displayName: " Room 4 " },
      attendees: [
        { emailAddress: { name: " Robin Ek ", address: "robin@example.com" } },
        { emailAddress: { address: "sam@example.com" } },
        { emailAddress: { name: "   ", address: "kim@example.com" } },
        {},
      ],
    },
    {
      subject: "Gone",
      isCancelled: true,
      start: { dateTime: "2026-12-08T09:00:00.0000000" },
      end: { dateTime: "2026-12-08T10:00:00.0000000" },
    },
    {
      subject: "Offsite",
      isAllDay: true,
      start: { dateTime: "2026-12-08T00:00:00.0000000" },
      end: { dateTime: "2026-12-09T00:00:00.0000000" },
    },
    {
      subject: "  ",
      start: { dateTime: "2026-12-09T08:30:00.0000000" },
      end: { dateTime: "2026-12-09T09:00:00.0000000" },
    },
  ]);
  expect(got).toEqual([
    {
      title: "Offsite",
      start: "2026-12-08",
      end: "2026-12-09",
      allDay: true,
      location: null,
      attendees: [],
    },
    {
      title: "Review",
      start: "2026-12-08T13:00:00.000Z",
      end: "2026-12-08T14:00:00.000Z",
      allDay: false,
      location: "Room 4",
      attendees: ["Robin Ek", "sam@example.com", "kim@example.com"],
    },
    {
      title: "(no title)",
      start: "2026-12-09T08:30:00.000Z",
      end: "2026-12-09T09:00:00.000Z",
      allDay: false,
      location: null,
      attendees: [],
    },
  ]);
});

test("meetings the owner declined are left out, others kept", () => {
  const at = (h: string) => ({ dateTime: `2026-12-08T${h}:00:00.0000000` });
  const got = toEvents([
    {
      subject: "Declined",
      responseStatus: { response: "declined" },
      start: at("09"),
      end: at("10"),
    },
    {
      subject: "Accepted",
      responseStatus: { response: "accepted" },
      start: at("11"),
      end: at("12"),
    },
    {
      subject: "Organised",
      responseStatus: { response: "organizer" },
      start: at("13"),
      end: at("14"),
    },
  ]);
  expect(got.map((e) => e.title)).toEqual(["Accepted", "Organised"]);
});

test("nextDay crosses a month and a year", () => {
  expect(nextDay("2026-11-30")).toBe("2026-12-01");
  expect(nextDay("2026-12-31")).toBe("2027-01-01");
});
