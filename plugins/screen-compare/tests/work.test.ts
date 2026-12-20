import { describe, expect, test } from "bun:test";

import {
  checkConfig,
  checkDecisions,
  checkEarlierFile,
  checkFindings,
  decisions,
  earlierPoints,
  exported,
  imageFile,
  mergeFindings,
  missingImages,
  nameOf,
  pointsToCarry,
  refuseLostPoints,
  refuseMovedAnswers,
  shotsOf,
  totals,
  unchecked,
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
      reference: { name: "overview", steps: [], target: "overview.html" },
    });
    expect(config.pairs[1]?.built).toBeNull();
    expect(config.intended).toEqual([]);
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
    ).toEqual({
      overview: {
        decide: [],
        differs: [],
        earlier: [],
        intended: [],
        matches: ["a"],
      },
    });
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
    ).toEqual({ ...entry, decide: [], earlier: [], intended: [] });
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
    decide: null,
    directory: "/work",
    earlier: null,
    findings: {
      overview: {
        decide: [
          {
            blocks: "",
            options: [],
            pairs: ["overview"],
            question: "Keep it?",
          },
        ],
        differs: ["a", "b"],
        earlier: [],
        intended: ["c"],
        matches: ["d"],
      },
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
    expect(totals(work)).toEqual({
      differs: 2,
      earlier: { fixed: 0, open: 0, partly: 0, unchecked: 0 },
      intended: 1,
      matches: 1,
    });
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
        steps: [],
        target: "pages-overview--default",
      },
      earlier: [],
      findings: work.findings.overview ?? null,
      id: "overview",
      match: "same",
      note: "",
      reference: {
        image: "/work/reference/overview.png",
        name: "overview",
        steps: [],
        target: "overview.html",
      },
      title: "Overview",
    });
    expect(out.decide).toEqual(work.findings.overview?.decide ?? []);
    expect(out.intended).toEqual([]);
    expect(out.pairs[1]).toMatchObject({ built: null, findings: null });
  });
});

describe("steps", () => {
  const scripted = (steps: unknown, built: object = base.built) => ({
    ...base,
    built,
    pairs: [
      {
        built: { name: "saved", steps, target: "pages-reports--default" },
        match: "same",
        reference: {
          name: "reports-saved",
          steps: [{ storage: { view: "saved" } }, { click: "text=Open" }],
          target: "reports.html",
        },
        title: "Saved reports",
      },
    ],
  });

  test("a screen keeps its steps in order", () => {
    const config = checkConfig(
      "compare.json",
      scripted([
        { fill: "#name", value: "Q4" },
        { press: "Enter" },
        { wait: 300 },
      ]),
    );
    expect(config.pairs[0]?.reference.steps).toEqual([
      { storage: { view: "saved" } },
      { click: "text=Open" },
    ]);
    expect(config.pairs[0]?.built?.steps).toHaveLength(3);
  });

  test("names the step that is wrong", () => {
    const message = problemsOf(
      scripted([
        { hover: "#a" },
        { fill: "#name" },
        { click: "#a", value: "x" },
        { wait: "soon" },
        "click",
      ]),
    );
    expect(message).toContain(
      `pair 1, "built", step 1 has "hover", not one of`,
    );
    expect(message).toContain(`step 2 fills "#name" but has no "value" text`);
    expect(message).toContain(`step 3 has a "value", which only "fill" takes`);
    expect(message).toContain(`step 4 has a "wait" of the wrong shape`);
    expect(message).toContain(`step 5 must be an object with one of`);
  });

  test("one page in two states needs two names", () => {
    const message = problemsOf({
      ...base,
      pairs: [
        { built: "a--b", match: "same", reference: "reports.html", title: "A" },
        {
          built: "a--c",
          id: "saved",
          match: "same",
          reference: {
            steps: [{ click: "text=Saved" }],
            target: "reports.html",
          },
          title: "B",
        },
      ],
    });
    expect(message).toContain(
      `pair 2 gives the reference image "reports" to "reports.html" with other steps than an earlier pair`,
    );
  });

  test("the order of a step's keys does not make another screen", () => {
    const pair = (id: string, step: object) => ({
      built: "a--b",
      id,
      match: "same",
      reference: { name: "named", steps: [step], target: "reports.html" },
      title: id,
    });
    const config = checkConfig("compare.json", {
      ...base,
      pairs: [
        pair("one", { fill: "#name", value: "Q4" }),
        pair("two", { value: "Q4", fill: "#name" }),
      ],
    });
    expect(config.pairs).toHaveLength(2);
  });

  test("an images side cannot have steps", () => {
    expect(
      problemsOf(scripted([{ click: "#a" }], { kind: "images" })),
    ).toContain(`"built" is images`);
  });
});

