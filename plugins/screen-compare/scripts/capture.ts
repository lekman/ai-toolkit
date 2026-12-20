#!/usr/bin/env bun
/**
 * Take one full-page screenshot of every screen the pairs name.
 *
 *   bun capture.ts <work-dir> [--side reference|built] [--keep]
 *
 * Each side of compare.json is a zip or a folder of static pages, a list of
 * URLs, a Storybook, or images that already exist. Pages are opened at the
 * width compare.json sets, so the two columns of the report line up. The
 * images go to `<work-dir>/reference/` and `<work-dir>/built/`, and
 * `captures.json` records what was opened and when.
 *
 * `--keep` leaves a screen alone when its image exists, so a screen that was
 * captured by hand is not replaced. The last lines name the folders a
 * reviewer reads, each side's images and the source of its pages. Every screen is tried before the script
 * stops, and it exits 1 when any of them failed.
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium, type Page, type Response } from "playwright";

import {
  drawsBelow,
  emptyTail,
  growToContent,
  servePages,
} from "./browser.system.ts";
import { pagesRoot, targetUrl, unknownStories } from "./targets.ts";
import {
  imageFile,
  readWork,
  type Shot,
  shotsOf,
  type Side,
  type SideName,
  type Work,
} from "./work.ts";

interface Capture {
  at: string;
  from: string;
  height?: number;
  target: string;
}

const sides: readonly SideName[] = ["reference", "built"];
const args = process.argv.slice(2);
const sideIndex = args.indexOf("--side");
const workArgument = args.find(
  (arg, i) =>
    !arg.startsWith("--") && (sideIndex === -1 || i !== sideIndex + 1),
);
const onlySide = sideIndex === -1 ? undefined : args[sideIndex + 1];
if (
  !workArgument ||
  (sideIndex !== -1 && !sides.includes(onlySide as SideName))
) {
  console.error(
    "usage: capture.ts <work-dir> [--side reference|built] [--keep]",
  );
  process.exit(2);
}
const keep = args.includes("--keep");
const work = readWork(workArgument);
const failures: string[] = [];
const capturesPath = join(work.directory, "captures.json");
const captures = earlierCaptures();
/** Where the pages of a zip or a folder are, once they are unpacked. */
const pagesFolders: Partial<Record<SideName, string>> = {};
const sourceProblems: Partial<Record<SideName, string>> = {};

/** What an earlier run recorded, or nothing when this is the first run. */
function earlierCaptures(): Record<string, Record<string, Capture>> {
  try {
    return JSON.parse(readFileSync(capturesPath, "utf8")) as Record<
      string,
      Record<string, Capture>
    >;
  } catch {
    return {};
  }
}

/**
 * Put a finished image in place of the screen's earlier one, in any format.
 * The earlier image stays until the new one is complete on disk.
 */
function replaceImage(
  sideName: SideName,
  name: string,
  finished: string,
  type: string,
): void {
  for (;;) {
    const old = imageFile(work.directory, sideName, name);
    if (old === null) break;
    rmSync(old);
  }
  renameSync(finished, join(work.directory, sideName, `${name}${type}`));
}

/** Where an image is written before it replaces the earlier one. */
function unfinished(sideName: SideName, name: string, type: string): string {
  return join(work.directory, sideName, `.${name}.new${type}`);
}

function record(sideName: SideName, shot: Shot, capture: Capture): void {
  captures[sideName] = { ...captures[sideName], [shot.name]: capture };
  console.log(`${sideName}/${shot.name}\t${capture.height ?? ""}`);
}

/** Copy images that already exist into the side's folder. */
function takeImages(sideName: SideName, side: Side, shots: Shot[]): void {
  for (const shot of shots) {
    const own = join(work.directory, sideName);
    if (side.path === undefined || resolve(work.directory, side.path) === own) {
      if (imageFile(work.directory, sideName, shot.name) === null) {
        failures.push(`${sideName}/${shot.name}: no image in ${own}`);
      }
      continue;
    }
    const folder = resolve(work.directory, side.path);
    try {
      const from = [
        shot.target,
        ...[".png", ".jpg", ".jpeg"].map((type) => `${shot.target}${type}`),
      ]
        .map((name) => join(folder, name))
        .find((path) => existsSync(path) && extname(path) !== "");
      if (from === undefined) {
        throw new Error(`no image "${shot.target}" in ${folder}`);
      }
      const type = extname(from).toLowerCase();
      const copy = unfinished(sideName, shot.name, type);
      copyFileSync(from, copy);
      replaceImage(sideName, shot.name, copy, type);
      record(sideName, shot, {
        at: new Date().toISOString(),
        from,
        target: shot.target,
      });
    } catch (error) {
      failures.push(`${sideName}/${shot.name}: ${(error as Error).message}`);
    }
  }
}

