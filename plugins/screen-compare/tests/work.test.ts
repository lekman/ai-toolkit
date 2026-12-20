import { describe, expect, test } from "bun:test";

import {
  checkConfig,
  checkFindings,
  exported,
  imageFile,
  mergeFindings,
  missingImages,
  nameOf,
  shotsOf,
  totals,
  unreviewed,
  type Work,
} from "../scripts/work.ts";

const base = {
  built: { kind: "storybook", url: "http://127.0.0.1:6006" },
  heading: "Design v3 vs Storybook",
  pairs: [
    {
      built: "pages-overview--default",
      match: "same",
      reference: "overview.html",
      title: "Overview",
    },
    {
      built: "",
      match: "missing",
      reference: "orders.html?state=empty",
      title: "Orders, empty",
    },
  ],
  reference: { kind: "zip", path: "design.zip" },
};

function problemsOf(config: unknown): string {
  try {
    checkConfig("compare.json", config);
  } catch (error) {
    return (error as Error).message;
  }
  return "";
}

describe("nameOf", () => {
  test("a page loses its .html and keeps its query", () => {
    expect(nameOf("overview.html")).toBe("overview");
    expect(nameOf("orders.html?state=empty")).toBe("orders-state-empty");
    expect(nameOf("admin/users.htm")).toBe("admin-users");
  });

  test("a URL loses its origin", () => {
    expect(nameOf("https://app.example.test/orders/42?tab=log")).toBe(
      "orders-42-tab-log",
    );
    expect(nameOf("https://app.example.test/")).toBe("index");
  });

  test("a story id keeps its letters, also outside ASCII", () => {
    expect(nameOf("pages-översikt--three-rows")).toBe(
      "pages-översikt--three-rows",
    );
  });

  test("an image loses its extension", () => {
    expect(nameOf("signed-in/overview.JPG")).toBe("signed-in-overview");
  });
});

describe("checkConfig", () => {
  test("fills in the defaults", () => {
    const config = checkConfig("compare.json", base);
    expect(config.width).toBe(1440);
    expect(config.summary).toBe("");
    expect(config.reference.label).toBe("Reference");
    expect(config.built).toMatchObject({ hide: [], label: "Built", wait: 600 });
    expect(config.pairs[0]).toMatchObject({
      built: { name: "pages-overview--default" },
      id: "overview",
      note: "",
      reference: { name: "overview", target: "overview.html" },
    });
    expect(config.pairs[1]?.built).toBeNull();
  });

  test("reports every problem at once, with the pair it is in", () => {
    const message = problemsOf({
      ...base,
      built: { kind: "storybook" },
      pairs: [
        { built: "", match: "same", reference: "a.html", title: "A" },
        { built: "b", match: "close", reference: "b.html", title: "" },
        { built: "c", match: "missing", reference: "c.html", title: "C" },
      ],
      reference: { kind: "pdf" },
      width: 100,
    });
    expect(message).toContain(`"width" must be a whole number`);
    expect(message).toContain(`"reference" has "kind" "pdf"`);
    expect(message).toContain(`"built" is a Storybook and needs its "url"`);
    expect(message).toContain(`pair 1 has an empty "built"`);
    expect(message).toContain(`pair 2 has no "title"`);
    expect(message).toContain(`pair 2 has "match" "close"`);
    expect(message).toContain(`pair 3 is "missing" but names a "built" screen`);
  });

  test("a zip or folder needs a path", () => {
    expect(problemsOf({ ...base, reference: { kind: "folder" } })).toContain(
      `"reference" is a folder and needs a "path"`,
    );
  });

  test("one built screen may sit in two pairs, under two ids", () => {
    const config = checkConfig("compare.json", {
      ...base,
      pairs: [
        {
          built: "doc--whole",
          match: "same",
          reference: "frame.html",
          title: "Frame",
        },
        {
          built: "doc--whole",
          match: "same",
          reference: "page-2.html",
          title: "Page 2",
        },
      ],
    });
    expect(shotsOf(config, "built")).toHaveLength(1);
    expect(shotsOf(config, "reference")).toHaveLength(2);
  });

  test("refuses two pairs with one id and two targets with one name", () => {
    const message = problemsOf({
      ...base,
      built: { kind: "urls" },
      pairs: [
        {
          built: "https://a.example.test/x",
          match: "same",
          reference: "a.html",
          title: "A",
        },
        {
          built: "https://b.example.test/x",
          match: "same",
          reference: "a.html",
          title: "A again",
        },
      ],
    });
    expect(message).toContain(`pair 2 repeats the id "a"`);
    expect(message).toContain(
      `pair 2 gives the built image "x" to "https://b.example.test/x", but "https://a.example.test/x" has that name`,
    );
  });

  test("a pair can name its images and its id", () => {
    const config = checkConfig("compare.json", {
      ...base,
      pairs: [
        {
          built: { name: "orders-built", target: "pages-orders--default" },
          id: "orders",
          match: "nearest",
          note: "The nearest story.",
          reference: { name: "orders-ref", target: "orders.html" },
          title: "Orders",
        },
      ],
    });
    expect(config.pairs[0]).toMatchObject({
      built: { name: "orders-built" },
      id: "orders",
      reference: { name: "orders-ref" },
    });
    expect(
      problemsOf({
        ...base,
        pairs: [
          {
            built: "x",
            match: "same",
            reference: { name: "a/b", target: "a.html" },
            title: "A",
          },
        ],
      }),
    ).toContain(`pair 1 has a "reference" that is neither text nor`);
  });
});

