import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Tabs" };
export default meta;

/** The tab bar of the morning brief. */
export const Brief: StoryObj = { render: () => frame("brief", "nav.tabbar") };

/** The tab bar of the evening report. */
export const Wrap: StoryObj = { render: () => frame("wrap", "nav.tabbar") };
