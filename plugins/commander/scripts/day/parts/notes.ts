/** The sections of a day page that are mostly words: notes, key dates, account actions and the stand-up. */
import type { DayFile } from "../io.ts";
import type { Standup } from "../model.ts";

import { clashes } from "../agenda.ts";
import { esc } from "../html.ts";
import { longDate } from "../model.ts";
import { prPointer } from "../render-prs.ts";
import { clientName } from "./brief-data.ts";
import { css } from "./css.ts";
import { notes, section } from "./section.ts";

/**
 * The brief's notes: what the model wrote, what a catch-up wrap closed,
 * meetings that clash, what could not be read, and a pointer to the pull
 * requests.
 * @param day A day that has a brief.
 * @returns The section's markup, or an empty string when there is nothing to say.
 */
export function beforeStartSection(day: DayFile): string {
  const brief = day.brief!;
  const clash = clashes(brief.meetings);
  return brief.warnings.length ||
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
              (d) => `A catch-up wrap closed ${longDate(d)} before this brief.`,
            ),
          ) +
          notes(clash, "note warn") +
          notes(brief.warnings, "note warn") +
          (brief.prs
            ? `<p class="note">Pull requests: ${esc(prPointer(brief.prs))}. <a href="#prs">Open the Pull requests tab</a>.</p>`
            : ""),
      )
    : "";
}

/**
 * The tasks due within two working days.
 * @param day A day that has a brief.
 * @returns The section's markup, or an empty string when none is due.
 */
export function keyDatesSection(day: DayFile): string {
  const brief = day.brief!;
  const keyDates = brief.planned.filter((p) => p.urgency === "now");
  return keyDates.length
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
    : "";
}

/**
 * What to act on in the accounts.
 * @param day A day that has a brief.
 * @returns The section's markup, or an empty string when there is nothing to act on.
 */
export function accountsSection(day: DayFile): string {
  const brief = day.brief!;
  return brief.adminActions?.length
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
    : "";
}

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

/**
 * The day's stand-up, as a draft or as confirmed.
 * @param day The day.
 * @returns The section's markup.
 */
export const standupSection = (day: DayFile) =>
  section(
    "standup",
    "Stand-up",
    "Internal stand-up",
    "",
    standupBlock(day.standup),
  );

/**
 * The wrap's notes: what the model wrote and what could not be read.
 * @param day A day that has a wrap.
 * @returns The section's markup, or an empty string when there is nothing to say.
 */
export function aboutTodaySection(day: DayFile): string {
  const wrap = day.wrap!;
  return wrap.notes.length || wrap.warnings.length
    ? section(
        "prep",
        "Notes",
        "About today",
        "",
        notes(wrap.notes) + notes(wrap.warnings, "note warn"),
      )
    : "";
}

/**
 * What to prepare for the next working day.
 * @param day A day that has a wrap.
 * @returns The section's markup, or an empty string when there is nothing to prepare.
 */
export function tomorrowSection(day: DayFile): string {
  const wrap = day.wrap!;
  return wrap.tomorrow.length
    ? section(
        "prep",
        "Tomorrow",
        "Prepare for the next working day",
        "",
        notes(wrap.tomorrow),
      )
    : "";
}

/** The stand-up as a list of headings and answers. */
export const notesStyles = css`
  dl.standup {
    margin: 0;
  }
  dl.standup dt {
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--accent);
    margin-top: 20px;
  }
  dl.standup dd {
    margin: 4px 0 0;
    color: var(--ink-body);
    max-width: 72ch;
  }
`;
