---
name: compare
description: Put a reference next to what was built, screen by screen, and list under each pair what matches and what differs. Either side is a zip or folder of static HTML, a list of URLs, Storybook story ids, or images that already exist. The pairs come from one file, every screen is captured at the same width, and the result is an HTML report with the images side by side. Use when the user says "/screen-compare:compare", "compare the design with what we built", "reference vs live", "how does the Storybook compare with the mock-ups", or attaches a design package and asks how the product compares.
argument-hint: <reference> <built>
user-invocable: true
---

# Compare Screens

Show each reference screen beside the screen that was built for it, and list
under each pair what matches and what differs, so a person can review the
gap without opening both. This skill captures and reports. It changes no
code on either side.

Everything lives in one work directory, which holds `compare.json`, the
screenshots, the findings and the report. Put it where the repository
ignores it, or in a scratch folder. Call it `$W` below.

The scripts are in `${CLAUDE_PLUGIN_ROOT}/scripts`. In a clone of the
ai-toolkit repository they are in `plugins/screen-compare/scripts`.

A repository can keep its own skill that sets its routes and its rules for
where the result may go, and then calls this one. When such a skill sent
you here, its rules win over the defaults below.

## Set Up Once

```bash
bun install --cwd "${CLAUDE_PLUGIN_ROOT}"
cd "${CLAUDE_PLUGIN_ROOT}" && bunx playwright install chromium
```

## 1. Write compare.json

```json
{
  "heading": "Design package v3 vs Storybook",
  "summary": "One paragraph on what each side shows and which data it holds.",
  "width": 1440,
  "reference": { "kind": "zip", "path": "design-v3.zip" },
  "built": {
    "kind": "storybook",
    "label": "Storybook",
    "url": "http://127.0.0.1:6006"
  },
  "pairs": [
    {
      "title": "Overview",
      "reference": "overview.html",
      "built": "pages-overview--default",
      "match": "same",
      "note": "The landing page."
    },
    {
      "title": "Orders, none yet",
      "reference": "orders.html?state=empty",
      "built": "pages-orders--empty",
      "match": "nearest",
      "note": "The story shows the empty list without the filter bar."
    },
    { "title": "Users", "reference": "users.html", "match": "missing" }
  ]
}
```

`width` is the viewport width of every screenshot, 1440 unless set. A path
is relative to the work directory.

Each side has a `kind`, and a pair names its screen in the form that kind
takes:

| Kind        | The side needs                         | A pair names                             |
| ----------- | -------------------------------------- | ---------------------------------------- |
| `zip`       | `path` to a zip of static HTML         | A page's path in it, with any query      |
| `folder`    | `path` to a folder of static HTML      | A page's path in it, with any query      |
| `urls`      | Nothing, or `url` as the base address  | A full address, or a path under the base |
| `storybook` | `url` of a running or served Storybook | A story id, as in its `index.json`       |
| `images`    | `path` to a folder of screenshots      | An image's file name                     |

A side also takes:

- `label`, the column heading in the report, "Reference" and "Built" unless
  set. Name the built side after what it is, such as "Storybook" or
  "Staging".
- `root`, the folder inside a zip or folder that holds the pages. A zip with
  one folder at the top is served from that folder without it.
- `hide`, a list of CSS selectors hidden before the screenshot. Use it for
  what is not part of the screen, such as a box of notes for developers, and
  for a person's name that must not be in a shared image.
- `wait`, the milliseconds to wait after a page has loaded, 600 unless set.

A pair has:

- `match`, which is `same`, `nearest` when nothing was built for that screen
  and you paired the closest one, or `missing` when nothing comes close. A
  `missing` pair has no `built`.
- `note`, one sentence on what the pair is, and for a nearest match what is
  different about it.
- Optional names. A screen's image is named after its target, so
  `orders.html?state=empty` becomes `orders-state-empty`. Write a screen as
  `{ "target": "...", "name": "..." }` to choose the name. The pair's `id`,
  the key of its findings, is the reference image's name unless the pair
  sets `id`.

