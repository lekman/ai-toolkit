---
name: check
description: Check SVG diagrams and step-through HTML pages against the house diagram rules - a 900 wide viewBox, a title and description, a dark theme, no text under 12px, no external files or scripts, the system fonts - and render each in a light and a dark theme to read every label. Use when the user says "/diagrams:check", asks to check, review or lint a diagram or the SVGs in a repository, or before committing an SVG drawn by hand.
---

# Check Diagrams

The plugin's `scripts/diagram.py` does the mechanical checks and the
renders. It is two folders above this skill's folder:
`<this skill>/../../scripts/diagram.py`. It needs Python 3.8 or later.

1. **Find the files.** Use the paths the user gave. With none, take the SVGs
   the current change adds or edits (`git diff --name-only` against the
   base branch, plus untracked files). For "the whole repository", take
   `git ls-files '*.svg'` and leave out icons, logos and generated files,
   which are not diagrams.
2. **Lint.** Run `python3 <plugin>/scripts/diagram.py check <files>`. It
   lists each file's problems and exits non-zero when any file has one.
3. **Render.** For each file, run this and open both PNGs:

   ```sh
   python3 <plugin>/scripts/diagram.py render <file> --out <scratch folder>
   ```

   Look for what the lint cannot see:
   - text that overlaps other text, runs out of its box or is cut off;
   - an arrow that crosses a box or a label;
   - a colour that is the only signal, with no label that says the same;
   - a label that cannot be read in one of the two themes.

4. **Report.** Give one line per file: `ok`, or its problems from both
   steps. Fix them only when the user asks, following the `diagrams:draw`
   skill, and run this check again after the fix.

A step-through page (`.html` with `data-step-through`) takes the same two
commands. `check` also runs the page's own checks in headless Chrome, and
`render` writes a light and a dark screenshot of every step.

A file drawn before these rules, or by another tool such as archify or
Mermaid, can fail the lint by design. Say which tool made it, and do not
redraw it unasked.
