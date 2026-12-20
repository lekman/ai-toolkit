/**
 * The parts that need a real browser or a real server: serving a folder of
 * pages on this machine, and loading an image to cut or scale it.
 */

import type { Page } from "playwright";

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";

/** A running server and how to stop it. */
export interface PagesServer {
  stop(): void;
  url: string;
}

/**
 * Serve a folder on 127.0.0.1 at a free port. Only files inside the folder
 * are served. The real path is compared, so a symbolic link in an unpacked
 * package cannot point outside it.
 * @param folder - The folder that holds the pages.
 * @returns The server's address, without a trailing slash, and its stop.
 */
export function servePages(folder: string): PagesServer {
  const root = realpathSync(resolve(folder));
  const server = Bun.serve({
    fetch(request) {
      const pathname = decodeURIComponent(new URL(request.url).pathname);
      let requested = resolve(join(root, pathname));
      if (existsSync(requested) && statSync(requested).isDirectory()) {
        requested = join(requested, "index.html");
      }
      if (!existsSync(requested)) return new Response("", { status: 404 });
      const path = realpathSync(requested);
      if (!path.startsWith(root + sep)) {
        return new Response("", { status: 404 });
      }
      return new Response(Bun.file(path));
    },
    hostname: "127.0.0.1",
    port: 0,
  });
  return {
    stop: () => void server.stop(true),
    url: `http://127.0.0.1:${server.port}`,
  };
}

/**
 * Show one image alone on a page, at its own size or scaled to a width.
 * @param page - A browser page.
 * @param image - The image file.
 * @param width - The width to scale to, or none for the image's own size.
 * @returns The size the image has on the page.
 */
export async function showImage(
  page: Page,
  image: string,
  width?: number,
): Promise<{ height: number; width: number }> {
  const type = extname(image).toLowerCase() === ".png" ? "png" : "jpeg";
  const uri = `data:image/${type};base64,${readFileSync(image).toString("base64")}`;
  const style =
    width === undefined ? "display:block" : `display:block;width:${width}px`;
  await page.setContent(
    `<html><body style="margin:0"><img id="i" src="${uri}" style="${style}"></body></html>`,
    { waitUntil: "load" },
  );
  return page.$eval("#i", (element) => {
    const box = element.getBoundingClientRect();
    return { height: Math.round(box.height), width: Math.round(box.width) };
  });
}

/** The tallest page the script captures. */
const tallest = 30_000;

/**
 * How many pixels the tall scrolling elements of a page hide, in the page
 * and in its frames. Small scrolling boxes, such as a list with its own
 * scroll bar, do not count. `tall` is a fixed number of pixels, because an
 * element measured against a window that has grown looks small and would be
 * missed.
 */
async function hiddenPixels(page: Page, tall: number): Promise<number> {
  const found = await Promise.all(
    page.frames().map((frame) =>
      frame
        .evaluate(
          ({ inFrame, least }) => {
            const root = document.scrollingElement;
            let most = 0;
            for (const element of Array.from(document.querySelectorAll("*"))) {
              if (element === root || element === document.body) continue;
              if (element.clientHeight < least) continue;
              const { overflowY } = getComputedStyle(element);
              if (!/auto|scroll/.test(overflowY)) continue;
              most = Math.max(
                most,
                element.scrollHeight - element.clientHeight,
              );
            }
            if (inFrame && root && window.innerHeight >= least) {
              most = Math.max(most, root.scrollHeight - window.innerHeight);
            }
            return most;
          },
          { inFrame: frame !== page.mainFrame(), least: tall },
        )
        // A frame that went away while the page settled hides nothing.
        .catch(() => 0),
    ),
  );
  return Math.max(0, ...found);
}

/**
 * Give every tall scrolling element, and every element around it, the
 * height of its content. This is for a page whose scrolling element has a
 * height of its own and does not follow the window.
 */
async function expandScrollers(page: Page, tall: number): Promise<void> {
  // Inner frames first, so an outer frame measures the height they end with.
  for (const frame of page.frames().reverse()) {
    const inFrame = frame !== page.mainFrame();
    const height = await frame
      .evaluate((least) => {
        const set = (element: Element, styles: Record<string, string>) => {
          if (!(element instanceof HTMLElement)) return;
          for (const [name, value] of Object.entries(styles)) {
            element.style.setProperty(name, value, "important");
          }
        };
        const scrollers = Array.from(document.querySelectorAll("*")).filter(
          (element) =>
            element.clientHeight >= least &&
            element.scrollHeight > element.clientHeight &&
            /auto|scroll/.test(getComputedStyle(element).overflowY),
        );
        for (const scroller of scrollers) {
          for (
            let element: Element | null = scroller;
            element;
            element = element.parentElement
          ) {
            set(element, {
              "flex-shrink": "0",
              height: "auto",
              "max-height": "none",
              overflow: "visible",
            });
          }
        }
        return document.documentElement.scrollHeight;
      }, tall)
      .catch(() => 0);
    if (!inFrame || height === 0) continue;
    const holder = await frame.frameElement().catch(() => null);
    await holder?.evaluate(
      (node, { least, size }) => {
        const element = node as HTMLElement;
        if (element.clientHeight < least || element.clientHeight >= size) {
          return;
        }
        element.style.setProperty("height", `${size}px`, "important");
        for (
          let around = element.parentElement;
          around;
          around = around.parentElement
        ) {
          around.style.setProperty("height", "auto", "important");
          around.style.setProperty("max-height", "none", "important");
          around.style.setProperty("overflow", "visible", "important");
        }
      },
      { least: tall, size: height },
    );
  }
  await page.waitForTimeout(250);
}

