/**
 * Save a picture of every story to pictures/<story id>.png, from the built
 * Storybook in storybook-static/. Later changes to the format are compared
 * with these pictures.
 *
 *   bun run build && bun run pictures
 *
 * With --out <folder> the pictures go to that folder, which is how
 * compare.system.ts gets new pictures without replacing the saved ones.
 *
 * It drives a Chrome that is already installed. Set CHROME_PATH when Chrome
 * is not in one of the usual places. The run fails when a story shows
 * nothing, so a story whose part no longer exists is found here.
 */
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import puppeteer from "puppeteer-core";

const root = join(import.meta.dir, "..");
const site = join(root, "storybook-static");
const outAt = process.argv.indexOf("--out");
const out =
  outAt > 0 && process.argv[outAt + 1]
    ? resolve(process.argv[outAt + 1]!)
    : join(root, "pictures");

const chrome = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((path) => path && existsSync(path));
if (!chrome) {
  console.error("pictures: no Chrome found. Set CHROME_PATH to its binary.");
  process.exit(1);
}
if (!existsSync(join(site, "index.json"))) {
  console.error("pictures: no built Storybook. Run 'bun run build' first.");
  process.exit(1);
}

const index = JSON.parse(readFileSync(join(site, "index.json"), "utf8")) as {
  entries: Record<string, { id: string; type: string }>;
};
const stories = Object.values(index.entries)
  .filter((entry) => entry.type === "story")
  .map((entry) => entry.id)
  .sort();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: async (request) => {
    const path = new URL(request.url).pathname;
    const file = Bun.file(join(site, path === "/" ? "index.html" : path));
    return (await file.exists())
      ? new Response(file)
      : new Response("Not found", { status: 404 });
  },
});

rmSync(out, { force: true, recursive: true });
mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  args: ["--hide-scrollbars", "--no-sandbox"],
  executablePath: chrome,
  headless: true,
});
const empty: string[] = [];
try {
  const page = await browser.newPage();
  // A low window, so a picture is as tall as its story and no taller.
  await page.setViewport({ deviceScaleFactor: 1, height: 200, width: 1280 });
  for (const id of stories) {
    await page.goto(
      `http://127.0.0.1:${server.port}/iframe.html?id=${id}&viewMode=story`,
      { waitUntil: "networkidle0" },
    );
    await page.waitForSelector("#storybook-root iframe");
    // The story's frame holds the page. Wait for its fonts, then make the
    // frame as tall as its content so the picture holds all of it.
    const text = await page.evaluate(async () => {
      const frame = document.querySelector<HTMLIFrameElement>(
        "#storybook-root iframe",
      )!;
      const inner = frame.contentDocument!;
      if (inner.readyState !== "complete")
        await new Promise((done) => frame.addEventListener("load", done));
      await frame.contentDocument!.fonts.ready;
      const doc = frame.contentDocument!;
      const parts = doc.body.querySelectorAll("body > :not(script)");
      const last = parts[parts.length - 1];
      const bottom = last ? last.getBoundingClientRect().bottom : 0;
      frame.style.height = `${Math.ceil(Math.max(bottom + 24, doc.body.scrollHeight))}px`;
      return doc.body.textContent ?? "";
    });
    if (text.includes("This part has nothing to show")) empty.push(id);
    await page.screenshot({ fullPage: true, path: join(out, `${id}.png`) });
  }
} finally {
  await browser.close();
  await server.stop(true);
}

if (empty.length) {
  console.error(`pictures: these stories show nothing: ${empty.join(", ")}`);
  process.exit(1);
}
console.log(`day-report-storybook: saved ${stories.length} pictures`);
