import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Order table" };
export default meta;

/** The order as the brief first made it. */
export const Morning: StoryObj = {
  render: () => frame("briefMorning", { heading: "Today's work, in order" }),
};

/** The order after a refresh: one task done, one dropped and one moved. */
export const AfterDecisions: StoryObj = {
  render: () => frame("brief", { heading: "Today's work, in order" }),
};

/** The tasks the brief proposes to move, with the day for each. */
export const ProposedForLater: StoryObj = {
  render: () => frame("brief", { heading: "Proposed for later" }),
};

/** The effort kept today, per client. */
export const EffortPerClient: StoryObj = {
  render: () => frame("brief", { heading: "Effort kept today" }),
};

/** The evening view: what was done, moved and held, per client. */
export const DoneAndMoved: StoryObj = {
  render: () => frame("wrap", { heading: "Done and moved" }),
};
