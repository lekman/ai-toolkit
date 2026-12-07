import type { Meta, StoryObj } from "@storybook/html-vite";

import { BRIEF_TABS, EVENING_TABS, tabBar, tabScript } from "../parts/tabs.ts";
import { part } from "./frame.ts";

const meta: Meta = { title: "Day report/Tabs" };
export default meta;

/** The tab bar of the morning brief. */
export const Brief: StoryObj = {
  render: () => part(tabBar(BRIEF_TABS) + tabScript(BRIEF_TABS)),
};

/** The tab bar of the evening report. */
export const Wrap: StoryObj = {
  render: () => part(tabBar(EVENING_TABS) + tabScript(EVENING_TABS)),
};
