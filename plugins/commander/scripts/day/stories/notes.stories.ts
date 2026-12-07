import type { Meta, StoryObj } from "@storybook/html-vite";

import { days } from "../fixtures/variants.ts";
import {
  aboutTodaySection,
  accountsSection,
  beforeStartSection,
  standupSection,
  tomorrowSection,
} from "../parts/notes.ts";
import { promisesSection } from "../parts/outcome.ts";
import { part } from "./frame.ts";

const meta: Meta = { title: "Day report/Notes and stand-up" };
export default meta;

/** The notes and warnings at the top of the brief. */
export const BeforeYouStart: StoryObj = {
  render: () => part(beforeStartSection(days.brief.day)),
};

/** The stand-up draft. */
export const StandUp: StoryObj = {
  render: () => part(standupSection(days.brief.day)),
};

/** What the operator must act on in the accounts. */
export const AdminActions: StoryObj = {
  render: () => part(accountsSection(days.brief.day)),
};

/** The evening check of the morning promise. */
export const PromiseKept: StoryObj = {
  render: () => part(promisesSection(days.wrap.day)),
};

/** The notes about the day. */
export const AboutToday: StoryObj = {
  render: () => part(aboutTodaySection(days.wrap.day)),
};

/** What to prepare for the next working day. */
export const PrepareForTomorrow: StoryObj = {
  render: () => part(tomorrowSection(days.wrap.day)),
};
