import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Whole page" };
export default meta;

/** The brief remembers its filter, so a story that shows every row asks for that. */
const EVERY_ROW = "?client=&hide=";

/** The morning brief as it is served, with working tabs. */
export const Brief: StoryObj = { render: () => frame("brief", EVERY_ROW) };

/** The morning brief for one client, with the decided rows hidden. */
export const BriefForOneClient: StoryObj = {
  render: () => frame("brief", "?client=globex&hide=done"),
};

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
    const page = frame("brief", EVERY_ROW);
    page.style.width = "390px";
    page.style.margin = "0 auto";
    return page;
  },
};