/**
 * Make a page that scrolls inside one tall element, and not in the window,
 * show all of its content, so that a full-page screenshot holds the whole
 * screen. The window grows first, which leaves the page's own layout as it
 * is. When the element does not follow the window, the window goes back and
 * the element itself is made as tall as its content.
 * @param page - The page, already loaded.
 * @param width - The viewport width, which stays the same.
 * @param height - The viewport height to start from.
 * @returns Whether the page was changed, and how many pixels are still
 *   hidden because neither way showed them.
 */
export async function growToContent(
  page: Page,
  width: number,
  height: number,
): Promise<{ changed: boolean; hidden: number }> {
  const tall = height / 2;
  let current = height;
  let left = await hiddenPixels(page, tall);
  if (left === 0) return { changed: false, hidden: 0 };
  for (let round = 0; round < 6 && current + left <= tallest; round++) {
    current += left;
    await page.setViewportSize({ height: current, width });
    await page.waitForTimeout(250);
    const now = await hiddenPixels(page, tall);
    if (now === 0) return { changed: true, hidden: 0 };
    // An element that takes only part of the added height would leave the
    // rest of the window empty.
    if (now > left / 4) break;
    left = now;
  }
  await page.setViewportSize({ height, width });
  await page.waitForTimeout(250);
  await expandScrollers(page, tall);
  // Content in a fixed layer adds nothing to the page's height, so the
  // window has to reach its end.
  const { bottom, scrolls } = await page.evaluate(() => ({
    bottom: Math.ceil(
      Math.max(
        ...Array.from(document.querySelectorAll("*")).map((element) =>
          getComputedStyle(element).overflowY === "visible"
            ? element.getBoundingClientRect().bottom + window.scrollY
            : 0,
        ),
      ),
    ),
    scrolls: document.documentElement.scrollHeight,
  }));
  if (Math.max(bottom, scrolls) > tallest) {
    return { changed: true, hidden: Math.max(bottom, scrolls) - height };
  }
  if (bottom > scrolls) {
    await page.setViewportSize({ height: bottom, width });
    await page.waitForTimeout(250);
  }
  return { changed: true, hidden: await hiddenPixels(page, tall) };
}

/**
 * Whether an element with a look of its own starts at or below a height.
 * It tells a block of plain colour, whose rows all look the same, from
 * space that nothing fills.
 * @param page - The page, as it was when its image was taken.
 * @param from - The height in pixels from the top of the page.
 * @returns True when the page draws something from there on.
 */
export async function drawsBelow(page: Page, from: number): Promise<boolean> {
  return page.evaluate((start) => {
    const clear = /^(transparent|rgba\(.*, 0\))$/;
    return Array.from(document.body.querySelectorAll("*")).some((element) => {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return false;
      if (box.top + window.scrollY < start - 1) return false;
      const look = getComputedStyle(element);
      return (
        look.visibility === "visible" &&
        (!clear.test(look.backgroundColor) || look.backgroundImage !== "none")
      );
    });
  }, from);
}

/**
 * The part of an image, counted from the bottom, in which every row of
 * pixels is the same as the row above it. A window that grew past its
 * content ends like that, also when a coloured side column runs to the end.
 * @param page - A browser page to measure in.
 * @param image - The image file.
 * @returns The image's height, and the share of it from 0 to 1.
 */
export async function emptyTail(
  page: Page,
  image: string,
): Promise<{ height: number; share: number }> {
  await showImage(page, image);
  return page.$eval("#i", (element) => {
    const picture = element as HTMLImageElement;
    const { naturalHeight: height, naturalWidth: width } = picture;
    const strip = 1000;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context || height < 2) return { height, share: 0 };
    let last: null | Uint32Array = null;
    for (let end = height; end > 0; end -= strip) {
      const top = Math.max(0, end - strip);
      canvas.height = end - top;
      context.drawImage(picture, 0, -top);
      const pixels = new Uint32Array(
        context.getImageData(0, 0, width, end - top).data.buffer,
      );
      for (let row = end - top - 1; row >= 0; row--) {
        const line = pixels.slice(row * width, (row + 1) * width);
        const below = last;
        if (below && line.some((pixel, i) => pixel !== below[i])) {
          return { height, share: (height - (top + row + 1)) / height };
        }
        last = line;
      }
    }
    return { height, share: 1 };
  });
}
