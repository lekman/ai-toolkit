import type { StorybookConfig } from "@storybook/html-vite";

import { fileURLToPath } from "node:url";

const config: StorybookConfig = {
  // No usage data leaves the machine or the CI runner.
  core: { disableTelemetry: true },
  framework: { name: "@storybook/html-vite", options: {} },
  // The stories live beside the code they show, in the commander plugin.
  stories: ["../../../plugins/commander/scripts/day/stories/*.stories.ts"],
  viteFinal: (vite) => ({
    ...vite,
    resolve: {
      ...vite.resolve,
      alias: {
        ...vite.resolve?.alias,
        // The pages as scripts/pages.ts rendered them. See that file.
        "day-report-pages": fileURLToPath(
          new URL("../.generated/pages.json", import.meta.url),
        ),
      },
    },
  }),
};

export default config;