/** Unpack a zip into the work directory and return the folder it filled. */
function unpack(sideName: SideName, zip: string): string {
  const into = join(work.directory, "unpacked", sideName);
  rmSync(into, { force: true, recursive: true });
  mkdirSync(into, { recursive: true });
  const result = Bun.spawnSync(["unzip", "-oq", zip, "-d", into]);
  if (result.exitCode !== 0) {
    throw new Error(
      `unzip could not unpack ${zip}: ${result.stderr.toString().trim()}`,
    );
  }
  return into;
}

/** Where a zip's or folder's pages are served from, or nothing for other kinds. */
function pagesFolder(sideName: SideName, side: Side): string | undefined {
  if (side.kind !== "zip" && side.kind !== "folder") return undefined;
  const given = resolve(work.directory, side.path ?? "");
  if (!existsSync(given)) throw new Error(`${given} does not exist`);
  const top = side.kind === "zip" ? unpack(sideName, given) : given;
  const root = pagesRoot(
    readdirSync(top, { withFileTypes: true }).map((entry) => ({
      folder: entry.isDirectory(),
      name: entry.name,
    })),
    side.root,
  );
  const folder = join(top, root);
  if (!existsSync(folder)) throw new Error(`${folder} does not exist`);
  return folder;
}

async function checkStories(side: Side, shots: Shot[]): Promise<void> {
  const address = `${(side.url ?? "").replace(/\/+$/, "")}/index.json`;
  let index: unknown;
  try {
    const response = await fetch(address);
    if (!response.ok) throw new Error(`it answered ${response.status}`);
    index = await response.json();
  } catch (error) {
    throw new Error(
      `Could not read ${address}: ${(error as Error).message}. Is the Storybook running?`,
      { cause: error },
    );
  }
  const unknown = unknownStories(
    index,
    shots.map((shot) => shot.target),
  );
  if (unknown.length > 0) throw new Error(unknown.join("\n"));
}

/** Playwright resolves a navigation that the server answered with an error. */
function refuseError(response: null | Response): void {
  if (response && response.status() >= 400) {
    throw new Error(`${response.url()} answered ${response.status()}`);
  }
}

/**
 * Bring the page to the state the screen asks for. Every screen of a side
 * has its own page in one browser context, so local storage stays for the
 * screens after it, until a `clearStorage` step. Session storage belongs to
 * one page and ends with the screen.
 */
async function runSteps(
  page: Page,
  side: Side,
  shot: Shot,
  served: string | undefined,
): Promise<void> {
  const timeout = 10_000;
  for (const [i, step] of shot.steps.entries()) {
    try {
      if ("clearStorage" in step) {
        await page.evaluate(() => {
          localStorage.clear();
          sessionStorage.clear();
        });
        refuseError(await page.reload({ waitUntil: "load" }));
      } else if ("storage" in step || "sessionStorage" in step) {
        const session = "sessionStorage" in step;
        await page.evaluate(
          ({ session: inSession, values }) => {
            const store = inSession ? sessionStorage : localStorage;
            for (const [key, value] of Object.entries(values)) {
              store.setItem(key, value);
            }
          },
          { session, values: session ? step.sessionStorage : step.storage },
        );
        refuseError(await page.reload({ waitUntil: "load" }));
      } else if ("click" in step) {
        await page.click(step.click, { timeout });
      } else if ("fill" in step) {
        await page.fill(step.fill, step.value, { timeout });
      } else if ("press" in step) {
        await page.keyboard.press(step.press);
      } else if ("goto" in step) {
        refuseError(
          await page.goto(targetUrl(side, step.goto, served), {
            timeout: 30_000,
            waitUntil: "load",
          }),
        );
      } else if ("wait" in step) {
        await page.waitForTimeout(step.wait);
      } else {
        await page.waitForSelector(step.waitFor, { timeout });
      }
    } catch (error) {
      throw new Error(
        `step ${i + 1} (${Object.keys(step)[0]}) failed: ${(error as Error).message.split("\n")[0]}`,
        { cause: error },
      );
    }
  }
  if (shot.steps.length > 0) await page.waitForTimeout(side.wait);
}

