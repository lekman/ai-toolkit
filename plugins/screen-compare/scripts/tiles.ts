#!/usr/bin/env bun
/**
 * Cut every captured image into readable tiles for the review.
 *
 *   bun tiles.ts <work-dir> [--height 1000]
 *
 * A model, like an image viewer, shrinks a page several thousand pixels tall
 * until its text cannot be read. Tiles keep it at full size. Each tile is
 * `<work-dir>/tiles/<side>/<name>-NN.jpg`, NN from 00 down the page. The two
 * sides stay in separate folders because they can share names.
 */

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

import { showImage } from "./browser.system.ts";
import { imageFile, missingImages, readWork, shotsOf } from "./work.ts";

const args = process.argv.slice(2);
const heightIndex = args.indexOf("--height");
const tileHeight = heightIndex === -1 ? 1000 : Number(args[heightIndex + 1]);
const workArgument = args.find(
  (arg, i) =>
    !arg.startsWith("--") && (heightIndex === -1 || i !== heightIndex + 1),
);
if (!workArgument || !Number.isInteger(tileHeight) || tileHeight < 200) {
  console.error("usage: tiles.ts <work-dir> [--height 1000]");
  process.exit(2);
}
const work = readWork(workArgument);
const missing = missingImages(work);
if (missing.length > 0) {
  console.error(
    ["Run capture.ts first. These screens have no image:", ...missing].join(
      "\n",
    ),
  );
  process.exit(1);
}

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { height: 900, width: work.config.width },
});
for (const side of ["reference", "built"] as const) {
  const folder = join(work.directory, "tiles", side);
  rmSync(folder, { force: true, recursive: true });
  mkdirSync(folder, { recursive: true });
  for (const shot of shotsOf(work.config, side)) {
    const image = imageFile(work.directory, side, shot.name) as string;
    const { height, width } = await showImage(page, image);
    for (let top = 0, n = 0; top < height; top += tileHeight, n += 1) {
      const path = join(
        folder,
        `${shot.name}-${String(n).padStart(2, "0")}.jpg`,
      );
      await page.screenshot({
        clip: {
          height: Math.min(tileHeight, height - top),
          width,
          x: 0,
          y: top,
        },
        fullPage: true,
        path,
        quality: 85,
        type: "jpeg",
      });
      console.log(path);
    }
  }
}
await browser.close();
