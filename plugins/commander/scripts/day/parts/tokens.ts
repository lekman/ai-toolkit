/** The design values of the day pages: colours, type and spacing. Dark only. */
import { css } from "./css.ts";

export const tokens = css`
  /* The day pages of /commander:brief and /commander:wrap. Dark only. Tokens from lekman.com: src/styles/global.css, the .dark set of the Redesign 2026 layer. */
  :root {
    --bg: #0a0a0a;
    --bg-2: #0d0f13;
    --surface: #16181d;
    --surface-card: #131519;
    --ink: #f1f2f4;
    --ink-2: #9aa0aa;
    --ink-3: #7e838d;
    --ink-body: #b4b9c3;
    --line: #23262d;
    --line-soft: #1e2128;
    --line-strong: #3a3e47;
    --grid: rgba(255, 255, 255, 0.035);
    --accent: #ff4646;
    --ok: #4cc38a;
    --warn: #e0a43a;
    --bad: #ff6b6b;
    --header-bg: rgba(13, 15, 19, 0.86);
    --font-display: "Geist", system-ui, -apple-system, sans-serif;
    --font-mono: "Geist Mono", ui-monospace, monospace;
    color-scheme: dark;
  }
`;
