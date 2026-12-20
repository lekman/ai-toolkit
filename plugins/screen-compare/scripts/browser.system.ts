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

/**
 * Grow the viewport until a page that scrolls inside one tall element, and
 * not in the window, shows all of its content. A full-page screenshot then
 * holds the whole screen. Small scrolling boxes, such as a list with its
 * own scroll bar, are left as they are.
 * @param page - The page, already loaded.
 * @param width - The viewport width, which stays the same.
 * @param height - The viewport height to start from.
 * @returns The viewport height the page ended with, and how many pixels are
 *   still hidden because the page is taller than the script will grow.
 */
export async function growToContent(
  page: Page,
  width: number,
  height: number,
): Promise<{ height: number; hidden: number }> {
  const hidden = () =>
    page.evaluate(() => {
      let most = 0;
      for (const element of Array.from(document.querySelectorAll("*"))) {
        if (element === document.documentElement || element === document.body) {
          continue;
        }
        if (element.clientHeight < window.innerHeight / 2) continue;
        if (!/auto|scroll/.test(getComputedStyle(element).overflowY)) continue;
        most = Math.max(most, element.scrollHeight - element.clientHeight);
      }
      return most;
    });
  let current = height;
  let left = await hidden();
  for (let round = 0; round < 6 && left > 0; round++) {
    // A page taller than this is reported and not captured cropped.
    if (current + left > 30_000) return { height: current, hidden: left };
    const before = current;
    current += left;
    await page.setViewportSize({ height: current, width });
    await page.waitForTimeout(250);
    const now = await hidden();
    if (now >= left) {
      // The element did not grow with the viewport, so more height shows
      // nothing more of it.
      current = before;
      await page.setViewportSize({ height: current, width });
      break;
    }
    left = now;
  }
  return { height: current, hidden: 0 };
}
