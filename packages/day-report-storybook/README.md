# day-report-storybook

A Storybook for the day report of the
[commander plugin](../../plugins/commander/README.md): the morning brief and
the evening report. It lists each part of the two pages so a change to the
format can be reviewed before the live pages change. Not published to npm.

Every client, person, pull request and figure in it is made up. This
repository is public, so no real day file may be used as a fixture.

## Run It

```sh
cd packages/day-report-storybook
bun run dev      # http://localhost:6016
bun run build    # a static site in storybook-static/
```

## How It Works

| Part         | Path                                      |
| ------------ | ----------------------------------------- |
| Made-up days | `plugins/commander/scripts/day/fixtures/` |
| Stories      | `plugins/commander/scripts/day/stories/`  |
| Days shown   | `scripts/variants.ts`                     |
| Renderer     | `scripts/pages.system.ts`                 |
| Storybook    | `.storybook/`                             |

`scripts/pages.system.ts` renders the fixtures with the functions the plugin runs,
`renderBrief` and `renderEvening`, and writes the pages to
`.generated/pages.json`. The `dev`, `build` and `typecheck` scripts run it
first. Those functions read `page.css` from disk, so they run under Bun and
not in the browser.

A story shows one of these pages in a frame, or one part of it picked by a CSS
selector. The page keeps its own styles and its tab script, and no story has
render code of its own. A story therefore shows what the plugin serves.

## Published Copy

The workflow `.github/workflows/storybook-pages.yml` builds the Storybook and
publishes it to GitHub Pages on each push to `main` that changes the package
or the day report code. The site is public, like the repository.

`tests/sources.test.ts` runs first. It fails when a story, a fixture or a
script could read a file outside the fixtures, the home folder, the
environment or the network. A real day file can therefore not reach the site
through these sources.

## Pictures

`pictures/` holds one picture of every story. A later change to the format is
compared with them, so a change that should not alter the look can be shown
not to.

```sh
bun run build && bun run pictures
```

The script drives a Chrome that is already installed (set `CHROME_PATH` when
it is somewhere unusual) and fails when a story shows nothing. Run it and
commit the pictures whenever a story or a fixture changes. The pictures in
the repository were made on macOS. Text is drawn a little differently on
other systems, so a comparison needs a tolerance.

## Add a Story

1. Add the variant to `days` in `scripts/variants.ts` and to
   `stories/pages.d.ts` when it needs different data.
2. Add a `*.stories.ts` file beside the others that calls
   `frame("<page>", "<selector>")`, or `frame("<page>", { heading: "<words>" })`
   for a section, which is named by the start of its heading.
3. Run `bun run build && bun run pictures` and commit the new picture.

Telemetry is off in `.storybook/main.ts`.
