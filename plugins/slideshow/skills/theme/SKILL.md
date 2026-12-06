---
name: theme
description: Put a brand theme on a slideshow deck, and make or check a theme. Finds the theme by name or by the working folder, turns it into one CSS block with embedded fonts and logos, and hands it to the slideshow skill as the approved brand; after the deck is built, audits it for colours and fonts outside the theme. Also drafts a theme from a website's CSS or a PowerPoint template and renders a preview. Client themes live only on this machine, never in git. Use whenever a slideshow deck is built or restyled, and when the user says "/slideshow:theme", "use the X theme", "make a theme from this template", or "list the themes".
---

# Theme

The slideshow skill builds a deck from "the approved brand". A theme is that
brand, in a fixed form: colours, fonts, logos and a few rules. This skill
finds the theme, gives it to the deck, and checks the deck kept to it.

The script is `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/theme.py"`, here `T`. The format
is in [format.md](references/format.md).

## Use a Theme for a Deck

1. **Find it.** With a theme named by the user, `T resolve <name>`. Without
   one, `T resolve` picks the theme whose `match` folder holds the working
   folder. Exit 3 means none matches: ask which theme, with the list from
   `T list` as options, or build without one.
2. **Read it.** Read the theme's `theme.json` and `notes.md`. The notes hold
   rules the colours cannot, such as where the logo goes.
3. **Make the CSS.** `T css <slug> --out <scratch>/theme.css`. Paste the
   whole block into the deck's `<style>`, first. It defines `--th-*`
   variables and `@font-face` rules with the fonts embedded, so the deck
   still plays offline.
4. **Build with slideshow.** Follow the slideshow skill, with this theme as
   the approved brand:
   - every colour is a `--th-*` variable: light slides use the plain names,
     and the cover, dividers and closing slide use `--th-dark-*`;
   - chart series take `--th-chart-1`, `--th-chart-2` and so on, in order,
     and `--th-dark-chart-1` and on, `--th-dark-positive` and
     `--th-dark-negative` on dark slides;
   - when the theme sets `"contentSlides": "dark"`, content slides use the
     `--th-dark-*` colours as well;
   - text uses `--th-font-heading`, `--th-font-body` and `--th-font-mono`,
     at `--th-font-heading-weight` and the other weight variables;
   - the logo is `var(--th-logo-light)` or `var(--th-logo-dark)` as a
     background image, where `notes.md` puts it.
   A colour the theme lacks, such as a tint for a band, is made with
   `color-mix()` from a theme colour, never typed as a new value.
5. **Audit it.** `T audit <deck.html> <slug>` lists every colour and font
   family in the deck that is not in the theme. Fix each one, or add it to
   the theme's `allowExtra` when the brand allows it. Report the audit
   result with the slideshow skill's own checks.

## Make a Theme

`/slideshow:theme make <name> <source>`, for a website, a design system or a
PowerPoint template.

1. **Choose where it goes.** A client's brand, or any brand that is not
   public, goes to `~/.claude/slideshow/themes/<slug>/`. Only a public brand
   the operator owns goes in the plugin's `themes/` folder. When in doubt, it
   is local.
2. **Read the source.**
   - A PowerPoint template: `T from-pptx <file>` prints the theme colours
     (`dk1`, `lt1`, `accent1` to `accent6`), the heading and body fonts, and
     the images the masters and layouts use. The most used image is usually
     the logo; unzip it from `ppt/media/`.
   - A website or design system: read its CSS custom properties, Tailwind
     theme or token files in the repository. Prefer the source to the built
     site. Take the logo as SVG from the repository.
   - A portal behind a login: read its repository's tokens. Use a browser
     only when no repository is on this machine.
3. **Map the roles.** Write `theme.json` by the format. Keep the source's own
   values; record each source and the date in `sources`. Fill a missing role
   with a value that passes the check and say so in `notes.md`.
4. **Fonts.** Embed a font only when its licence allows embedding, such as
   the SIL Open Font License. Otherwise use the source's fallback stack.
5. **Check and preview.** `T check <slug>` must print `ok`. Then
   `T preview <slug> --out <scratch>` renders three sample slides. Look at
   the preview: the logo shows on light and dark, every label reads, and the
   slides look like the source.
6. **Show the operator** the preview and the mapping, and say which values
   were not in the source.

## Rules

- Never write a client's theme, name, colours or files into a git
  repository, and never name one in this plugin's files.
- Never fetch a font or logo at deck run time.
- A theme changes the look, never the story. The slideshow skill's rules on
  content, builds and checks still apply.
