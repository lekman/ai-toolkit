#!/usr/bin/env bun
/**
 * Build the side-by-side report from a work directory.
 *
 *   bun report.ts <work-dir> [--single] [--image-width N]
 *
 * By default the report is the folder `<work-dir>/report/`, with index.html
 * and the screenshots as JPEG beside it, so the folder can be shared or
 * served as it is. With `--single` it is one file,
 * `<work-dir>/report/single.html`, with the images inside it, for a place
 * that takes one HTML file. `--image-width` scales the images, to the
 * capture width by default and to 900 px in a single file.
 *
 * A pair without findings shows as not reviewed. The script names those
 * pairs and still writes the report.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

import { showImage } from "./browser.system.ts";
import { renderReport, totalsLine } from "./render.ts";
import {
  imageFile,
  missingImages,
  readWork,
  shotsOf,
  type SideName,
  unchecked,
  unreviewed,
} from "./work.ts";

const args = process.argv.slice(2);
const widthIndex = args.indexOf("--image-width");
const workArgument = args.find(
  (arg, i) =>
    !arg.startsWith("--") && (widthIndex === -1 || i !== widthIndex + 1),
);
const single = args.includes("--single");
if (!workArgument) {
  console.error("usage: report.ts <work-dir> [--single] [--image-width N]");
  process.exit(2);
}
const work = readWork(workArgument);
const imageWidth =
  widthIndex === -1
    ? single
      ? Math.min(900, work.config.width)
      : work.config.width
    : Number(args[widthIndex + 1]);
if (!Number.isInteger(imageWidth) || imageWidth < 200 || imageWidth > 3840) {
  console.error("--image-width must be a whole number from 200 to 3840");
  process.exit(2);
}
const missing = missingImages(work);
if (missing.length > 0) {
  console.error(
    ["Run capture.ts first. These screens have no image:", ...missing].join(
      "\n",
    ),
  );
  process.exit(1);
}

const folder = join(work.directory, "report");
// A folder report is built beside the old one and swapped in at the end, so
// a run that fails leaves the earlier report whole.
const building = join(work.directory, "report.new");
const sides: readonly SideName[] = ["reference", "built"];
const sources = new Map<string, string>();
rmSync(building, { force: true, recursive: true });
if (!single) {
  for (const side of sides)
    mkdirSync(join(building, side), { recursive: true });
}
mkdirSync(folder, { recursive: true });

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { height: 600, width: imageWidth },
  });
  for (const side of sides) {
    for (const shot of shotsOf(work.config, side)) {
      const image = imageFile(work.directory, side, shot.name) as string;
      const { height, width } = await showImage(page, image, imageWidth);
      // The clip keeps a short image from taking the rest of the window.
      const jpeg = await page.screenshot({
        clip: { height, width, x: 0, y: 0 },
        fullPage: true,
        quality: 80,
        type: "jpeg",
      });
      if (single) {
        sources.set(
          `${side}/${shot.name}`,
          `data:image/jpeg;base64,${jpeg.toString("base64")}`,
        );
      } else {
        writeFileSync(join(building, side, `${shot.name}.jpg`), jpeg);
        sources.set(
          `${side}/${shot.name}`,
          `${side}/${encodeURIComponent(shot.name)}.jpg`,
        );
      }
    }
  }
} finally {
  await browser.close();
}

/** The earliest capture time on record, for the line under the heading. */
function capturedLine(): string {
  const path = join(work.directory, "captures.json");
  const width = `Screens are ${work.config.width} px wide.`;
  if (!existsSync(path)) return width;
  const captures = JSON.parse(readFileSync(path, "utf8")) as Record<
    string,
    Record<string, { at?: string }>
  >;
  const times = Object.values(captures)
    .flatMap((side) => Object.values(side).map((capture) => capture.at ?? ""))
    .filter((at) => at !== "")
    .sort();
  const [first] = times;
  return first === undefined
    ? width
    : `Captured from ${first.slice(0, 16).replace("T", " ")} UTC. ${width}`;
}

const html = renderReport(work, {
  captured: capturedLine(),
  image: (side, name) => sources.get(`${side}/${name}`) ?? null,
  link: !single,
});
const out = join(folder, single ? "single.html" : "index.html");
if (single) {
  writeFileSync(out, html);
} else {
  writeFileSync(join(building, "index.html"), html);
  for (const entry of [...sides, "index.html"]) {
    rmSync(join(folder, entry), { force: true, recursive: true });
    renameSync(join(building, entry), join(folder, entry));
  }
  rmSync(building, { force: true, recursive: true });
}

console.log(single ? out : folder);
const line = totalsLine(work);
if (line !== "") console.log(line);
const open = unreviewed(work);
if (open.length > 0) console.log(`Not reviewed yet: ${open.join(", ")}`);
const left = unchecked(work);
if (left.length > 0) {
  console.log(`Earlier points not checked yet: ${left.join(", ")}`);
}
if (single) {
  const megabytes = statSync(out).size / 1024 / 1024;
  console.log(`${megabytes.toFixed(1)} MB`);
  if (megabytes > 15) {
    console.log(
      "A page that takes one file often has a size limit near 16 MB. Run again with a smaller --image-width.",
    );
  }
}
