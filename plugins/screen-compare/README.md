# Screen Compare

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Put a reference next to what was built, screen by screen, with what matches
and what differs under each pair. The [compare](skills/compare/SKILL.md)
skill captures both sides at one width, has reviewers read each pair, and
builds an HTML report with the images side by side.

```text
/plugin install screen-compare@ai-toolkit
/screen-compare:compare
```

## What Each Side Can Be

Either side of a comparison is one of these, and the two sides can differ:

| Kind        | What it is                                                    |
| ----------- | ------------------------------------------------------------- |
| `zip`       | A zip of static HTML pages, such as a design package          |
| `folder`    | A folder of static HTML pages                                 |
| `urls`      | Pages on a running site                                       |
| `storybook` | Stories of a running or served Storybook, by story id         |
| `images`    | Screenshots you already have, for pages a script cannot reach |

One file, `compare.json`, names the two sides, the width and the pairs. A
pair is `same`, a `nearest` match, or `missing` when nothing was built for
the reference screen.

## How It Works

1. **Capture.** `scripts/capture.ts` opens every screen in Playwright's
   Chromium at the set width and saves one full-page image. A zip or folder
   is served on `127.0.0.1` by the script. A page that scrolls inside one
   tall element or frame is captured whole. The script grows the window
   when the page follows it, and the element itself when it does not, and
   it refuses an image whose lower half came out empty. Story ids are checked against
   the Storybook's `index.json` before anything is opened.
2. **Review.** `scripts/tiles.ts` cuts the images into tiles a model can
   read. Subagents get the [reviewer brief](skills/compare/reviewer-brief.md)
   and write, per pair, what matches, what differs, what differs on
   purpose and what a person has to decide. `compare.json` can list the
   differences that were chosen, so each is reported once per pair.
3. **Report.** `scripts/report.ts` writes a folder with `index.html` and the
   images, or one HTML file with the images inside it. The report ends with
   the questions to decide, each with its options and what it blocks.
4. **Compare again.** After fixes, `scripts/carry.ts` takes the differences
   of an earlier run into a new one. The reviewers mark each as fixed,
   partly fixed or still open, and the report shows the mark under the
   pair.
5. **Share.** The folder goes on the tailnet with the
   [share](../share/README.md) plugin. The single file is for a claude.ai
   artifact, when the operator asks for one and both sides may be
   published there.

`scripts/export.ts` writes the whole comparison as one JSON file,
`screens.json`, for a repository that keeps a report format of its own.

## What It Does Not Do

- It does not sign in. Capture such a screen yourself and give it to the
  comparison as an image. A state behind a click, a typed value or a stored
  value is reached with the screen's `steps`.
- It does not compare pixels. The findings are a reviewer's reading of the
  two screens, which is what a design review needs when the two sides hold
  different data.
- It does not decide where a report may go. Screens with a client's or a
  customer's data stay where that project's rules put them.

## Requirements

- [Bun](https://bun.sh), and `unzip` on `PATH` for a zip side.
- Playwright's Chromium. Install it once from the plugin's folder with
  `bun install` and `bunx playwright install chromium`.

## Development

```bash
bun run --cwd plugins/screen-compare check
```

The tests cover reading `compare.json`, turning targets into addresses,
carrying an earlier run's points and rendering the report. The scripts that drive the browser have no test and
are checked by running them against a small folder of pages.
