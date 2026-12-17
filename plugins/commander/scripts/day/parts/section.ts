/** A section of a day page: a small label, a heading, an optional lead line and a body. */
import type { Tab } from "./tabs.ts";

import { esc } from "../html.ts";
import { css } from "./css.ts";

/**
 * One section, shown under the tab it belongs to.
 * @param tab The tab that shows the section.
 * @param eyebrow The small label above the heading.
 * @param title The heading.
 * @param lede A line under the heading, or an empty string for none.
 * @param body The section's markup, already escaped.
 * @param tools Controls at the right of the heading, already escaped.
 * @returns The section's markup.
 */
export function section(
  tab: Tab,
  eyebrow: string,
  title: string,
  lede: string,
  body: string,
  tools = "",
): string {
  return `<section data-tab="${tab}"><div class="wrap">
  <span class="eyebrow">${esc(eyebrow)}</span>
  ${tools ? `<div class="headline"><h2>${esc(title)}</h2>${tools}</div>` : `<h2>${esc(title)}</h2>`}
  ${lede ? `<p class="lede">${esc(lede)}</p>` : ""}
  ${body}
</div></section>`;
}

/**
 * Lines of text as paragraphs.
 * @param lines The lines.
 * @param cls The class of each paragraph.
 * @returns The paragraphs' markup.
 */
export const notes = (lines: readonly string[] | undefined, cls = "note") =>
  (lines ?? []).map((line) => `<p class="${cls}">${esc(line)}</p>`).join("\n");

/** A section and its lead line. */
export const sectionStyles = css`
  section {
    padding: 72px 0;
    border-bottom: 1px solid var(--line);
  }
  section .lede {
    color: var(--ink-2);
    margin: 6px 0 28px;
    max-width: 68ch;
    font-size: 17px;
  }
  @media (max-width: 560px) {
    section {
      padding: 48px 0;
    }
  }
`;
