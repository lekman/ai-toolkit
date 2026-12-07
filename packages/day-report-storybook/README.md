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

| Part         | Path                                                 |
| ------------ | ---------------------------------------------------- |
| Made-up days | `plugins/commander/scripts/day/fixtures/`            |
| Stories      | `plugins/commander/scripts/day/stories/`             |
| Parts        | `plugins/commander/scripts/day/parts/`               |
| Days shown   | `plugins/commander/scripts/day/fixtures/variants.ts` |
| Renderer     | `scripts/pages.system.ts`                            |
| Storybook    | `.storybook/`                                        |

`scripts/pages.system.ts` renders the fixtures with the functions the plugin runs,
`renderBrief` and `renderEvening`, and writes the pages to
`.generated/pages.json`. The `dev`, `build` and `typecheck` scripts run it
first. Those functions read `page.css` from disk, so they run under Bun and
not in the browser.

A story shows one of these pages in a frame, or one part of it. A part that
has a function of its own in `parts/` is rendered by its story, which calls
that function with a made-up day. The other parts are picked out of a
rendered page by a CSS selector. Either way the frame takes its styles and its
tab script from the rendered page, so a story shows what the plugin serves.

## Published Copy

The workflow `.github/workflows/storybook-pages.yml` builds the Storybook and
publishes it to GitHub Pages on each push to `main` that changes the package
or the day report code. The site is public, like the repository.

`tests/sources.test.ts` runs first. It fails when a story, a fixture or a
script could read a file outside the fixtures, the home folder, the
environment or the network. A real day file can therefore not reach the site
through these sources.

## Pictures

`pictures/` holds one picture of every story. CI compares each story with its
picture on every pull request, in the job "Lint, typecheck, test, build". A
change that should not alter the look is thereby shown not to.

The CI workflow runs only for a pull request that targets `main`. A stacked
pull request that targets another branch gets no picture check and no
artifact until it is pointed at `main`, which GitHub does when the pull
request below it merges.

Two pictures are the same when at most 0.05% of their pixels differ. A pixel
differs when one of its colour channels moved by more than 32 of 255, which
lets small shifts on the edges of letters pass. A picture of another size
always fails. `scripts/compare.ts` holds both limits.

The saved pictures were made in CI, on Linux. Text is drawn differently on
macOS, so a comparison on a Mac with the saved pictures fails. To check a
change on a Mac, compare with pictures of `main` made on the same Mac:

```sh
# In a checkout of main
bun run build && bun run pictures -- --out /tmp/day-report-main
# In the branch
bun run build && bun run pictures:check -- --saved /tmp/day-report-main
```

The pages load their fonts from Google Fonts, so taking pictures needs the
network. The script drives a Chrome that is already installed (set
`CHROME_PATH` when it is somewhere unusual) and fails when a story shows
nothing.

### When the Look Changes on Purpose

The check fails and the job keeps the new pictures and the differences as the
artifact `day-report-pictures`. Look at them, then save the new pictures:

```sh
gh run download <run id> --name day-report-pictures --dir /tmp/day-report-new
cp /tmp/day-report-new/pictures/*.png pictures/
```

Remove the picture of a story that no longer exists, and commit. A new
version of Playwright in `plugins/video` brings a new Chromium, which can move
text by a pixel. The pictures are then replaced in the same way.

## Add a Story

1. Add the variant to `days` in the plugin's `fixtures/variants.ts`, and to
   `stories/pages.d.ts`, when the story needs different data.
2. Add a `*.stories.ts` file beside the others. For a part in `parts/`, call
   `part("<page>", <the part's function>(days.<page>.day))`. For any other
   part, call `frame("<page>", "<selector>")`, or
   `frame("<page>", { heading: "<words>" })` for a section, which is named by
   the start of its heading.
3. Open the pull request. The picture check fails because the story has no
   saved picture. Save it from the artifact as described under Pictures.

Telemetry is off in `.storybook/main.ts`.