describe("declared choices and decisions", () => {
  test("compare.json lists the differences made on purpose", () => {
    expect(
      checkConfig("compare.json", { ...base, intended: ["Own example data."] })
        .intended,
    ).toEqual(["Own example data."]);
    expect(problemsOf({ ...base, intended: "Own data" })).toContain(
      `"intended" must be a list of text`,
    );
  });

  test("a question gets its pair and its defaults", () => {
    expect(
      checkFindings("f.json", {
        overview: {
          decide: [
            {
              blocks: "The merge.",
              options: ["Keep", "Remove"],
              question: "Does the banner stay?",
            },
            { question: "Open question?" },
          ],
          differs: [],
          matches: [],
        },
      }).overview?.decide,
    ).toEqual([
      {
        blocks: "The merge.",
        options: ["Keep", "Remove"],
        pairs: ["overview"],
        question: "Does the banner stay?",
      },
      {
        blocks: "",
        options: [],
        pairs: ["overview"],
        question: "Open question?",
      },
    ]);
  });

  test("a malformed question is refused by number", () => {
    expect(() =>
      checkDecisions("decide.json", [{ question: "A?" }, { options: ["x"] }]),
    ).toThrow("decide.json, question 2");
    expect(() => checkDecisions("decide.json", {})).toThrow("must be a list");
  });

  test("decide.json replaces the reviewers' own questions", () => {
    const config = checkConfig("compare.json", base);
    const found = checkFindings("f.json", {
      overview: {
        decide: [{ question: "From a reviewer?" }],
        differs: [],
        matches: [],
      },
    });
    const own = {
      config,
      decide: null,
      directory: "/w",
      earlier: null,
      findings: found,
    };
    expect(decisions(own).map((decision) => decision.question)).toEqual([
      "From a reviewer?",
    ]);
    const final = checkDecisions("decide.json", [
      { pairs: ["overview"], question: "The final one?" },
    ]);
    expect(decisions({ ...own, decide: final })).toEqual(final);
  });
});

describe("points from an earlier run", () => {
  const config = checkConfig("compare.json", base);
  const entry = (more: object) =>
    checkFindings("f.json", {
      overview: { differs: [], matches: [], ...more },
    });
  const first: Work = {
    config,
    decide: null,
    directory: "/first",
    earlier: null,
    findings: entry({ differs: ["No footer.", "Blue button.", "Old title."] }),
  };
  const second: Work = {
    ...first,
    directory: "/second",
    earlier: { from: "/first", points: pointsToCarry(first) },
    findings: entry({
      differs: ["A new banner."],
      earlier: [
        { note: "It is there.", point: 1, state: "fixed" },
        { note: "The text is still blue.", point: 2, state: "partly" },
      ],
    }),
  };

  test("a first run hands on its differences", () => {
    expect(pointsToCarry(first)).toEqual({
      overview: [
        { note: "", state: null, text: "No footer." },
        { note: "", state: null, text: "Blue button." },
        { note: "", state: null, text: "Old title." },
      ],
    });
  });

  test("a later run hands on what is not fixed, then what it found", () => {
    expect(pointsToCarry(second)).toEqual({
      overview: [
        {
          note: "The text is still blue.",
          state: "partly",
          text: "Blue button.",
        },
        { note: "", state: "open", text: "Old title." },
        { note: "", state: null, text: "A new banner." },
      ],
    });
  });

  test("a point without an answer is named", () => {
    expect(unchecked(second)).toEqual(["overview 3"]);
    expect(earlierPoints(second, "overview")[2]?.now).toBeNull();
    expect(unchecked(first)).toEqual([]);
  });

  test("an answer needs a known state, a note and its own point", () => {
    expect(() =>
      entry({ earlier: [{ note: "", point: 1, state: "done" }] }),
    ).toThrow("earlier 1: needs");
    const answer = { note: "", point: 1, state: "open" };
    expect(() => entry({ earlier: [answer, answer] })).toThrow(
      "answered twice",
    );
  });

  test("a point on a pair that is gone, or an answer on no point, is refused", () => {
    expect(() => refuseLostPoints(second.earlier, {}, ["orders"])).toThrow(
      `points on "overview", which is no pair here`,
    );
    expect(() =>
      refuseLostPoints(
        null,
        entry({ earlier: [{ note: "", point: 1, state: "open" }] }),
        ["overview"],
      ),
    ).toThrow("answers earlier point 1, and it has 0");
  });

  test("a pair named like a built-in property has no points of its own", () => {
    const answer = { note: "", point: 1, state: "open" };
    const found = checkFindings("f.json", {
      constructor: { differs: [], earlier: [answer], matches: [] },
    });
    expect(() => refuseLostPoints(null, found, ["constructor"])).toThrow(
      "and it has 0",
    );
  });

  test("answers are not moved to another point when the list changes", () => {
    const before = second.earlier;
    if (!before) throw new Error("the fixture has no earlier points");
    const next = {
      from: "/first",
      points: { overview: before.points.overview?.slice(1) ?? [] },
    };
    expect(() => refuseMovedAnswers(before, next, second.findings)).toThrow(
      "already have answers: overview",
    );
    expect(() => refuseMovedAnswers(before, next, entry({}))).not.toThrow();
    expect(() =>
      refuseMovedAnswers(before, before, second.findings),
    ).not.toThrow();
  });

  test("earlier.json is read back as it was written", () => {
    const earlier = JSON.parse(JSON.stringify(second.earlier));
    expect(checkEarlierFile("earlier.json", earlier)).toEqual(earlier);
    expect(() => checkEarlierFile("earlier.json", { points: {} })).toThrow(
      "carry.ts",
    );
  });
});
