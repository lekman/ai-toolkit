import type { Meta, StoryObj } from "@storybook/html-vite";

import { days } from "../fixtures/variants.ts";
import { decideSection, waitingSection } from "../parts/decide.ts";
import { part } from "./frame.ts";

const meta: Meta = { title: "Day report/Decide table" };
export default meta;

/** Open and decided asks together, with a new ask and one with long text. */
export const MixedOpenAndDecided: StoryObj = {
  render: () => part("brief", decideSection(days.brief.day)),
};

/** The morning state: every ask is open and none is decided. */
export const AllOpen: StoryObj = {
  render: () => part("briefMorning", decideSection(days.briefMorning.day)),
};

/** What still waits in the evening. */
export const InTheEveningReport: StoryObj = {
  render: () => part("wrap", waitingSection(days.wrap.day)),
};
