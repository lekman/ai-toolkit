/** Every style of the day pages, in the order the page needs them. */
import { baseStyles } from "./base.ts";
import { calendarStyles } from "./calendar.ts";
import { chromeStyles } from "./chrome.ts";
import { decideStyles } from "./decide.ts";
import { filterStyles } from "./filter.ts";
import { financeStyles } from "./finance.ts";
import { heroStyles } from "./hero.ts";
import { notesStyles } from "./notes.ts";
import { prsStyles } from "./prs.ts";
import { sectionStyles } from "./section.ts";
import { tabsStyles } from "./tabs.ts";
import { tokens } from "./tokens.ts";

/**
 * The design values first, then the shared styles, then one block per part.
 * A later block may refine an earlier one, so the order matters.
 */
export const STYLES = [
  tokens,
  baseStyles,
  chromeStyles,
  heroStyles,
  sectionStyles,
  tabsStyles,
  notesStyles,
  financeStyles,
  prsStyles,
  calendarStyles,
  decideStyles,
  filterStyles,
].join("\n");
