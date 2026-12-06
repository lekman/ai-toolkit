---
paths:
  - "**/*.md"
  - "**/*.svg"
---

# Diagrams

When a markdown page needs a diagram, or an SVG diagram is added or edited,
hold it to these checks. For the types, the layout values and the colours,
invoke the `diagrams:draw` skill (`diagrams@ai-toolkit`). To lint and render
a file, invoke `diagrams:check`.

- A system drawn from code goes to the archify skill when it is installed.
  Otherwise a system, a diagram of more than about eight boxes, or one that
  changes often is Mermaid, drawn with `@lekman/mmd`, and C4 and sequence
  diagrams come first.
- Any other diagram of an idea, a process or a set of values is an SVG laid
  out by hand, saved beside the page that uses it.
- A hand-drawn SVG uses one of the skill's types. When none fits, add a type
  to the skill before drawing it. Mermaid and archify diagrams use their own
  diagram types.
- A hand-drawn SVG has a `viewBox` 900 units wide, a `<title>` and `<desc>`,
  a `prefers-color-scheme: dark` block, the system font stack, and no text
  under 12px, with no external fonts, images or scripts. A generated SVG
  from mmd or archify keeps the tool's own output and is not edited by hand;
  the checks below still apply to it.
- Colour means one thing in a diagram, and the same thing is written in a
  label, so colour is never the only signal.
- The heading above the diagram names what it is, and the alt text has one
  to three words.
- Every amount and name in the diagram is also in the page's text, a table
  or a collapsed `<details>` block. A workflow's steps are a numbered list
  in `<details>`.
- Render it on a light and a dark background and read every label before it
  is committed.
