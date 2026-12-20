import { describe, expect, test } from "bun:test";

import { inline, renderReport, totalsLine } from "../scripts/render.ts";
import { checkConfig, type Work } from "../scripts/work.ts";

const work: Work = {
  config: checkConfig("compare.json", {
    built: {
      kind: "storybook",
      label: "Storybook",
      url: "http://127.0.0.1:6006",
    },
    heading: "Design v3 <draft> vs Storybook",
    pairs: [
      {
        built: "pages-overview--default",
        match: "same",
        note: "The `landing` page.",
        reference: "overview.html",
        title: "Overview",
      },
      {
        built: "pages-orders--default",
        match: "nearest",
        reference: "orders.html?state=empty",
        title: "Orders, empty",
      },
      { match: "missing", reference: "users.html", title: "Users" },
    ],
    reference: { kind: "zip", path: "design.zip" },
    intended: ["Both sides hold their own example data."],
    summary: "Made-up data on both sides.",
  }),
  decide: null,
  directory: "/work",
  earlier: null,
  findings: {
    overview: {
      decide: [
        {
          blocks: "The merge of the pages.",
          options: ["Keep the banner", "Remove it"],
          pairs: ["overview"],
          question: "Does the `Locked` banner stay?",
        },
      ],
      differs: ["The footer line is missing.", "Shows <b> as text."],
      earlier: [],
      intended: ["The date picker was left out."],
      matches: ["The title reads `Overview`."],
    },
  },
};

const options = {
  captured: "Screens are 1440 px wide.",
  image: (side: string, name: string) =>
    name === "pages-orders--default" ? null : `${side}/${name}.jpg`,
  link: true,
};

describe("inline", () => {
  test("escapes HTML and shows backtick spans as code", () => {
    expect(inline("Use `<main>` & co")).toBe(
      "Use <code>&lt;main&gt;</code> &amp; co",
    );
  });
});

describe("totalsLine", () => {
  test("counts pairs, findings and what is not reviewed", () => {
    expect(totalsLine(work)).toBe(
      "3 pairs. 1 finding matches and 2 differ. 1 more differ on purpose. 1 not reviewed yet. 1 question to decide, at the end.",
    );
    expect(totalsLine({ ...work, findings: {} })).toBe("");
  });
});

