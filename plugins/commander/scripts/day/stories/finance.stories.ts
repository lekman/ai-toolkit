import type { Meta, StoryObj } from "@storybook/html-vite";

import { days } from "../fixtures/variants.ts";
import {
  cashSection,
  financeSections,
  movedSection,
} from "../parts/finance.ts";
import { part } from "./frame.ts";

const meta: Meta = { title: "Day report/Finance" };
export default meta;

/** The whole Finance tab of the evening report. Every figure is made up. */
export const WholeTab: StoryObj = {
  render: () => part(financeSections(days.wrap.day).join("\n")),
};

/** The movements of the last days. */
export const MoneyMoved: StoryObj = {
  render: () => part(movedSection(days.wrap.day)),
};

/** The equity that can be released, and the bank balances. */
export const EquityAndBank: StoryObj = {
  render: () => part(cashSection(days.wrap.day)),
};

/** What the tab shows when no finance pack was found. */
export const NoFinancePack: StoryObj = {
  render: () => part(financeSections(days.wrapNoFinance.day).join("\n")),
};
