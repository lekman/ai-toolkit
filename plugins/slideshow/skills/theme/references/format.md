# Theme Format

A theme is a folder that holds `theme.json` and the files it names. The
folder name is the theme's slug.

| Where                                    | What goes there                                          |
| ---------------------------------------- | -------------------------------------------------------- |
| `plugins/slideshow/themes/<slug>/`       | A public brand that may be in git                        |
| `~/.claude/slideshow/themes/<slug>/`     | Every other brand. It stays on this machine, out of git  |

A local theme with the same slug as a built-in one replaces it.
`SLIDESHOW_THEMES` changes the local folder, for tests.

## theme.json

```json
{
  "name": "Acme",
  "slug": "acme",
  "match": ["~/Repo/acme"],
  "sources": [{ "kind": "pptx", "ref": "Acme template.potx", "read": "2026-12-06" }],
  "colors": {
    "background": "#ffffff",
    "surface": "#f4f5f7",
    "text": "#111111",
    "muted": "#5a5f69",
    "line": "#d0d3d9",
    "accent": "#0057b8",
    "accent2": "#e07000",
    "positive": "#1a7f37",
    "negative": "#c62828",
    "chart": ["#0057b8", "#e07000", "#5a5f69"],
    "dark": { "background": "#0b1f3a", "surface": "#13294b", "text": "#ffffff", "muted": "#b7c2d3", "accent": "#4da3ff" }
  },
  "fonts": {
    "heading": { "family": "Acme Sans", "stack": "\"Acme Sans\", Arial, sans-serif", "weight": 700 },
    "body": { "family": "Acme Sans", "stack": "\"Acme Sans\", Arial, sans-serif", "weight": 400 },
    "mono": { "family": "Menlo", "stack": "ui-monospace, Menlo, monospace" },
    "embed": [{ "family": "Acme Sans", "file": "fonts/AcmeSans.woff2", "weight": "400 700", "licence": "SIL OFL 1.1" }]
  },
  "logo": { "light": "logo.svg", "dark": "logo-dark.svg" },
  "radius": 4,
  "contentSlides": "light",
  "allowExtra": [],
  "notes": "notes.md"
}
```

| Field        | Meaning                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------- |
| `match`      | Folders whose sessions use this theme when no theme is named. The longest match wins         |
| `sources`    | Where each value came from, and when it was read                                              |
| `colors`     | Light slides, then `dark` for covers, dividers and the closing slide. Every value is `#rrggbb` |
| `chart`      | Series colours in the order a chart uses them                                                 |
| `dark.chart`, `dark.positive`, `dark.negative` | The same roles on dark slides. Required when `contentSlides` is `"dark"`; each needs 3:1 on the dark background |
| `fonts`      | A CSS stack per role. `embed` lists font files to put in the deck                             |
| `logo`       | A logo for light slides and one for dark slides. SVG, else PNG                                |
| `contentSlides` | `"dark"` when the brand sets content slides on its dark colours too; default light       |
| `allowExtra` | Other colours the brand allows, so `audit` does not report them                               |
| `notes`      | A short file of brand rules that colours cannot hold: lockup, where the logo goes, voice     |

## Rules

- **Take values from the source.** Read them from the brand's CSS, design
  tokens or PowerPoint theme. Do not invent a brand colour. When the source
  has no value for a role, such as `negative`, choose one that passes the
  contrast check and say so in `notes.md`.
- **Contrast.** `theme.py check` requires 7:1 for text, 4.5:1 for muted
  text, and 3:1 for the accent and each chart colour, on the background they
  sit on.
- **Fonts.** Embed a font file only when its licence allows embedding, and
  name the licence. A commercial font that is installed on this Mac is not
  licensed for a file sent to others; use its fallback stack and say so in
  `notes.md`.
- **Nothing remote.** Logos and fonts are files in the folder. A deck must
  play offline.
- **No client in git.** A brand that is not public, or that belongs to a
  client, is a local theme. Its name, colours and files never go into this
  repository, not even in an example.
