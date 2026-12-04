import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Decide table" };
export default meta;

/** Open and decided asks together, with a new ask and one with long text. */
export const MixedOpenAndDecided: StoryObj = {
  render: () => frame("brief", { heading: "Waiting on you" }),
};

/** The morning state: every ask is open and none is decided. */
export const AllOpen: StoryObj = {
  render: () => frame("briefMorning", { heading: "Waiting on you" }),
};

/** What still waits in the evening. */
export const InTheEveningReport: StoryObj = {
  render: () => frame("wrap", { heading: "Waiting on you" }),
};
