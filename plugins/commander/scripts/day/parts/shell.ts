/** The document around a page: its head with every style, and the fixed bar at the top. */
import { esc } from "../html.ts";
import { STYLES } from "./styles.ts";

/** What a page shows in its fixed header. */
export interface Look {
  /** The name beside the logo. */
  brand: string;
  /** True when img/logo.png sits beside the page. */
  logo: boolean;
}

/**
 * The head of a page: its title, the fonts and every style.
 * @param title The browser tab's title.
 * @param js True for a page with tabs, which hides the tabs that are not open.
 * @returns The head element.
 */
export const head = (title: string, js: boolean) => `<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
${js ? `<script>document.documentElement.classList.add("js")</script>\n` : ""}<style>${STYLES}</style>
</head>`;

/**
 * A whole page.
 * @param input What the page holds.
 * @param input.title The browser tab's title.
 * @param input.stamp The words at the right of the top bar.
 * @param input.look The name and logo in the top bar.
 * @param input.home Where the name in the top bar leads.
 * @param input.logo The logo's address, or an empty string for none.
 * @param input.js True for a page with tabs.
 * @param input.body The markup under the top bar.
 * @returns The page as one HTML document.
 */
export function shell(input: {
  title: string;
  stamp: string;
  look: Look;
  home: string;
  logo: string;
  js: boolean;
  body: string;
}): string {
  return `<!doctype html>
<html lang="en">
${head(input.title, input.js)}
<body>
<nav class="top"><div class="wrap"><a class="home" href="${esc(input.home)}">${
    input.logo ? `<img src="${esc(input.logo)}" alt="">` : ""
  }<span class="name">${esc(input.look.brand)}</span></a><span class="stamp">${esc(input.stamp)}</span></div></nav>
${input.body}
</body>
</html>
`;
}
