import type { Meta, StoryObj } from "@storybook/html-vite";

import { days } from "../fixtures/variants.ts";
import { briefPrsSection, eveningPrsSection } from "../parts/prs.ts";
import { part } from "./frame.ts";

const meta: Meta = { title: "Day report/Pull requests" };
export default meta;

/** The morning view: what to do today, with the tiles, the steps and the reviews asked. */
export const Brief: StoryObj = {
  render: () => part(briefPrsSection(days.brief.day)),
};

/** The evening view: where every open pull request stands. */
export const Wrap: StoryObj = {
  render: () => part(eveningPrsSection(days.wrap.day)),
};

/** What the tab shows when GitHub could not be read. */
export const NoData: StoryObj = {
  render: () => part(briefPrsSection(days.briefNoPrs.day)),
};
