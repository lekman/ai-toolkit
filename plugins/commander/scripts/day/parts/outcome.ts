/** The evening report's outcome: the value closed per client, and whether the day's promises were kept. */
import type { DayFile } from "../io.ts";

import { esc } from "../html.ts";
import { wrapClients } from "./done.ts";
import { section } from "./section.ts";

/**
 * The business value closed, as one bar per client.
 * @param day A day that has a wrap.
 * @returns The section's markup.
 */
export function valueSection(day: DayFile): string {
  const wrap = day.wrap!;
  const value = [...wrapClients(wrap)].map(([id, name]) => ({
    name,
    points: wrap.done
      .filter((d) => d.clientId === id)
      .reduce((sum, d) => sum + d.value, 0),
  }));
  value.sort((a, b) => b.points - a.points);
  const maxValue = Math.max(1, ...value.map((v) => v.points));
  return section(
    "outcome",
    "Value",
    `Business value closed: ${wrap.row.valuePoints} points`,
    "",
    value
      .map(
        (v) =>
          `<div class="bar"><span>${esc(v.name)}</span><div class="track"><div class="fill" style="width:${Math.round((v.points / maxValue) * 100)}%"></div></div><span class="num">${v.points}</span></div>`,
      )
      .join("") || `<p class="muted">No value was closed.</p>`,
  );
}

/**
 * The morning's promises, each with whether it was kept.
 * @param day A day that has a wrap.
 * @returns The section's markup.
 */
export function promisesSection(day: DayFile): string {
  const wrap = day.wrap!;
  const promises = day.standup?.promises ?? [];
  const doneIds = new Set(wrap.done.map((d) => d.id));
  return section(
    "outcome",
    "Promises",
    "Did I keep my word today?",
    day.standup
      ? day.standup.confirmed
        ? "From this morning's stand-up, as confirmed."
        : "From this morning's stand-up. The intention and promise were a draft that was not confirmed."
      : "No stand-up was recorded this morning.",
    day.standup
      ? `<p class="note">${esc(day.standup.intention)}</p>
          <table><thead><tr><th>Promise</th><th>Kept</th></tr></thead><tbody>${promises
            .map(
              (p) =>
                `<tr><td>${esc(p.text)}</td><td>${
                  p.taskId
                    ? doneIds.has(p.taskId)
                      ? `<span class="tag done">yes</span>`
                      : `<span class="tag held">no</span>`
                    : `<span class="tag">read the evidence</span>`
                }</td></tr>`,
            )
            .join("")}</tbody></table>
          ${wrap.promiseKept ? `<p class="muted">${esc(wrap.promiseKept.answer)}. ${esc(wrap.promiseKept.evidence)}</p>` : ""}`
      : `<p class="pending">Run the morning brief to record an intention and a promise.</p>`,
  );
}
