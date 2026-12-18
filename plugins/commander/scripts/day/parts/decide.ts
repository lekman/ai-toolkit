/** The Decide table: what waits on the operator, one row per ask. */
import type { DayFile } from "../io.ts";
import type { Ask, Held } from "../waiting.ts";
import type { Tab } from "./tabs.ts";

import { esc } from "../html.ts";
import { shortDate } from "../model.ts";
import { asksOf, clientName } from "./brief-data.ts";
import { css } from "./css.ts";
import { wrapClients } from "./done.ts";
import { filterTools, rowClients } from "./filter.ts";
import { section } from "./section.ts";

/** How long an ask has waited on a day, as "3 d". */
const age = (day: string, since: string) => {
  const days = Math.round(
    (Date.parse(`${day}T12:00:00Z`) - Date.parse(`${since}T12:00:00Z`)) /
      86_400_000,
  );
  return Number.isFinite(days) ? `${Math.max(0, days)} d` : "";
};

/**
 * The asks a page leaves out, one line per client, such as "Acme: 3 asks
 * held until 4 Jan".
 * @param held The held asks, one entry per client.
 * @param nameOf A client's name from its id.
 * @returns The lines' markup, or an empty string when nothing is held.
 */
export function heldLines(
  held: readonly Held[] | undefined,
  nameOf: (clientId: string) => string,
): string {
  if (!held?.length) return "";
  return `<ul class="held-asks">${held
    .map(
      (h) =>
        `<li>${esc(h.clientName ?? nameOf(h.clientId))}: ${h.count} ${h.count === 1 ? "ask" : "asks"} held until ${esc(shortDate(h.until))}</li>`,
    )
    .join("")}</ul>`;
}

/**
 * The chip for where an ask stands.
 * @param ask The ask, or a decision on a task.
 * @returns The chip's markup.
 */
export function askChip(ask: Pick<Ask, "status" | "movedTo">): string {
  if (ask.status === "open") return `<span class="tag">open</span>`;
  if (ask.status === "done") return `<span class="tag done">done</span>`;
  if (ask.status === "moved")
    return `<span class="tag moved">moved to ${esc(ask.movedTo ? shortDate(ask.movedTo) : "later")}</span>`;
  return `<span class="tag">${ask.status}</span>`;
}

/**
 * The morning brief's asks: open ones first, decided ones struck through
 * below them.
 * @param day A day that has a brief.
 * @param tab The tab that shows the section.
 * @returns The section's markup, or an empty string when nothing waits.
 */
export function decideSection(day: DayFile, tab: Tab = "decide"): string {
  const brief = day.brief!;
  const asks = asksOf(brief);
  const held = heldLines(brief.waitingHeld, (id) => clientName(brief, id));
  if (!asks.length && !held) return "";
  const open = asks.filter((a) => a.status === "open").length;
  return section(
    tab,
    "Waiting on you",
    `Waiting on you: ${open} open, ${asks.length - open} decided`,
    brief.asksAt ? `Read again at ${brief.asksAt}.` : "",
    `<table class="asks"><thead><tr><th>Status</th><th>Client</th><th>Ask</th><th>Comment</th><th class="num">Age</th><th>Raised by</th></tr></thead><tbody>${asks
      .map((a) => {
        const decided = a.status !== "open";
        return `<tr${decided ? ` class="decided"` : ""}${rowClients(a.clientIds)}><td>${askChip(a)}${a.added ? ` <span class="tag new">new</span>` : ""}</td><td>${esc(a.clientIds.map((id) => clientName(brief, id)).join(", "))}</td><td>${a.blocking && !decided ? `<span class="tag held">blocks</span> ` : ""}${decided ? `<s>${esc(a.title)}</s>` : esc(a.title)}</td><td>${esc(a.comment ?? "")}</td><td class="num">${esc(age(day.date, a.since))}</td><td>${esc(a.raisedBy.join(", "))}</td></tr>`;
      })
      .join("")}</tbody></table>${held}`,
    filterTools(brief),
  );
}

/**
 * What still waits on the operator in the evening, with the asks that were
 * done today.
 * @param day A day that has a wrap.
 * @param tab The tab that shows the section.
 * @returns The section's markup, or an empty string when nothing waits and nothing was done.
 */
export function waitingSection(day: DayFile, tab: Tab = "tasks"): string {
  const wrap = day.wrap!;
  const waiting = wrap.waiting;
  const done = wrap.waitingDone ?? [];
  const clients = wrapClients(wrap);
  const nameOf = (id: string) => clients.get(id) ?? id;
  const held = heldLines(wrap.waitingHeld, nameOf);
  if (!waiting?.length && !done.length && !held) return "";
  return section(
    tab,
    "Waiting on you",
    `Waiting on you: ${waiting?.length ?? 0}`,
    "",
    `<table><thead><tr><th>Client</th><th>Ask</th><th class="num">Age</th><th>Raised by</th></tr></thead><tbody>${(
      waiting ?? []
    )
      .map(
        (w) =>
          `<tr><td>${esc(w.clientIds.map(nameOf).join(", "))}</td><td>${w.blocking ? `<span class="tag held">blocks</span> ` : ""}${esc(w.title)}</td><td class="num">${esc(age(day.date, w.since))}</td><td>${esc(w.raisedBy.join(", "))}</td></tr>`,
      )
      .join("")}${done
      .map(
        (d) =>
          `<tr><td>${esc(nameOf(d.clientId))}</td><td><span class="tag done">done today</span> ${esc(d.title)}</td><td></td><td></td></tr>`,
      )
      .join("")}</tbody></table>${held}`,
  );
}

/** Asks that were decided, and the Decide table. */
export const decideStyles = css`
  /* Asks that were decided, in the Decide tab. */
  tr.decided s {
    color: var(--ink-3);
  }
  tr.decided td {
    color: var(--ink-3);
  }
  table.asks td:nth-child(4) {
    min-width: 180px;
  }
  .tag.new {
    color: var(--accent);
    border-color: rgba(255, 70, 70, 0.5);
  }
  table.asks td.num {
    white-space: nowrap;
  }
  tr.decided .said {
    margin-top: 4px;
    font-size: 13px;
  }
  li.decided s {
    color: var(--ink-3);
  }
  ul.held-asks {
    margin: 10px 0 0;
    padding-left: 18px;
    color: var(--ink-3);
    font-size: 13px;
  }
`;
