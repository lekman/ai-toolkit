/**
 * Turn a screen's target into the address the browser opens.
 *
 * Kept apart from capture.ts so the rules can be tested without a browser.
 */

import type { Side } from "./work.ts";

/**
 * The address of a story shown alone, without Storybook's own frame.
 * @param storybook - The Storybook's address.
 * @param id - The story id, as in the Storybook's index.json.
 * @returns The story's iframe address.
 */
export function storyUrl(storybook: string, id: string): string {
  return `${storybook.replace(/\/+$/, "")}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`;
}

/**
 * The address of a screen.
 * @param side - The side the screen belongs to.
 * @param target - The page path, URL or story id.
 * @param served - Where a zip's or folder's pages are served, without a trailing slash.
 * @returns The address to open.
 * @throws {Error} When the target cannot be opened for this kind of side.
 */
export function targetUrl(side: Side, target: string, served = ""): string {
  switch (side.kind) {
    case "folder":
    case "zip": {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) {
        throw new Error(
          `"${target}" is an address, but this side is a ${side.kind}. Give the page's path inside it`,
        );
      }
      return `${served}/${target.replace(/^\/+/, "")}`;
    }
    case "images":
      throw new Error(`An images side is not opened in a browser`);
    case "storybook":
      return storyUrl(side.url ?? "", target);
    case "urls": {
      if (/^https?:\/\//i.test(target)) return target;
      if (side.url === undefined) {
        throw new Error(
          `"${target}" is not a full address, and the side has no "url" to complete it with`,
        );
      }
      return new URL(
        target,
        side.url.endsWith("/") ? side.url : `${side.url}/`,
      ).toString();
    }
  }
}

/**
 * The story ids a Storybook does not have, each with the ids of the same
 * component when there are any, so a mistyped story name is easy to correct.
 * @param index - The parsed index.json of the Storybook.
 * @param ids - The story ids the pairs name.
 * @returns One line per unknown id, or none.
 */
export function unknownStories(index: unknown, ids: string[]): string[] {
  const entries =
    typeof index === "object" && index !== null
      ? ((index as { entries?: unknown; stories?: unknown }).entries ??
        (index as { stories?: unknown }).stories)
      : undefined;
  if (typeof entries !== "object" || entries === null) {
    return ["The Storybook's index.json lists no stories"];
  }
  const known = Object.keys(entries);
  return ids
    .filter((id) => !known.includes(id))
    .map((id) => {
      const component = id.split("--")[0] ?? id;
      const near = known.filter((other) => other.startsWith(`${component}--`));
      return near.length > 0
        ? `"${id}" is not a story. The component has: ${near.join(", ")}`
        : `"${id}" is not a story, and no story id starts with "${component}--"`;
    });
}

/**
 * The folder that holds the pages of an unpacked zip or a folder. A package
 * often has one folder at the top with everything in it.
 * @param entries - The names at the top of the folder, with whether each is a folder.
 * @param root - The side's own `root`, which wins when it is set.
 * @returns The folder to serve, relative to the top, or "" for the top.
 */
export function pagesRoot(
  entries: { folder: boolean; name: string }[],
  root?: string,
): string {
  if (root !== undefined) return root;
  const visible = entries.filter(
    (entry) => !entry.name.startsWith(".") && entry.name !== "__MACOSX",
  );
  const [only] = visible;
  return visible.length === 1 && only?.folder ? only.name : "";
}
