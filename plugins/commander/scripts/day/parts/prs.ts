/** The Pull requests tab of a day page. render-prs.ts draws its content. */
import type { DayFile } from "../io.ts";

import { briefPrs, eveningPrs } from "../render-prs.ts";
import { css } from "./css.ts";
import { section } from "./section.ts";

/** Shown on the Pull requests tab when GitHub could not be read. */
const NO_PRS = `<p class="pending">The pull requests could not be read from GitHub for this page.</p>`;

/**
 * The pull requests the operator can act on today.
 * @param day A day that has a brief.
 * @returns The section's markup.
 */
export function briefPrsSection(day: DayFile): string {
  const brief = day.brief!;
  return section(
    "prs",
    "Pull requests",
    "What to do today",
    "Only rows that need an act from you. The pull request that unblocks the most comes first.",
    brief.prs ? briefPrs(brief.prs, day.date) : NO_PRS,
  );
}

/**
 * Where every open pull request stands, per client.
 * @param day A day that has a wrap.
 * @returns The section's markup.
 */
export function eveningPrsSection(day: DayFile): string {
  const wrap = day.wrap!;
  return section(
    "prs",
    "Pull requests",
    "Where every open pull request stands",
    "Stacks are drawn bottom first, with the reason a pull request cannot move.",
    wrap.prs ? eveningPrs(wrap.prs, day.date) : NO_PRS,
  );
}

/** The Pull requests tab: the step strip, the stacks and the reason a pull request waits. */
export const prsStyles = css`
  /* The Pull requests tab. */
  .tiles.flat {
    margin: 8px 0 44px;
  }
  h3.sub {
    font-size: 20px;
    margin: 40px 0 14px;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    align-items: baseline;
  }
  .card h3.sub {
    margin-top: 22px;
  }
  h3.sub .n {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .pipe {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    border: 1px solid var(--line);
    margin: 8px 0 36px;
  }
  .lane {
    padding: 18px 18px 14px;
    border-right: 1px solid var(--line);
    position: relative;
  }
  .lane:last-child {
    border-right: 0;
  }
  .lane::after {
    content: "›";
    position: absolute;
    right: -7px;
    top: 38%;
    color: var(--ink-3);
    background: var(--bg);
    font-family: var(--font-mono);
  }
  .lane:last-child::after {
    display: none;
  }
  .lane .k {
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-3);
  }
  .lane .v {
    font-size: 32px;
    font-weight: 600;
    color: var(--ink);
  }
  .lane.done .v {
    color: var(--ok);
  }
  ul.items li .t {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .why {
    display: block;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--ink-3);
    margin-top: 2px;
  }
  .why.go {
    color: var(--ok);
  }
  .why.bad {
    color: var(--bad);
  }
  ul.items li.layer {
    padding-left: 22px;
    border-left: 1px solid var(--line-strong);
    margin-left: 8px;
  }
  ul.items li.stackhead {
    padding-top: 16px;
  }
  .split {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0;
    border: 1px solid var(--line);
  }
  @media (max-width: 760px) {
    .pipe {
      grid-template-columns: repeat(3, 1fr);
    }
    .split {
      grid-template-columns: 1fr;
    }
  }
`;
