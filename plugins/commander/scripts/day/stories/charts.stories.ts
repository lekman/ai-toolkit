import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Charts" };
export default meta;

/** Profit per month, with months of loss. */
export const ProfitPerMonth: StoryObj = {
  render: () => frame("wrap", { heading: "Profit per month" }),
};

/** The bank balance at the end of each month. */
export const BankBalanceByMonth: StoryObj = {
  render: () => frame("wrap", { heading: "Bank balance by month" }),
};

/** A waterfall from a total, through its changes, to a total. */
export const Waterfall: StoryObj = {
  render: () => frame("wrap", { heading: "Cash after reserves" }),
};

/** The forecast bars per client, with the table under them. */
export const Forecast: StoryObj = {
  render: () => frame("wrap", { heading: "March forecast" }),
};

/** Hours per client per month. */
export const HoursTable: StoryObj = {
  render: () => frame("wrap", { heading: "Hours per client per month" }),
};

/** The business value closed today. */
export const ValueClosed: StoryObj = {
  render: () => frame("wrap", { heading: "Business value closed" }),
};
