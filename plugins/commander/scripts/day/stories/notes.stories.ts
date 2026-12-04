import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Notes and stand-up" };
export default meta;

/** The notes and warnings at the top of the brief. */
export const BeforeYouStart: StoryObj = {
  render: () => frame("brief", { heading: "Before you start" }),
};

/** The stand-up draft. */
export const StandUp: StoryObj = {
  render: () => frame("brief", { heading: "Internal stand-up" }),
};

/** What the operator must act on in the accounts. */
export const AdminActions: StoryObj = {
  render: () => frame("brief", { heading: "To act on" }),
};

/** The evening check of the morning promise. */
export const PromiseKept: StoryObj = {
  render: () => frame("wrap", { heading: "Did I keep my word today?" }),
};

/** The notes about the day. */
export const AboutToday: StoryObj = {
  render: () => frame("wrap", { heading: "About today" }),
};

/** What to prepare for the next working day. */
export const PrepareForTomorrow: StoryObj = {
  render: () => frame("wrap", { heading: "Prepare for the next working day" }),
};
