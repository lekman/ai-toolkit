/**
 * Show a rendered day page, or one part of it, in a story.
 *
 * A story of a part that has a function of its own calls that function and
 * shows the result with part(). The other stories pick their part out of a
 * rendered page with frame().
 *
 * A page is a whole HTML document with its own styles and tab script, so it
 * goes into a frame and cannot pick up Storybook's styles. The pages come from
 * packages/day-report-storybook/scripts/pages.system.ts, which renders the made-up
 * fixtures with the plugin's own functions.
 */
import pages from "day-report-pages";

export type PageName = keyof typeof pages;

const FRAME_STYLE =
  "display:block;width:100%;border:0;height:100vh;background:#0b0c0f";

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
  element.style.cssText = FRAME_STYLE;

  // A whole page is loaded from its own address. Its tab script changes the
  // address, which a frame filled from text does not allow.
  if (!part) {
    element.src = `pages/${name}.html`;
    return element;
  }

  const page = new DOMParser().parseFromString(pages[name], "text/html");
  fill(
    element,
    page,
    pick(page, part)
      .map((p) => p.outerHTML)
      .join("\n") || `<p>Nothing in this page matches ${label(part)}.</p>`,
  );
  return element;
}

/**
 * A frame with one part in it. The story renders the part itself, from
 * made-up data, with the function the page uses.
 * @param name The rendered page that gives the frame its styles and its tab script.
 * @param html The part's markup.
 * @returns The frame, ready for Storybook to place.
 */
export function part(name: PageName, html: string): HTMLIFrameElement {
  const element = document.createElement("iframe");
  element.title = `${name}: a part`;
  element.style.cssText = FRAME_STYLE;
  fill(
    element,
    new DOMParser().parseFromString(pages[name], "text/html"),
    html,
  );
  return element;
}

/** Put markup into a frame, with a page's own head and scripts around it. */
function fill(element: HTMLIFrameElement, page: Document, html: string): void {
  // The page's own script marks the tab that is open, so a part looks as it
  // does in the page.
  const scripts = [...page.querySelectorAll("body script")].map(
    (script) => script.outerHTML,
  );
  element.srcdoc = `<!doctype html><html lang="en"><head>${page.head.innerHTML}${PART_STYLE}</head><body>${html}${scripts.join("")}</body></html>`;
  // A part is as tall as its content, not as tall as the window.
  element.addEventListener("load", () => {
    const shown = element.contentDocument?.body.querySelectorAll(
      "body > :not(script)",
    );
    const last = shown?.[shown.length - 1];
    if (last)
      element.style.height = `${Math.ceil(last.getBoundingClientRect().bottom) + 24}px`;
  });
}
