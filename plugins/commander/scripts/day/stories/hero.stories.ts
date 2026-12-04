import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Hero" };
export default meta;

/** The morning brief on an overloaded day: one row of five tiles. */
export const Brief: StoryObj = { render: () => frame("brief", "header.hero") };

/** The same brief on a day with room. */
export const BriefLightDay: StoryObj = {
  render: () => frame("briefLight", "header.hero"),
};

/** The evening report: a row of work tiles and a row of money tiles. */
export const Wrap: StoryObj = { render: () => frame("wrap", "header.hero") };

/** The evening report when no finance pack was found: the work row only. */
export const WrapWithoutFinance: StoryObj = {
  render: () => frame("wrapNoFinance", "header.hero"),
};
