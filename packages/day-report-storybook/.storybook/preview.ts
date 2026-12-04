import type { Preview } from "@storybook/html-vite";

const preview: Preview = {
  parameters: {
    // Each story is a whole document in a frame, so it needs the full canvas.
    layout: "fullscreen",
  },
};

export default preview;
