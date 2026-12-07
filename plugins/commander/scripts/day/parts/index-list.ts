/** The archive index: the list of past briefs and wraps, newest first. */
import { esc } from "../html.ts";
import { shortDate } from "../model.ts";

/** One archived page. */
export interface IndexEntry {
  /** The page's folder, such as "2026-03-12-1710-wrap". */
  name: string;
  date: string;
  type: "brief" | "wrap";
  summary: string;
}

/**
 * The index page's heading and its list of pages.
 * @param entries The archived pages, newest first.
 * @returns The markup under the top bar.
 */
export function indexBody(entries: readonly IndexEntry[]): string {
  const list = entries.length
    ? `<table><thead><tr><th>Day</th><th>Page</th><th>Summary</th></tr></thead><tbody>${entries
        .map(
          (e) =>
            `<tr><td class="mono">${esc(shortDate(e.date))} ${esc(e.date.slice(0, 4))}</td><td><a href="${esc(e.name)}/">${e.type === "brief" ? "Morning brief" : "Evening wrap"}</a> <span class="muted mono">${esc(e.name.slice(11, 13))}:${esc(e.name.slice(13, 15))}</span></td><td>${esc(e.summary)}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : `<p class="muted">No page is archived yet.</p>`;
  return `<header class="hero"><div class="wrap">
  <span class="eyebrow">Archive</span>
  <h1>Day pages</h1>
  <p class="lead">${entries.length} pages, newest first.</p>
</div></header>
<main><section><div class="wrap">${list}</div></section></main>`;
}
