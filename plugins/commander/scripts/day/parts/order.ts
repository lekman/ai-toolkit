/** The Order table of the morning brief, and the sections that go with it. */
import type { DayFile } from "../io.ts";

import { esc } from "../html.ts";
import { shortDate } from "../model.ts";
import { clientName, standing } from "./brief-data.ts";
import { askChip } from "./decide.ts";
import { filterTools, rowClients } from "./filter.ts";
import { section } from "./section.ts";

/**
 * Today's work in order, one row per task. A decided task is struck through
 * and shows what was decided.
 * @param day A day that has a brief.
 * @returns The section's markup.
 */
export function orderSection(day: DayFile): string {
  const brief = day.brief!;
  const stands = standing(brief);
  const ordered = `<table>
    <thead><tr><th class="num">#</th><th>Task</th><th>Client</th><th>Value</th><th>Effort</th><th>Plan</th></tr></thead>
    <tbody>${brief.planned
      .map((p) => {
        const now = stands.get(p.id);
        return `<tr${now ? ` class="decided"` : ""}${rowClients([p.clientId])}>
        <td class="num">${p.position}</td>
        <td>${now ? `<s>${esc(p.title)}</s>` : esc(p.title)}${p.trackerKey ? ` <span class="muted mono">${esc(p.trackerKey)}</span>` : ""}${p.claimedBy ? ` <span class="muted">· held by ${esc(p.claimedBy)}</span>` : ""}${now?.comment ? `<div class="said">${esc(now.comment)}</div>` : ""}</td>
        <td>${esc(clientName(brief, p.clientId))}</td>
        <td class="mono">${esc(p.businessValue ?? "not set")}</td>
        <td class="mono">${esc(p.effort ?? "not set")}</td>
        <td>${now ? askChip(now) : p.moveTo ? `<span class="tag moved">move to ${esc(shortDate(p.moveTo))}</span>` : p.blocked ? `<span class="tag held">blocked</span>` : p.claimedBy ? `<span class="tag">claimed</span>` : `<span class="tag done">today</span>`}</td>
      </tr>`;
      })
      .join("")}</tbody>
  </table>`;
  return section(
    "decide",
    "Order",
    "Today's work, in order",
    "",
    brief.planned.length
      ? ordered
      : `<p class="muted">Nothing is scheduled for today or earlier.</p>`,
    brief.planned.length ? filterTools(brief) : "",
  );
}

/**
 * The tasks the brief proposes to move, with the day for each.
 * @param day A day that has a brief.
 * @returns The section's markup, or an empty string when nothing is proposed.
 */
export function proposedSection(day: DayFile): string {
  const brief = day.brief!;
  const stands = standing(brief);
  const moves = brief.planned.filter((p) => p.moveTo);
  if (!moves.length) return "";
  return section(
    "decide",
    "Move",
    `Proposed for later: ${moves.length}`,
    brief.order
      ? "These are proposals. A row that is struck through has been decided in the task database."
      : "These are proposals. Nothing has been moved in the task database.",
    `<ul class="items">${moves
      .map((p) =>
        stands.has(p.id)
          ? `<li class="decided"${rowClients([p.clientId])}>${askChip(stands.get(p.id)!)}<s>${esc(p.title)}</s> <span class="muted">· ${esc(clientName(brief, p.clientId))}</span></li>`
          : `<li${rowClients([p.clientId])}><span class="tag moved">${esc(shortDate(p.moveTo!))}</span>${esc(p.title)} <span class="muted">· ${esc(clientName(brief, p.clientId))} · ${esc(p.why)}</span></li>`,
      )
      .join("")}</ul>`,
    filterTools(brief),
  );
}

/**
 * The effort kept today, as one bar per client.
 * @param day A day that has a brief.
 * @returns The section's markup.
 */
export function effortSection(day: DayFile): string {
  const brief = day.brief!;
  const maxEffort = Math.max(1, ...brief.clients.map((c) => c.effort));
  const weeks = new Map(
    (brief.load.budget?.clients ?? []).map((c) => [c.clientId, c]),
  );
  const weekOf = (c: (typeof brief.clients)[number]) => {
    const week = weeks.get(c.clientId);
    return week
      ? `<br><span class="muted">${week.left} of ${week.weekly} h left this week</span>`
      : "";
  };
  return section(
    "decide",
    "Clients",
    "Effort kept today, per client",
    "",
    brief.clients
      .map(
        (c) =>
          `<div class="bar"><span>${esc(c.name)}${weekOf(c)}</span><div class="track"><div class="fill" style="width:${Math.round((c.effort / maxEffort) * 100)}%"></div></div><span class="num">${c.effort}${c.hours === null ? "" : ` · ${c.hours} h`}</span></div>`,
      )
      .join("") || `<p class="muted">No client has work today.</p>`,
  );
}
