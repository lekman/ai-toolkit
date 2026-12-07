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
 * The parts in PRIVATE_PARTS hold money. A reader that is not allowed money
 * gets the file from withoutPrivate().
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
import type { Ask, Cluster, Decided } from "./waiting.ts";
import type { TripWeather } from "./weather.ts";

/** The version of the contract that this code writes. */
export const CONTRACT_VERSION = 1;

/**
 * The parts of a day file that hold money, as paths from its root. Both come
 * from the Admin session's finance pack.
 */
export const PRIVATE_PARTS = ["brief.adminActions", "wrap.admin"] as const;

/** One thing to act on in the accounts, such as an overdue invoice to chase. */
export interface AdminAction {
  what: string;
  action: string;
}

export interface BriefData {
  generatedAt: string;
  /** What waited on the operator when the day's first brief ran, one row per ask. */
  waiting?: Cluster[];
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
  /** What the scripts could not read, each in one line. */
  warnings: string[];
  /** Written by the model: one paragraph that sums up the day, for the top of the page. */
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
  /** Asks that waited on the operator and were done today. */
  waitingDone?: { title: string; clientId: string }[];
  done: WrapItem[];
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
  /** Written by the model: one paragraph that sums up the day, for the top of the page. */
  summary?: string;
  /** Written by the model. */
  notes: string[];
  /** Written by the model: what to prepare for the next working day. */
  tomorrow: string[];
}

export interface DayFile {
  /** The contract's version. A file written before versions has none, and is version 1. */
  version?: number;
  date: string;
  brief?: BriefData;
  wrap?: WrapData;
  standup?: Standup;
  /** The share link of each page, by page name. */
  links?: Record<string, string>;
}

/**
 * A day at the contract's current version, with the version first.
 * @param day The day as read or made.
 * @returns A copy that names the current version.
 */
export function atVersion(day: DayFile): DayFile {
  const rest = { ...day };
  delete rest.version;
  return { version: CONTRACT_VERSION, ...rest };
}

/**
 * A day without its private parts, for a reader that is not allowed money.
 * The wrap's finance pack becomes null, as on a day when none was found, and
 * the brief's account actions are left out.
 * @param day The day as stored.
 * @returns A copy with no money in it, at the current version.
 */
export function withoutPrivate(day: DayFile): DayFile {
  const out = atVersion(day);
  if (day.brief) {
    out.brief = { ...day.brief };
    delete out.brief.adminActions;
  }
  if (day.wrap) out.wrap = { ...day.wrap, admin: null };
  return out;
}
