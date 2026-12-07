import type { Meta, StoryObj } from "@storybook/html-vite";

import { days } from "../fixtures/variants.ts";
import { briefHeader, eveningHeader, hero } from "../parts/hero.ts";
import { part } from "./frame.ts";

const meta: Meta = { title: "Day report/Hero" };
export default meta;

/** The morning brief on an overloaded day: one row of five tiles. */
export const Brief: StoryObj = {
  render: () => part(hero(briefHeader(days.brief.day))),
};

/** The same brief on a day with room. */
export const BriefLightDay: StoryObj = {
  render: () => part(hero(briefHeader(days.briefLight.day))),
};

/** The evening report: a row of work tiles and a row of money tiles. */
export const Wrap: StoryObj = {
  render: () => part(hero(eveningHeader(days.wrap.day))),
};

/** The evening report when no finance pack was found: the work row only. */
export const WrapWithoutFinance: StoryObj = {
  render: () => part(hero(eveningHeader(days.wrapNoFinance.day))),
};
