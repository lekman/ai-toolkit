import type { Meta, StoryObj } from "@storybook/html-vite";

import { days } from "../fixtures/variants.ts";
import {
  bankHistorySection,
  forecastSection,
  hoursSection,
  profitSection,
  waterfallSections,
} from "../parts/finance.ts";
import { valueSection } from "../parts/outcome.ts";
import { part } from "./frame.ts";

const meta: Meta = { title: "Day report/Charts" };
export default meta;

/** Profit per month, with months of loss. */
export const ProfitPerMonth: StoryObj = {
  render: () => part(profitSection(days.wrap.day)),
};

/** The bank balance at the end of each month. */
export const BankBalanceByMonth: StoryObj = {
  render: () => part(bankHistorySection(days.wrap.day)),
};

/** A waterfall from a total, through its changes, to a total. */
export const Waterfall: StoryObj = {
  render: () => part(waterfallSections(days.wrap.day).join("\n")),
};

/** The forecast bars per client, with the table under them. */
export const Forecast: StoryObj = {
  render: () => part(forecastSection(days.wrap.day)),
};

/** Hours per client per month. */
export const HoursTable: StoryObj = {
  render: () => part(hoursSection(days.wrap.day)),
};

/** The business value closed today. */
export const ValueClosed: StoryObj = {
  render: () => part(valueSection(days.wrap.day)),
};
