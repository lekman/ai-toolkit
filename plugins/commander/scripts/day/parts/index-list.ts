/** The archive index: the newest brief and the newest wrap. */
import { esc } from "../html.ts";
import { shortDate } from "../model.ts";

/** One archived page. */
export interface IndexEntry {
  /** The page's folder, such as "2026-03-12-wrap". */
  name: string;
  date: string;
  type: "brief" | "wrap";
  summary: string;
  /** When the page was last made, as "HH:MM". */
  updated?: string;
}

/** When a page was made: its own time, or the time in an older folder name such as "2026-03-12-1710-wrap". */
const madeAt = (e: IndexEntry) =>
  e.updated ??
  (/^\d{4}-\d{2}-\d{2}-\d{4}-/.test(e.name)
    ? `${e.name.slice(11, 13)}:${e.name.slice(13, 15)}`
    : "");

/**
 * The index page's heading and its list of pages.
 * @param entries The pages to list, newest first.
 * @returns The markup under the top bar.
 */
export function indexBody(entries: readonly IndexEntry[]): string {
  const list = entries.length
    ? `<table><thead><tr><th>Day</th><th>Page</th><th>Summary</th></tr></thead><tbody>${entries
        .map(
          (e) =>
            `<tr><td class="mono">${esc(shortDate(e.date))} ${esc(e.date.slice(0, 4))}</td><td><a href="${esc(e.name)}/">${e.type === "brief" ? "Morning brief" : "Evening wrap"}</a> <span class="muted mono">${esc(madeAt(e))}</span></td><td>${esc(e.summary)}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : `<p class="muted">No page is archived yet.</p>`;
  return `<header class="hero"><div class="wrap">
  <span class="eyebrow">Archive</span>
  <h1>Day pages</h1>
  <p class="lead">The newest morning brief and evening wrap.</p>
</div></header>
<main><section><div class="wrap">${list}</div></section></main>`;
}
