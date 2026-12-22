/** The top of a day page: a small label, the day, a summary line and rows of number tiles. */
import type { DayFile } from "../io.ts";

import { esc } from "../html.ts";
import { isHeld, longDate, shortDate } from "../model.ts";
import { css } from "./css.ts";
import { rows } from "./loose.ts";

export interface Tile {
  k: string;
  v: string;
  s?: string;
}

/** What the top of a page says. The page's title and header use it too. */
export interface Header {
  /** The browser tab's title. */
  title: string;
  eyebrow: string;
  heading: string;
  lede: string;
  /** The rows of tiles, top to bottom. A row with no tiles is left out. */
  tiles: Tile[][];
}

const tile = (t: Tile) =>
  `<div class="tile"><div class="k">${esc(t.k)}</div><div class="v">${esc(t.v)}</div><div class="s">${esc(t.s ?? "")}</div></div>`;

/** One row of tiles under its own rule. Every tile in it has the same width. */
const tileRow = (row: Tile[]) =>
  `<div class="tiles" style="--cols:${row.length}">${row.map(tile).join("")}</div>`;

/**
 * The top of a page.
 * @param header What it says.
 * @returns The header's markup.
 */
export const hero = (header: Header) => `<header class="hero">
  <div class="wrap">
    <span class="eyebrow">${esc(header.eyebrow)}</span>
    <h1>${esc(header.heading)}</h1>
    <p class="lead">${esc(header.lede)}</p>
    ${header.tiles
      .filter((row) => row.length)
      .map(tileRow)
      .join("\n    ")}
  </div>
</header>`;

const VERDICT: Record<string, { word: string; cls: string }> = {
  overloaded: { word: "Overloaded", cls: "held" },
  full: { word: "Full", cls: "moved" },
  room: { word: "Room", cls: "done" },
  unknown: { word: "Unknown", cls: "" },
};

/**
 * The top of the morning brief: how loaded the day is, in one row of tiles.
 * @param day A day that has a brief.
 * @returns What the top of the page says.
 */
export function briefHeader(day: DayFile): Header {
  const brief = day.brief!;
  const verdict = VERDICT[brief.load.verdict]!;
  const keep = brief.planned.filter((p) => !p.moveTo && !isHeld(p));
  const moves = brief.planned.filter((p) => p.moveTo);
  const keyDates = brief.planned.filter((p) => p.urgency === "now");
  const budget = brief.load.budget;
  return {
    title: `Morning brief, ${shortDate(day.date)}`,
    eyebrow: "Morning brief",
    heading: longDate(day.date),
    lede: [brief.daysOff, brief.summary || brief.load.reason]
      .filter(Boolean)
      .join(" "),
    tiles: [
      [
        {
          k: "Today is",
          v: verdict.word,
          s:
            brief.load.ratio === null
              ? budget
                ? "no hours left today"
                : "no usual day yet"
              : `${Math.round(brief.load.ratio * 100)}% of ${budget ? "the hours left" : "a usual day"}`,
        },
        {
          k: budget ? "Planned work" : "Planned effort",
          v: budget ? `${budget.planned} h` : String(brief.load.planned),
          s: budget
            ? `${budget.capacity} h left for today`
            : brief.load.capacity === null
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
  };
}

/**
 * The top of the evening report: a row of work tiles, and a row of money
 * tiles when the Admin session sent any.
 * @param day A day that has a wrap.
 * @returns What the top of the page says.
 */
export function eveningHeader(day: DayFile): Header {
  const wrap = day.wrap!;
  // Clients can have different days off, so the moves can go to more than one day.
  const movedTo = [...new Set(wrap.moved.map((m) => m.to))].sort();
  const adminTiles = rows(wrap.admin?.tiles).map((t) => ({
    k: String(t.k ?? ""),
    v: String(t.v ?? ""),
    s: String(t.s ?? ""),
  }));
  return {
    title: `Evening report, ${shortDate(day.date)}`,
    eyebrow: "Evening report",
    heading: longDate(day.date),
    lede:
      wrap.summary ||
      `${wrap.done.length} tasks done over ${new Set(wrap.done.map((d) => d.clientId)).size} clients, worth ${wrap.row.valuePoints} value points.${wrap.answered ? ` ${wrap.answered} ${wrap.answered === 1 ? "question" : "questions"} answered.` : ""}`,
    tiles: [
      [
        {
          k: "Tasks done",
          v: String(wrap.done.length),
          s: `effort ${wrap.row.effortSum}${wrap.answered ? `, ${wrap.answered} answered` : ""}`,
        },
        {
          k: movedTo.length
            ? `Moved to ${shortDate(movedTo[0]!)}${movedTo.length > 1 ? " or later" : ""}`
            : "Moved",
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
  };
}

/** The hero and its rows of tiles. */
export const heroStyles = css`
  .hero {
    position: relative;
    padding: 72px 0 64px;
    border-bottom: 1px solid var(--line);
    background-color: var(--surface);
    background-image:
      linear-gradient(var(--grid) 1px, transparent 1px),
      linear-gradient(90deg, var(--grid) 1px, transparent 1px);
    background-size: 86px 86px;
  }
  .hero p.lead {
    color: var(--ink-2);
    max-width: 60ch;
    font-size: 18px;
    margin: 0;
  }
  /* A row of tiles. --cols is the number of tiles in the row, so the row fills
   the width. The label, number and note of every tile share three grid rows,
   so the numbers stay level when one label takes two lines. */
  .tiles {
    display: grid;
    grid-template-columns: repeat(var(--cols, auto-fit), minmax(140px, 1fr));
    gap: 0;
    margin-top: 48px;
    border-top: 1px solid var(--line-strong);
  }
  .tiles + .tiles {
    margin-top: 30px;
  }
  .tile {
    padding: 22px 20px 6px 0;
    position: relative;
    display: grid;
    grid-row: span 3;
    grid-template-rows: subgrid;
  }
  .tile::before {
    content: "";
    position: absolute;
    top: -5px;
    left: 0;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--accent);
  }
  .tile .k {
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .tile .v {
    font-size: 34px;
    font-weight: 600;
    color: var(--ink);
    margin-top: 6px;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
  }
  .tile .s {
    font-size: 14px;
    color: var(--ink-2);
  }
  /* On a narrow screen a row wraps inside itself. */
  @media (max-width: 900px) {
    .tiles {
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      row-gap: 14px;
    }
  }
  @media (max-width: 560px) {
    .tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 560px) {
    .hero {
      padding: 48px 0;
    }
  }
`;
