import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Finance" };
export default meta;

/** The whole Finance tab of the evening report. Every figure is made up. */
export const WholeTab: StoryObj = {
  render: () => frame("wrap", 'section[data-tab="finance"]'),
};

/** The movements of the last days. */
export const MoneyMoved: StoryObj = {
  render: () => frame("wrap", { heading: "Money moved" }),
};

/** The equity that can be released, and the bank balances. */
export const EquityAndBank: StoryObj = {
  render: () => frame("wrap", { heading: "Equity available" }),
};

/** What the tab shows when no finance pack was found. */
export const NoFinancePack: StoryObj = {
  render: () => frame("wrapNoFinance", 'section[data-tab="finance"]'),
};
