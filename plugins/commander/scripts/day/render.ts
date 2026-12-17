/**
 * The day pages: the morning brief and the evening report, as one HTML file
 * each, and the archive's index. Every value is escaped, so a task title or
 * a note cannot add markup. A page is put together from the parts in parts/,
 * which also hold the styles. Nothing here reads a file.
 */
import type { DayFile } from "./io.ts";

import { esc } from "./html.ts";
import {
  briefCalendarSection,
  eveningCalendarSection,
  travelSection,
} from "./parts/calendar.ts";
import { decideSection, waitingSection } from "./parts/decide.ts";
import { doneSection } from "./parts/done.ts";
import { filterScript } from "./parts/filter.ts";
import { financeSections } from "./parts/finance.ts";
import { briefHeader, eveningHeader, type Header, hero } from "./parts/hero.ts";
import { indexBody, type IndexEntry } from "./parts/index-list.ts";
import {
  aboutTodaySection,
  accountsSection,
  beforeStartSection,
  keyDatesSection,
  standupSection,
  tomorrowSection,
} from "./parts/notes.ts";
import { effortSection, orderSection, proposedSection } from "./parts/order.ts";
import { promisesSection, valueSection } from "./parts/outcome.ts";
import { briefPrsSection, eveningPrsSection } from "./parts/prs.ts";
import { section } from "./parts/section.ts";
import { type Look, shell } from "./parts/shell.ts";
import {
  BRIEF_TABS,
  EVENING_TABS,
  type Tab,
  tabBar,
  type TabDef,
  tabScript,
} from "./parts/tabs.ts";

export { esc };
export { profitChart } from "./parts/finance.ts";
export type { Look, Tab };

function page(input: {
  /** What the top of the page says. */
  header: Header;
  sections: string[];
  footer: string;
  look: Look;
  /** The page's tabs. The first shows when the address names none. */
  tabs: readonly TabDef[];
  /** More scripts for the end of the page, after the tabs' own. */
  scripts?: string;
}): string {
  const { header } = input;
  const sections = input.sections.filter(Boolean);
  for (const tab of input.tabs)
    if (
      !sections.some((html) => html.startsWith(`<section data-tab="${tab.id}"`))
    )
      sections.push(
        section(
          tab.id,
          tab.label,
          "Nothing here today",
          "",
          `<p class="muted">No data came for this tab.</p>`,
        ),
      );
  return shell({
    body: `${hero(header)}
${tabBar(input.tabs)}
<main>
${input.tabs.map((tab) => sections.filter((html) => html.startsWith(`<section data-tab="${tab.id}"`)).join("\n")).join("\n")}
</main>
<footer><div class="wrap">${esc(input.footer)}</div></footer>
${tabScript(input.tabs)}${input.scripts ?? ""}`,
    home: "#",
    js: true,
    logo: input.look.logo ? "img/logo.png" : "",
    look: input.look,
    stamp: header.eyebrow,
    title: header.title,
  });
}

/**
 * The morning page for a day that has a brief.
 * @param day The day.
 * @param look The name and logo in the top bar.
 * @returns The page as one HTML document.
 */
export function renderBrief(day: DayFile, look: Look): string {
  const brief = day.brief!;
  return page({
    header: briefHeader(day),
    sections: [
      beforeStartSection(day),
      decideSection(day),
      orderSection(day),
      proposedSection(day),
      effortSection(day),
      keyDatesSection(day),
      briefCalendarSection(day),
      travelSection("today", brief.travel),
      briefPrsSection(day),
      accountsSection(day),
      standupSection(day),
    ],
    look,
    tabs: BRIEF_TABS,
    scripts: filterScript,
    footer: `Commander, ${brief.generatedAt}`,
  });
}

/**
 * The evening page for a day that has a wrap.
 * @param day The day.
 * @param look The name and logo in the top bar.
 * @returns The page as one HTML document.
 */
export function renderEvening(day: DayFile, look: Look): string {
  const wrap = day.wrap!;
  return page({
    header: eveningHeader(day),
    sections: [
      aboutTodaySection(day),
      waitingSection(day),
      doneSection(day),
      valueSection(day),
      promisesSection(day),
      ...financeSections(day),
      eveningPrsSection(day),
      eveningCalendarSection(day),
      travelSection("travel", wrap.travel),
      tomorrowSection(day),
    ],
    look,
    tabs: EVENING_TABS,
    footer: `Commander, ${wrap.generatedAt}`,
  });
}

/**
 * The archive's list of pages, newest first.
 * @param entries The archived pages.
 * @param look The name and logo in the top bar.
 * @returns The page as one HTML document.
 */
export function renderIndex(
  entries: readonly IndexEntry[],
  look: Look,
): string {
  return shell({
    body: indexBody(entries),
    home: "./",
    js: false,
    logo: look.logo && entries[0] ? `${entries[0].name}/img/logo.png` : "",
    look,
    stamp: "Day pages",
    title: "Day pages",
  });
}
