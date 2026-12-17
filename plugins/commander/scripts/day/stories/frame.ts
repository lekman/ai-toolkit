/**
 * Show a whole day page, or one part of it, in a story.
 *
 * A page is a whole HTML document with its own styles and tab script, so it
 * goes into a frame and cannot pick up Storybook's styles. A story of a part
 * calls the part's function with a made-up day and shows the result with
 * part(). A story of a whole page shows a page that
 * packages/day-report-storybook/scripts/pages.system.ts rendered, with
 * frame().
 */
import type { days } from "../fixtures/variants.ts";

import { head } from "../parts/shell.ts";

/** The whole pages that pages.system.ts renders. */
export type PageName = "index" | "indexEmpty" | keyof typeof days;

const FRAME_STYLE =
  "display:block;width:100%;border:0;height:100vh;background:#0b0c0f";

/**
 * Space around a part, so it does not touch the frame's edge. A section is
 * shown whichever tab it belongs to, because a part has no tab bar.
 */
const PART_STYLE = `<style>body{padding:24px 0}section[data-tab]{display:block!important}</style>`;

/**
 * A frame with a whole page in it. The page is loaded from its own address,
 * because its tab script changes the address, which a frame filled from text
 * does not allow.
 * @param name Which rendered page to show.
 * @param search The page's query, such as "?client=acme".
 * @returns The frame, ready for Storybook to place.
 */
export function frame(name: PageName, search = ""): HTMLIFrameElement {
  const element = document.createElement("iframe");
  element.title = name;
  element.style.cssText = FRAME_STYLE;
  element.src = `pages/${name}.html${search}`;
  return element;
}

/**
 * A frame with one part in it, under the head every day page has.
 * @param html The part's markup.
 * @returns The frame, ready for Storybook to place.
 */
export function part(html: string): HTMLIFrameElement {
  const element = document.createElement("iframe");
  element.title = "A part of a day page";
  element.style.cssText = FRAME_STYLE;
  element.srcdoc = `<!doctype html><html lang="en">${head("Part", true).replace("</head>", `${PART_STYLE}</head>`)}<body>${
    html || "<p>This part has nothing to show for this day.</p>"
  }</body></html>`;
  // A part is as tall as its content, not as tall as the window.
  element.addEventListener("load", () => {
    const shown = element.contentDocument?.body.querySelectorAll(
      "body > :not(script)",
    );
    const last = shown?.[shown.length - 1];
    if (last)
      element.style.height = `${Math.ceil(last.getBoundingClientRect().bottom) + 24}px`;
  });
  return element;
}
