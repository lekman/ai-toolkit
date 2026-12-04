import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Agenda" };
export default meta;

/** One day with free blocks, two meetings that clash and an all-day event. */
export const OneDay: StoryObj = {
  render: () => frame("brief", { heading: "The day ahead" }),
};

/** Today beside the next working day. */
export const TwoDays: StoryObj = {
  render: () => frame("wrap", { heading: "Today and the next working day" }),
};

/** The trips in the next four weeks, with weather. */
export const Trips: StoryObj = {
  render: () => frame("brief", { heading: "Trips in the next four weeks" }),
};