describe("findings", () => {
  test("a file needs both lists, and intended is optional", () => {
    expect(
      checkFindings("f.json", { overview: { differs: [], matches: ["a"] } }),
    ).toEqual({ overview: { differs: [], intended: [], matches: ["a"] } });
    expect(() =>
      checkFindings("f.json", { overview: { matches: ["a"] } }),
    ).toThrow(`f.json, pair "overview"`);
    expect(() => checkFindings("f.json", [])).toThrow("not an object");
  });

  test("a pair whose id is a name every object has is still unreviewed", () => {
    const entry = { differs: [], matches: [] };
    const read = (merged: object) =>
      (merged as Record<string, unknown>)["constructor"];
    expect(read(mergeFindings([], ["constructor"]))).toBeUndefined();
    expect(
      read(
        mergeFindings(
          [{ content: { constructor: entry }, path: "a.json" }],
          ["constructor"],
        ),
      ),
    ).toEqual({ ...entry, intended: [] });
  });

  test("a pair in two files and a key that is no pair are refused", () => {
    const entry = { differs: [], matches: [] };
    expect(() =>
      mergeFindings(
        [
          { content: { overview: entry }, path: "a.json" },
          { content: { orders: entry, overview: entry }, path: "b.json" },
        ],
        ["overview"],
      ),
    ).toThrow(
      /"orders" in b\.json is not the id of a pair\n {2}"overview" is in a\.json and in b\.json/,
    );
  });
});

describe("a work directory", () => {
  const work: Work = {
    config: checkConfig("compare.json", base),
    directory: "/work",
    findings: {
      overview: { differs: ["a", "b"], intended: ["c"], matches: ["d"] },
    },
  };

  test("an image is found as PNG or JPEG", () => {
    expect(
      imageFile("/work", "built", "x", (path) => path === "/work/built/x.jpg"),
    ).toBe("/work/built/x.jpg");
    expect(imageFile("/work", "built", "x", () => false)).toBeNull();
  });

  test("lists the screens without an image", () => {
    expect(
      missingImages(work, (path) => path === "/work/reference/overview.png"),
    ).toEqual([
      "reference/orders-state-empty (orders.html?state=empty)",
      "built/pages-overview--default (pages-overview--default)",
    ]);
  });

  test("counts the findings, and a pair with nothing built needs none", () => {
    expect(totals(work)).toEqual({ differs: 2, intended: 1, matches: 1 });
    expect(unreviewed(work)).toEqual([]);
    expect(unreviewed({ ...work, findings: {} })).toEqual(["overview"]);
  });

  test("exports every pair with its image paths and findings", () => {
    const out = exported(
      work,
      (path) => path === "/work/reference/overview.png",
    );
    expect(out.labels).toEqual({ built: "Built", reference: "Reference" });
    expect(out.pairs[0]).toEqual({
      built: {
        image: null,
        name: "pages-overview--default",
        target: "pages-overview--default",
      },
      findings: { differs: ["a", "b"], intended: ["c"], matches: ["d"] },
      id: "overview",
      match: "same",
      note: "",
      reference: {
        image: "/work/reference/overview.png",
        name: "overview",
        target: "overview.html",
      },
      title: "Overview",
    });
    expect(out.pairs[1]).toMatchObject({ built: null, findings: null });
  });
});
