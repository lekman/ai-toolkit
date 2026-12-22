/**
 * The contract of a day file: what ~/.claude/commander/days/<date>.json
 * holds. The brief and wrap pages are drawn from it, and it is the only thing
 * another tool may depend on. day.schema.json is this contract as a JSON
 * Schema, made by packages/day-report.
 *
 * The version goes up by one when a field is removed, renamed or changes its
 * meaning. A new optional field does not change it. A file with no version
 * is version 1.
 *
 * The parts in PRIVATE_PARTS hold money or lead to it. A reader that is not
 * allowed money gets the file from withoutPrivate().
 */
import type {
  CapacityRow,
  Load,
  Meeting,
  Planned,
  Standup,
  Usual,
} from "./model.ts";
import type { PrData } from "./prs.ts";
import type { Ask, Cluster, Decided, Held } from "./waiting.ts";
import type { TripWeather } from "./weather.ts";

/** The version of the contract that this code writes. */
export const CONTRACT_VERSION = 1;

/**
 * The parts of a day file that a reader without the right to money does not
 * get, as paths from its root. The account actions and the finance pack come
 * from the Admin session. The wrap's summary names the money in short when
 * Admin sent it. The links lead to the archived pages, which show it all.
 */
export const PRIVATE_PARTS = [
  "brief.adminActions",
  "wrap.admin",
  "wrap.summary",
  "links",
] as const;

/** One thing to act on in the accounts, such as an overdue invoice to chase. */
export interface AdminAction {
  what: string;
  action: string;
}

export interface BriefData {
  generatedAt: string;
  /** Asks the brief settled by their evidence before it listed what waits, with the note it wrote on each. */
  asksClosed?: { id: string; title: string; clientId: string; note: string }[];
  /** What waited on the operator when the day's first brief ran, one row per ask. */
  waiting?: Cluster[];
  /** Asks the page leaves out: their client is off today, or they are planned for a later day. One entry per client. */
  waitingHeld?: Held[];
  /** The same asks and those added since, each open or decided, as last read. */
  asks?: Ask[];
  /** The tasks of the order that are done, dropped or moved, by id, as last read. */
  order?: Record<string, Decided>;
  /** When `asks` and `order` were last read, as "HH:MM UTC". */
  asksAt?: string;
  load: Load;
  usual: Usual | null;
  planned: Planned[];
  clients: {
    clientId: string;
    name: string;
    items: number;
    effort: number;
    hours: number | null;
  }[];
  meetings: Meeting[];
  meetingHours: number;
  /** A colour for each calendar name in the agenda. */
  calendarColours?: Record<string, string>;
  /** The operator's pull requests, as GitHub had them when the brief ran. */
  prs?: PrData;
  /** Trips in the next four weeks, with weather. */
  travel?: TripWeather[];
  /** Private. What the operator must act on in the accounts, one line each. No figures beyond these. */
  adminActions?: AdminAction[];
  /** Past working days a catch-up wrap closed before this brief. */
  caughtUp: string[];
  /** "Day off, back 6 Jan" on a day off, else the next block, as "Off 21 Dec to 5 Jan, back 6 Jan". */
  daysOff?: string;
  /** What the scripts could not read, each in one line. */
  warnings: string[];
  /** Private. Written by the model: one paragraph that sums up the day, with the money in short. */
  summary?: string;
  /** Written by the model: what the numbers do not say. */
  notes: string[];
}

export interface WrapItem {
  id: string;
  title: string;
  clientId: string;
  clientName: string;
  value: number;
  effortSize: number;
}

export interface WrapData {
  generatedAt: string;
  /** What waits on the operator, one row per ask. */
  waiting?: Cluster[];
  /** Asks the page leaves out: their client is off on the next working day, or they are planned for after it. One entry per client. */
  waitingHeld?: Held[];
  /** Asks that waited on the operator and were done today. */
  waitingDone?: { title: string; clientId: string }[];
  /** Asks the wrap closed by itself, with the note it wrote on each. */
  asksClosed?: { id: string; title: string; clientId: string; note: string }[];
  /** Work done today. A question to the operator that was answered is counted in `answered`, never here. */
  done: WrapItem[];
  /** Questions to the operator answered today, one for each ask. They give no value points or XP. */
  answered?: number;
  moved: (WrapItem & { from: string | null; to: string })[];
  /** Open items another session holds, which the wrap left alone. */
  held: (WrapItem & { claimedBy: string })[];
  row: CapacityRow;
  meetings: Meeting[];
  /** The next working day's meetings, shown beside today's. */
  nextDay?: { date: string; meetings: Meeting[] };
  /** A colour for each calendar name in the agenda. */
  calendarColours?: Record<string, string>;
  /** The operator's pull requests, as GitHub had them when the wrap ran. */
  prs?: PrData;
  promiseKept: Standup["promiseKept"] | null;
  /** Trips in the next four weeks, with weather. */
  travel?: TripWeather[];
  /** Private. Admin's finance pack as it came, or null when none was found. */
  admin: Record<string, unknown> | null;
  warnings: string[];
  /** Private. Written by the model: one paragraph that sums up the day, with the money in short. */
  summary?: string;
  /** Written by the model. */
  notes: string[];
  /** Written by the model: what to prepare for the next working day. */
  tomorrow: string[];
}

export interface DayFile {
  /** The contract's version. A file written before versions has none, and is version 1. */
  version?: number;
  /**
   * The day, as YYYY-MM-DD.
   * @pattern ^\d{4}-\d{2}-\d{2}$
   */
  date: string;
  brief?: BriefData;
  wrap?: WrapData;
  standup?: Standup;
  /** When /commander:brief respond last went through the asks, as "YYYY-MM-DD HH:MM UTC". A new brief removes it. */
  respond?: {
    lastRun: string;
    /** Tasks that the evidence answered and that could not be closed. The next run tries them again. */
    failed?: string[];
  };
  /** Private. The share link of each page, by page name. The pages show the money. */
  links?: Record<string, string>;
}

/**
 * A day at the contract's current version, with the version first. A day
 * stored at another version is refused: its fields may have other names or
 * meanings, so the current version's number on it would be a false label.
 * @param day The day as read or made.
 * @returns A copy that names the current version.
 */
export function atVersion(day: DayFile): DayFile {
  const stored = day.version ?? 1;
  if (stored !== CONTRACT_VERSION)
    throw new Error(
      `the day file of ${day.date} is version ${stored}, and this code reads and writes version ${CONTRACT_VERSION}`,
    );
  const rest = { ...day };
  delete rest.version;
  return { version: CONTRACT_VERSION, ...rest };
}

/**
 * A day without its private parts, for a reader that is not allowed money.
 * The wrap's finance pack becomes null, as on a day when none was found. The
 * brief's account actions, the wrap's summary and the links are left out.
 * @param day The day as stored.
 * @returns A copy with no money in it and no link to it, at the current version.
 */
export function withoutPrivate(day: DayFile): DayFile {
  const out = atVersion(day);
  delete out.links;
  if (day.brief) {
    out.brief = { ...day.brief };
    delete out.brief.adminActions;
  }
  if (day.wrap) {
    out.wrap = { ...day.wrap, admin: null };
    delete out.wrap.summary;
  }
  return out;
}
