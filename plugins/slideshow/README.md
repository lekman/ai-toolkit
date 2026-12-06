# Slideshow

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Build and revise slide decks as one HTML file that plays offline. Each deck
has builds a presenter steps through with a clicker, an address for every
build (`#4.2`), type sized for the farthest seat and a still version for
reduced motion.

This plugin is a reviewed copy of a skill by another author. The files under
[skills/slideshow](skills/slideshow/SKILL.md) are kept exactly as upstream
wrote them, at the commit named under Provenance. Install it from here, not
with `npx skills add`, which takes whatever upstream holds on the day.

## Install

```text
/plugin marketplace add lekman/ai-toolkit
/plugin install slideshow@ai-toolkit
```

The optional patch helper needs Python 3.8 or later. It has no dependencies.

## Skills

- **[slideshow](skills/slideshow/SKILL.md)** (`/slideshow:slideshow`): turns
  a brief, an approved outline or an existing deck into one standalone
  `.html` file. It keeps the approved order and figures, gives each slide one
  main idea, and reveals content one build at a time. Page Down, Page Up, the
  arrow keys, Space, Enter and a plain click all run the same step. A held
  key moves one step. For an edit to an existing deck it makes the smallest
  change and checks the diff, with
  [patch_html.py](skills/slideshow/scripts/patch_html.py) to refuse a stale
  read.

- **[theme](skills/theme/SKILL.md)** (`/slideshow:theme`): our own skill
  that puts a brand theme on the deck. It finds the theme by name or by the
  working folder, turns it into one CSS block with the fonts and logos
  embedded, and gives it to the slideshow skill as the approved brand. After
  the build it audits the deck for any colour or font outside the theme. It
  also drafts a theme from a website's CSS or a PowerPoint template, checks
  its contrast and renders a preview.

Use it for a talk with slides. For a page that explains one process step by
step inside a document, use the step-through page in
[Diagrams](../diagrams/README.md). For a PowerPoint file, use a `pptx` skill.

## Themes

A theme is a folder with `theme.json`, the logos, any font files and a short
`notes.md`. The format is in
[format.md](skills/theme/references/format.md).

| Where                                | Holds                                                |
| ------------------------------------ | ---------------------------------------------------- |
| `themes/`                            | Public brands: [Lekman](themes/lekman/notes.md)      |
| `~/.claude/slideshow/themes/<slug>/` | Client brands, on this machine only and never in git |

A theme's `match` folders choose it by default, so a session in a client's
repository gets that client's theme without naming it.
[theme.py](scripts/theme.py) lists, resolves, checks and previews themes, and
drafts one from a PowerPoint template. It uses the Python standard library
and Chrome for the preview.

The Lekman theme takes its colours from the site's
`global.css`, and its mark from the site's `favicon.svg`. It embeds Geist and
Geist Mono under the SIL Open Font License, which is in
[themes/lekman/fonts/OFL.txt](themes/lekman/fonts/OFL.txt). The fonts add
about 190 KB to each deck.

## Provenance

The skill is
[eduardo-de-bastiani/slideshow-skill](https://github.com/eduardo-de-bastiani/slideshow-skill)
at commit `8791920a9cc9fca707577d6251be8001d50a052c`, dated 3 Dec 2026, under
the MIT licence. Its licence and copyright notice are in
[skills/slideshow/LICENSE](skills/slideshow/LICENSE). It was reviewed on
6 Dec 2026 by the steps in
[Third-Party Skills](../../practices/engineering/third-party-skills.md).

**Read.** All seven files were read:

- `SKILL.md`, three reference notes and one script;
- the instructions ask for no credentials, settings, hooks, servers or
  network;
- they hold no hidden characters or HTML comments;
- `patch_html.py` uses the Python standard library only, makes no network or
  shell call, and writes only the HTML file it is given.

The script was run on a scratch file. It refused a stale digest and a
replacement that matched twice, and the valid edit changed only the bytes it
matched.

**Trial.** Two fresh agents built a deck from the same brief, which held six
slides of known figures, three builds on one slide, a 1024 × 768 projector
and a clicker. One agent followed the skill and one had no skill. Both ran on
the same model. Each deck was then driven by the same Playwright
script in a container with no network, at four screen sizes and with reduced
motion.

| Measure                                    | With the skill     | Without it           |
| ------------------------------------------ | ------------------ | -------------------- |
| Figures                                    | All correct        | All correct          |
| Network requests, script errors            | None               | None                 |
| Builds forward and back, `#4.2` deep links | Correct            | Correct              |
| A held Page Down                           | One step           | Two steps, skips one |
| A plain click                              | Advances           | Does nothing         |
| Reduced motion, hidden builds out of focus | Handled and tested | Not handled          |
| Tokens and wall time                       | 152,000, 9.5 min   | 97,000, 4 min        |

The deck made with the skill also read better from a distance. It set the key
number at full size, drew one square per old ticket and kept one colour code
from the first slide to the last. Two weaknesses showed:

- On two slides the key number arrives about two seconds after the slide.
  That is a deliberate entrance, and the presenter waits for it.
- One headline was a label ("Tickets older than 14 days"), with the
  conclusion in a line below it.

So the skill was adopted as it is, with no change.

## Taking an Update

Read the upstream diff from the commit above, run the trial again if the
instructions changed, then copy the new files over these and record the new
commit here. Do not edit the files under `skills/slideshow` in place; a
change of our own belongs in a fork, recorded here with its reason.