describe("renderReport", () => {
  const html = renderReport(work, options);

  test("escapes the heading and shows the summary with the totals", () => {
    expect(html).toContain("<h1>Design v3 &lt;draft&gt; vs Storybook</h1>");
    expect(html).toContain(
      "<p>Made-up data on both sides. Screens are 1440 px wide. 3 pairs.",
    );
  });

  test("puts the two sides of a pair side by side under their labels", () => {
    expect(html).toContain(
      `<figcaption>Reference · <code>overview.html</code></figcaption><a href="reference/overview.jpg"><img loading="lazy" src="reference/overview.jpg" alt="Reference: Overview"></a>`,
    );
    expect(html).toContain(
      `<figcaption>Storybook · <code>pages-overview--default</code></figcaption>`,
    );
  });

  test("lists matches, differences and what differs on purpose", () => {
    expect(html).toContain(
      `<h3 class="ok">Matches (1)</h3><ol class="ok"><li>The title reads <code>Overview</code>.</li></ol>`,
    );
    expect(html).toContain(`<h3 class="bad">Differs (2)</h3>`);
    expect(html).toContain("<li>Shows &lt;b&gt; as text.</li>");
    expect(html).toContain("<h3>Different on purpose (1)</h3>");
  });

  test("marks a pair that is not reviewed, has no image, or was not built", () => {
    expect(html).toContain(`<p class="pending">Not reviewed yet.</p>`);
    expect(html).toContain(`<p class="pending">No screenshot.</p>`);
    expect(html).toContain(
      `<figure><figcaption>Storybook</figcaption><p class="pending">Not built.</p></figure>`,
    );
    expect(html).toContain(`<small class="match missing">Not built</small>`);
    expect(html).toContain(
      `<p class="none">Nothing was built for this screen.</p>`,
    );
  });

  test("shows the count of differences in the navigation", () => {
    expect(html).toContain(`<a href="#p1">Overview <span>2</span></a>`);
    expect(html).toContain(`<a href="#p2">Orders, empty</a>`);
  });

  test("lists the declared choices before the pairs", () => {
    expect(html).toContain(`<h2>Different on purpose</h2>`);
    expect(html).toContain("<li>Both sides hold their own example data.</li>");
    expect(html.indexOf(`id="chosen"`)).toBeLessThan(html.indexOf(`id="p1"`));
  });

  test("ends with the questions to decide, each with options and its pair", () => {
    expect(html.indexOf(`id="decide"`)).toBeGreaterThan(
      html.indexOf(`id="p3"`),
    );
    expect(html).toContain(
      `<li><strong>Does the <code>Locked</code> banner stay?</strong><ul><li>Keep the banner</li><li>Remove it</li></ul><p class="blocks">Blocks: The merge of the pages.</p><p class="from">From pair <a href="#p1">1</a></p></li>`,
    );
    expect(html).toContain(`<a href="#decide">To decide</a>`);
  });

  test("decide.json is the section when it exists, and none leaves it out", () => {
    const final = renderReport(
      {
        ...work,
        decide: [
          {
            blocks: "",
            options: [],
            pairs: [],
            question: "One question for all?",
          },
        ],
      },
      options,
    );
    expect(final).toContain("<li><strong>One question for all?</strong></li>");
    expect(final).not.toContain("banner stay");
    expect(renderReport({ ...work, decide: [] }, options)).not.toContain(
      `id="decide"`,
    );
  });

  test("a single file does not link its images", () => {
    expect(renderReport(work, { ...options, link: false })).not.toContain(
      '<a href="reference/',
    );
  });
});

describe("a run after an earlier one", () => {
  const found = work.findings.overview;
  if (!found) throw new Error("the fixture has no overview findings");
  const second: Work = {
    ...work,
    earlier: {
      from: "/before",
      points: {
        "orders-state-empty": [
          { note: "", state: null, text: "The filter bar is missing." },
        ],
        overview: [
          { note: "", state: null, text: "The title was `Start`." },
          { note: "Was grey.", state: "open", text: "The button is blue." },
        ],
      },
    },
    findings: {
      overview: {
        ...found,
        earlier: [
          { note: "Reads `Overview` now.", point: 1, state: "fixed" },
          { note: "The colour fits, the size not.", point: 2, state: "partly" },
        ],
      },
    },
  };
  const page = renderReport(second, options);

  test("marks each earlier point under its pair", () => {
    expect(page).toContain("<h3>From the earlier run (2)</h3>");
    expect(page).toContain(
      `<li><span class="state fixed">Fixed</span> The title was <code>Start</code>.<p class="note">Reads <code>Overview</code> now.</p></li>`,
    );
    expect(page).toContain(`<span class="state partly">Partly fixed</span>`);
    expect(page).toContain(`<h3 class="bad">New differences (2)</h3>`);
  });

  test("shows a point nobody checked, also on a pair not reviewed yet", () => {
    expect(page).toContain(
      `<span class="state unchecked">Not checked</span> The filter bar is missing.`,
    );
  });

  test("counts what is left in the menu and the totals", () => {
    expect(page).toContain(`<a href="#p1">Overview <span>3</span></a>`);
    expect(page).toContain(`<a href="#p2">Orders, empty <span>1</span></a>`);
    expect(totalsLine(second)).toContain(
      "2 are new differences. Of 3 from the earlier run, 1 fixed, 1 partly fixed and 0 still open, with 1 not checked.",
    );
  });

  test("a first run has no such block", () => {
    expect(renderReport(work, options)).not.toContain("earlier run");
  });
});
