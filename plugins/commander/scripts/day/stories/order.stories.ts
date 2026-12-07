import type { Meta, StoryObj } from "@storybook/html-vite";

import { days } from "../fixtures/variants.ts";
import { doneSection } from "../parts/done.ts";
import {
  effortSection,
  orderSection,
  proposedSection,
} from "../parts/order.ts";
import { part } from "./frame.ts";

const meta: Meta = { title: "Day report/Order table" };
export default meta;

/** The order as the brief first made it. */
export const Morning: StoryObj = {
  render: () => part("briefMorning", orderSection(days.briefMorning.day)),
};

/** The order after a refresh: one task done, one dropped and one moved. */
export const AfterDecisions: StoryObj = {
  render: () => part("brief", orderSection(days.brief.day)),
};

/** The tasks the brief proposes to move, with the day for each. */
export const ProposedForLater: StoryObj = {
  render: () => part("brief", proposedSection(days.brief.day)),
};

/** The effort kept today, per client. */
export const EffortPerClient: StoryObj = {
  render: () => part("brief", effortSection(days.brief.day)),
};

/** The evening view: what was done, moved and held, per client. */
export const DoneAndMoved: StoryObj = {
  render: () => part("wrap", doneSection(days.wrap.day)),
};
