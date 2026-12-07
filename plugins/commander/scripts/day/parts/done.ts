/** The evening report's tasks: what was done, moved and held, as one card per client. */
import type { DayFile, WrapData } from "../io.ts";

import { esc } from "../html.ts";
import { section } from "./section.ts";

/**
 * The clients that had a task in the wrap.
 * @param wrap The wrap.
 * @returns Each client's name, by client id.
 */
export function wrapClients(wrap: WrapData): Map<string, string> {
  const clients = new Map<string, string>();
  for (const item of [...wrap.done, ...wrap.moved, ...wrap.held])
    clients.set(item.clientId, item.clientName);
  return clients;
}

/**
 * The tasks of the day, as one card per client.
 * @param day A day that has a wrap.
 * @returns The section's markup.
 */
export function doneSection(day: DayFile): string {
  const wrap = day.wrap!;
  const cards = [...wrapClients(wrap)]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, name]) => {
      const done = wrap.done.filter((d) => d.clientId === id);
      const moved = wrap.moved.filter((d) => d.clientId === id);
      const held = wrap.held.filter((d) => d.clientId === id);
      const count = [
        done.length ? `${done.length} done` : "",
        moved.length ? `${moved.length} moved` : "",
        held.length ? `${held.length} held` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return `<div class="card"><h3>${esc(name)} <span class="n">${esc(count)}</span></h3><ul class="items">${[
        ...done.map(
          (d) => `<li><span class="tag done">done</span>${esc(d.title)}</li>`,
        ),
        ...moved.map(
          (d) => `<li><span class="tag moved">moved</span>${esc(d.title)}</li>`,
        ),
        ...held.map(
          (d) =>
            `<li><span class="tag held">held</span>${esc(d.title)} <span class="muted">· ${esc(d.claimedBy)}</span></li>`,
        ),
      ].join("")}</ul></div>`;
    })
    .join("");
  return section(
    "tasks",
    "Tasks",
    "Done and moved, per client",
    "",
    cards
      ? `<div class="cards">${cards}</div>`
      : `<p class="muted">Nothing was done or moved.</p>`,
  );
}
