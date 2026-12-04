/**
 * Show a rendered day page, or one part of it, in a story.
 *
 * A page is a whole HTML document with its own styles and tab script, so it
 * goes into a frame and cannot pick up Storybook's styles. The pages come from
 * packages/day-report-storybook/scripts/pages.ts, which renders the made-up
 * fixtures with the plugin's own functions.
 */
import pages from "day-report-pages";

export type PageName = keyof typeof pages;

/** Space around a part, so it does not touch the frame's edge. */
const PART_STYLE = `<style>body{padding:24px 0}</style>`;

/**
 * A frame with the page in it.
 * @param name Which rendered page to show.
 * @param selector When given, only the elements that match are shown, with the page's own head.
 * @returns The frame, ready for Storybook to place.
 */
export function frame(name: PageName, selector?: string): HTMLIFrameElement {
  const element = document.createElement("iframe");
  element.title = selector ? `${name}: ${selector}` : name;
  element.style.cssText =
    "display:block;width:100%;border:0;height:100vh;background:#0b0c0f";

  if (!selector) {
    element.srcdoc = pages[name];
    return element;
  }

  const page = new DOMParser().parseFromString(pages[name], "text/html");
  const parts = [...page.querySelectorAll(selector)].map((p) => p.outerHTML);
  element.srcdoc = `<!doctype html><html lang="en"><head>${page.head.innerHTML}${PART_STYLE}</head><body>${
    parts.join("\n") || `<p>Nothing in this page matches ${selector}.</p>`
  }</body></html>`;
  // A part is as tall as its content, not as tall as the window.
  element.addEventListener("load", () => {
    const last = element.contentDocument?.body.lastElementChild;
    if (last)
      element.style.height = `${Math.ceil(last.getBoundingClientRect().bottom) + 24}px`;
  });
  return element;
}