async function shoot(
  current: Work,
  sideName: SideName,
  side: Side,
  shots: Shot[],
): Promise<void> {
  const problem = sourceProblems[sideName];
  if (problem !== undefined) throw new Error(problem);
  const folder = pagesFolders[sideName];
  if (side.kind === "storybook") await checkStories(side, shots);
  const server = folder === undefined ? undefined : servePages(folder);
  const browser = await chromium.launch();
  try {
    const { width } = current.config;
    const context = await browser.newContext({
      colorScheme: "light",
      viewport: { height: 900, width },
    });
    for (const shot of shots) {
      const page = await context.newPage();
      try {
        const url = targetUrl(side, shot.target, server?.url);
        const response = await page
          .goto(url, { timeout: 30_000, waitUntil: "networkidle" })
          .catch(() => page.goto(url, { timeout: 30_000, waitUntil: "load" }));
        refuseError(response);
        await page.waitForTimeout(side.wait);
        await runSteps(page, side, shot, server?.url);
        if (side.hide.length > 0) {
          await page.addStyleTag({
            content: `${side.hide.join(",")}{visibility:hidden !important}`,
          });
        }
        const grown = await growToContent(page, width, 900);
        if (grown.hidden > 0) {
          throw new Error(
            `the page scrolls inside an element with ${grown.hidden} px more than the script could show. Capture it by hand`,
          );
        }
        const image = unfinished(sideName, shot.name, ".png");
        await page.screenshot({ fullPage: true, path: image });
        if (grown.changed) {
          const measure = await context.newPage();
          const { height: size, share: empty } = await emptyTail(
            measure,
            image,
          ).finally(() => measure.close());
          if (empty > 0.5 && !(await drawsBelow(page, size * (1 - empty)))) {
            rmSync(image);
            throw new Error(
              `the page scrolls inside an element, and the lower ${Math.round(empty * 100)}% of the image came out empty. The image was not saved. Capture it by hand`,
            );
          }
        }
        replaceImage(sideName, shot.name, image, ".png");
        const height = await page.evaluate(
          () => document.documentElement.scrollHeight,
        );
        record(sideName, shot, {
          at: new Date().toISOString(),
          from: url,
          height,
          target: shot.target,
        });
      } catch (error) {
        failures.push(`${sideName}/${shot.name}: ${(error as Error).message}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
    server?.stop();
  }
}

for (const sideName of sides) {
  if (onlySide !== undefined && onlySide !== sideName) continue;
  const side = work.config[sideName];
  mkdirSync(join(work.directory, sideName), { recursive: true });
  if (side.kind === "zip" || side.kind === "folder") {
    // The reviewers read the pages' source, also when every image is kept.
    try {
      pagesFolders[sideName] = pagesFolder(sideName, side);
    } catch (error) {
      sourceProblems[sideName] = (error as Error).message;
    }
  }
  const shots = shotsOf(work.config, sideName).filter(
    (shot) => !keep || imageFile(work.directory, sideName, shot.name) === null,
  );
  if (shots.length === 0) continue;
  try {
    if (side.kind === "images") takeImages(sideName, side, shots);
    else await shoot(work, sideName, side, shots);
  } catch (error) {
    failures.push(`${sideName}: ${(error as Error).message}`);
  }
}
writeFileSync(capturesPath, `${JSON.stringify(captures, null, 2)}\n`);

for (const sideName of sides) {
  if (onlySide !== undefined && onlySide !== sideName) continue;
  console.log(`${sideName} images: ${join(work.directory, sideName)}`);
  const folder = pagesFolders[sideName];
  const problem = sourceProblems[sideName];
  if (folder !== undefined) console.log(`${sideName} source: ${folder}`);
  if (problem !== undefined) {
    console.log(`${sideName} source: none, because ${problem}`);
  }
}

if (failures.length > 0) {
  console.error(["These screens have no new image:", ...failures].join("\n"));
  process.exit(1);
}
