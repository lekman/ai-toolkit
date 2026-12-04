/**
 * Show a rendered day page, or one part of it, in a story.
 *
 * A page is a whole HTML document with its own styles and tab script, so it
 * goes into a frame and cannot pick up Storybook's styles. The pages come from
 * packages/day-report-storybook/scripts/pages.system.ts, which renders the made-up
 * fixtures with the plugin's own functions.
 */
import pages from "day-report-pages";

export type PageName = keyof typeof pages;

/**
 * Space around a part, so it does not touch the frame's edge. A section is
 * shown whichever tab it belongs to, because a part has no tab bar.
 */
const PART_STYLE = `<style>body{padding:24px 0}section[data-tab]{display:block!important}</style>`;

/**
 * Which part of a page to show: a CSS selector, or the sections whose heading
 * starts with the given words. A section has no id or class of its own, so
 * its heading is its name.
 */
export type Part = string | { heading: string };

const label = (part: Part) =>
  typeof part === "string" ? part : `section "${part.heading}"`;

const pick = (page: Document, part: Part): Element[] =>
  typeof part === "string"
    ? [...page.querySelectorAll(part)]
    : [...page.querySelectorAll("section")].filter((section) =>
        section.querySelector("h2")?.textContent?.startsWith(part.heading),
      );

/**
 * A frame with the page in it.
 * @param name Which rendered page to show.
 * @param part When given, only this part is shown, with the page's own head.
 * @returns The frame, ready for Storybook to place.
 */
export function frame(name: PageName, part?: Part): HTMLIFrameElement {
  const element = document.createElement("iframe");
  element.title = part ? `${name}: ${label(part)}` : name;
  element.style.cssText =
    "display:block;width:100%;border:0;height:100vh;background:#0b0c0f";

  // A whole page is loaded from its own address. Its tab script changes the
  // address, which a frame filled from text does not allow.
  if (!part) {
    element.src = `pages/${name}.html`;
    return element;
  }

  const page = new DOMParser().parseFromString(pages[name], "text/html");
  const parts = pick(page, part).map((p) => p.outerHTML);
  // The page's own script marks the tab that is open, so a part looks as it
  // does in the page.
  const scripts = [...page.querySelectorAll("body script")].map(
    (script) => script.outerHTML,
  );
  element.srcdoc = `<!doctype html><html lang="en"><head>${page.head.innerHTML}${PART_STYLE}</head><body>${
    parts.join("\n") || `<p>Nothing in this page matches ${label(part)}.</p>`
  }${scripts.join("")}</body></html>`;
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
