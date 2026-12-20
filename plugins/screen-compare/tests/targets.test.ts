import { describe, expect, test } from "bun:test";

import {
  pagesRoot,
  storyUrl,
  targetUrl,
  unknownStories,
} from "../scripts/targets.ts";
import { type Side } from "../scripts/work.ts";

function side(overrides: Partial<Side>): Side {
  return { hide: [], kind: "urls", label: "Built", wait: 600, ...overrides };
}

describe("targetUrl", () => {
  test("a page of a zip or folder is opened where it is served", () => {
    expect(
      targetUrl(
        side({ kind: "zip" }),
        "orders.html?state=empty",
        "http://127.0.0.1:4000",
      ),
    ).toBe("http://127.0.0.1:4000/orders.html?state=empty");
    expect(
      targetUrl(
        side({ kind: "folder" }),
        "/admin/users.html",
        "http://127.0.0.1:4000",
      ),
    ).toBe("http://127.0.0.1:4000/admin/users.html");
  });

  test("an address is refused on a zip or folder side", () => {
    expect(() =>
      targetUrl(
        side({ kind: "zip" }),
        "https://example.test/a.html",
        "http://x",
      ),
    ).toThrow("Give the page's path inside it");
  });

  test("a story id opens the story alone", () => {
    expect(storyUrl("http://127.0.0.1:6006/", "pages-översikt--default")).toBe(
      "http://127.0.0.1:6006/iframe.html?id=pages-%C3%B6versikt--default&viewMode=story",
    );
    expect(
      targetUrl(
        side({ kind: "storybook", url: "http://127.0.0.1:6006" }),
        "a--b",
      ),
    ).toBe("http://127.0.0.1:6006/iframe.html?id=a--b&viewMode=story");
  });

  test("a URL is used as it is, and a path needs the side's url", () => {
    expect(targetUrl(side({}), "https://app.example.test/orders")).toBe(
      "https://app.example.test/orders",
    );
    expect(
      targetUrl(
        side({ url: "https://app.example.test/base" }),
        "orders?tab=log",
      ),
    ).toBe("https://app.example.test/base/orders?tab=log");
    expect(() => targetUrl(side({}), "orders")).toThrow(`has no "url"`);
  });
});

describe("unknownStories", () => {
  const index = {
    entries: { "pages-orders--default": {}, "pages-orders--empty": {} },
  };

  test("accepts ids the Storybook has", () => {
    expect(unknownStories(index, ["pages-orders--empty"])).toEqual([]);
  });

  test("names the stories of the same component", () => {
    expect(unknownStories(index, ["pages-orders--none"])).toEqual([
      `"pages-orders--none" is not a story. The component has: pages-orders--default, pages-orders--empty`,
    ]);
    expect(unknownStories(index, ["pages-users--default"])).toEqual([
      `"pages-users--default" is not a story, and no story id starts with "pages-users--"`,
    ]);
  });

  test("reads the older index shape and refuses an empty one", () => {
    expect(unknownStories({ stories: { "a--b": {} } }, ["a--b"])).toEqual([]);
    expect(unknownStories({}, ["a--b"])).toEqual([
      "The Storybook's index.json lists no stories",
    ]);
  });
});

describe("pagesRoot", () => {
  test("a package with one folder at the top is served from that folder", () => {
    expect(
      pagesRoot([
        { folder: true, name: "design-v3" },
        { folder: true, name: "__MACOSX" },
        { folder: false, name: ".DS_Store" },
      ]),
    ).toBe("design-v3");
  });

  test("pages at the top are served from the top", () => {
    expect(
      pagesRoot([
        { folder: true, name: "assets" },
        { folder: false, name: "index.html" },
      ]),
    ).toBe("");
  });

  test("the side's own root wins", () => {
    expect(pagesRoot([{ folder: true, name: "a" }], "a/site")).toBe("a/site");
  });
});
