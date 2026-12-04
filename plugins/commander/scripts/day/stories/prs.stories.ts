import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Pull requests" };
export default meta;

/** The morning view: what to do today, with the tiles, the steps and the reviews asked. */
export const Brief: StoryObj = {
  render: () => frame("brief", 'section[data-tab="prs"]'),
};

/** The evening view: where every open pull request stands. */
export const Wrap: StoryObj = {
  render: () => frame("wrap", 'section[data-tab="prs"]'),
};

/** What the tab shows when GitHub could not be read. */
export const NoData: StoryObj = {
  render: () => frame("briefNoPrs", 'section[data-tab="prs"]'),
};
