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

## Add a Story

1. Add the variant to `days` in `scripts/variants.ts` and to
   `stories/pages.d.ts` when it needs different data.
2. Add a `*.stories.ts` file beside the others that calls
   `frame("<page>", "<selector>")`.

Telemetry is off in `.storybook/main.ts`.
