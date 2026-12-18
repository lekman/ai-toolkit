import type { Meta, StoryObj } from "@storybook/html-vite";

import { frame } from "./frame.ts";

const meta: Meta = { title: "Day report/Archive index" };
export default meta;

/** The archive index with the newest brief and wrap. */
export const NewestPair: StoryObj = { render: () => frame("index") };

/** The archive index before any page is archived. */
export const Empty: StoryObj = { render: () => frame("indexEmpty") };