One screen can sit in several pairs, for example a story that answers two
reference pages. It is captured once. Two pairs with the same reference
screen need an `id` each.

Read the reference before pairing. Find the built side's screens in its
router, its Storybook `index.json` or its site map. Do not guess an
address.

## 2. Capture

```bash
bun "${CLAUDE_PLUGIN_ROOT}/scripts/capture.ts" $W
```

The script opens every screen at the set width with the light colour
scheme, grows the window until a page that scrolls inside itself shows all
of its content, and saves one full-page image per screen in `$W/reference/`
and `$W/built/`. A zip or folder is served on `127.0.0.1` by the script
itself. A Storybook must already be running or served, and every story id
is checked against its `index.json` first. The script does not start
anything.

It tries every screen, names the ones that failed, and exits 1 when any
did. Correct `compare.json` and run it again. `--side reference` or
`--side built` captures one side, and `--keep` leaves a screen alone when
its image exists.

The script cannot sign in, click or type. For a screen that needs any of
those, such as a page behind a sign-in or a state reached through a dialog,
take the screenshot yourself at the same width and give it to the
comparison in one of two ways:

- Make the whole side `images`, with `path` to the folder of screenshots.
- Save the image as `$W/<side>/<name>.png` or `.jpg` and run the capture
  with `--keep`.

Then open one image of each side and check that it is not blank and shows
the whole page.

## 3. Review Each Pair

Cut the images into readable tiles, because a tall image is shrunk until its
text cannot be read:

```bash
bun "${CLAUDE_PLUGIN_ROOT}/scripts/tiles.ts" $W
```

Tiles land in `$W/tiles/reference/` and `$W/tiles/built/`, named
`<image name>-NN.jpg` from 00 down the page.

Split the pairs into groups of two to four and give each group to a
subagent, in parallel, with the brief in
[reviewer-brief.md](reviewer-brief.md). Leave out the `missing` pairs. Each
reviewer writes `$W/findings/<group>.json`, keyed by pair id:

```json
{
  "overview": {
    "matches": ["The title reads `Overview`."],
    "differs": ["The footer line is missing on the built screen."],
    "intended": ["The date picker was left out, as the pull request says."]
  }
}
```

`intended` is optional. It holds differences someone chose, which the
report shows apart and does not count as differences. Use it only when the
choice is written down somewhere you can name.

Read every findings file before building. Remove a finding that reports a
difference in data when the two sides hold different data by design, and
correct a finding that is vague or that judges instead of describes.

## 4. Build the Report

```bash
bun "${CLAUDE_PLUGIN_ROOT}/scripts/report.ts" $W
```

The report is the folder `$W/report/`, with `index.html` and the images
beside it. Each pair shows the two screens side by side under their labels,
then what matches, what differs and what differs on purpose. The script
prints the totals and names any pair not reviewed yet.

## 5. Share It

Decide first what the images show. Screens with a client's data, staging
data, customer data or a person's details stay where the project's rules
put them, which can mean the repository only. When the report may leave
the machine:

- **Default.** Share the folder with the share plugin:
  `/share:files $W/report`. A folder with an `index.html` is served as a
  site on the tailnet. Give the link it prints.
- **A claude.ai artifact, only when the operator asks for one** and both
  sides are free to publish there. Build one file and publish that file:

  ```bash
  bun "${CLAUDE_PLUGIN_ROOT}/scripts/report.ts" $W --single
  ```

  It writes `$W/report/single.html` with the images inside it, scaled to
  900 px wide, and prints its size. `--image-width` sets another width.

Then tell the operator where the report is, the totals of what matches and
what differs, which pairs are only a nearest match or have nothing built,
and which findings start with "Unclear" and need their decision.

## For a Repository's Own Tooling

A repository that keeps its own report, for example a dated Markdown file
it commits, reads the comparison from one file and not from
`compare.json`:

```bash
bun "${CLAUDE_PLUGIN_ROOT}/scripts/export.ts" $W
```

It writes `$W/screens.json` with every pair's id, its two screens with the
path of each image, and its findings, or null for a pair not reviewed. Run
it again after `compare.json` or a findings file changes.
