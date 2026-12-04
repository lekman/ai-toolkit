import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Whole page" };
export default meta;

/** The morning brief as it is served, with working tabs. */
export const Brief: StoryObj = { render: () => frame("brief") };

/** The evening report as it is served, with working tabs. */
export const Wrap: StoryObj = { render: () => frame("wrap") };

/** The evening report at phone width. */
export const WrapOnAPhone: StoryObj = {
  render: () => {
    const page = frame("wrap");
    page.style.width = "390px";
    page.style.margin = "0 auto";
    return page;
  },
};

/** The morning brief at phone width. */
export const BriefOnAPhone: StoryObj = {
  render: () => {
    const page = frame("brief");
    page.style.width = "390px";
    page.style.margin = "0 auto";
    return page;
  },
};
