import type { Meta, StoryObj } from "@storybook/html-vite";

import { days } from "../fixtures/variants.ts";
import {
  briefCalendarSection,
  eveningCalendarSection,
  travelSection,
} from "../parts/calendar.ts";
import { part } from "./frame.ts";

const meta: Meta = { title: "Day report/Agenda" };
export default meta;

/** One day with free blocks, two meetings that clash and an all-day event. */
export const OneDay: StoryObj = {
  render: () => part(briefCalendarSection(days.brief.day)),
};

/** Today beside the next working day. */
export const TwoDays: StoryObj = {
  render: () => part(eveningCalendarSection(days.wrap.day)),
};

/** The trips in the next four weeks, with weather. */
export const Trips: StoryObj = {
  render: () => part(travelSection("today", days.brief.day.brief!.travel)),
};
