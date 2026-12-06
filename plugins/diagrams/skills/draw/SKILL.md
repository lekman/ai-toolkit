---
name: draw
description: Draw a diagram for a markdown page, README or document as a hand-laid SVG in the house style (workflow, groups, routes, comparison, budget, layers, matrix, grid of four, map, tree, heatmap), with light and dark themes, then lint and render it to check. Also builds a step-through HTML page, one checked model driving a figure and its narration, to explain how something changes step by step (a rate limiter, a cache, a queue) in a blog post or documentation site. Routes diagrams of a system drawn from code (architecture, API sequence, database tables, classes, states, data pipelines, timelines) to the archify skill when it is installed, else to Mermaid through @lekman/mmd, preferring C4 and sequence diagrams. Use when the user asks for a diagram, a picture of a workflow or process, a chart of values by row and column, or when a page needs one.
---

# Draw a Diagram

The values below make every diagram look the same, on any page and in any
repository. The plugin's `scripts/diagram.py` holds the shared styles and
helpers, and checks and renders the result. It is two folders above this
skill's folder: `<this skill>/../../scripts/diagram.py`. It needs Python 3.8
or later and nothing else.

## 1. Choose the Form

| What the diagram shows                                                                                                                                                                     | Form                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| An idea, a process or a set of values, in up to about eight boxes or a grid of up to eight rows and five columns                                                                           | An SVG laid out by hand, with this skill                  |
| A system drawn from code or a schema: services and their calls, an API call sequence, database tables, classes, states, a data pipeline, an incident timeline, where a request's time went | The `archify` skill, if this machine has it; else Mermaid |
| Many nodes, or a diagram that changes often, where laying it out by hand costs more than it returns                                                                                        | Mermaid                                                   |
| How something changes one step at a time, such as a rate limiter or a cache, for a blog post or a documentation site that can run a script                                                 | A step-through page, with this skill                      |

**Archify.** Check for it with `ls ~/.claude/skills/archify/SKILL.md`. When
it is there, hand the diagram to that skill. It reads the repository,
validates the diagram in a browser and, for a README, exports a static SVG.
It draws in its own style, and that is accepted for system diagrams. Run
its commands with `ARCHIFY_UPDATE_CHECK_DISABLED=1` in the environment so it
makes no network call. Its page offers ("Explainer") stay off unless the
user asks for a page. When it is not installed, draw the system in Mermaid
and do not install archify unasked; the plugin README says how.

**Mermaid.** Draw it with `@lekman/mmd` (`bunx @lekman/mmd`), which keeps
the source in a `.mmd` file and puts a themed SVG on the page. Prefer C4
(`C4Context`, `C4Container`) for a system and `sequenceDiagram` for the
order of calls. Follow [references/mermaid.md](references/mermaid.md) for
the workflow and the rules for each, and copy the layout of the examples in
`<this skill>/../../examples/mermaid/`.

**Step-through page.** One HTML file with a figure in the house style,
Back and Next buttons, and the words for each step. One model computes
every number in the figure and the text, and the page checks the model
against known answers. Follow
[references/step-through.md](references/step-through.md), and copy
`examples/step-through.html`. A README cannot run it, so a README gets a
workflow SVG instead.

The rest of this skill is about the hand-drawn SVG.

## 2. Choose the Type

Pick the type from what the diagram has to show. Do not draw an arrow where
there is no order. Then read the type's section in
[references/types.md](references/types.md) and open its example in
`examples/`. Copy the example's layout, not its words.

| Type         | Shows                                                                     | Layout                                                              | Numbered |
| ------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------- |
| Workflow     | Steps in order, with or without a loop                                    | Rows of three, and a cycle reads clockwise                          | Yes      |
| Groups       | Separate questions, each with its own options                             | One band for each group, with cards inside                          | No       |
| Routes       | Inputs that take different paths to one result                            | One row for each route, meeting a result on the right               | No       |
| Comparison   | The same stages set side by side for two subjects                         | One row for each subject under shared column heads                  | No       |
| Budget       | Parts of a whole, drawn to scale                                          | One bar split in proportion, with a line for a limit                | No       |
| Layers       | Controls or scopes that sit one inside another                            | Nested bands, the widest outside and the subject in the middle      | No       |
| Matrix       | Items placed on two scales, in four named quadrants                       | A two by two grid of bands, with axis arrows left and below         | No       |
| Grid of four | Four short lists that belong together, such as a SWOT                     | Two rows of two bands, each with a heading and four lines           | No       |
| Map          | Places, and what is at each                                               | A neutral outline with dots, joined to a column of boxes            | No       |
| Tree         | A hierarchy with relations in several directions                          | A root at the top centre, then rows of three                        | No       |
| Heatmap      | A share or a count for each pair from two lists, such as a score per team | Rows and columns of cells, shaded by value, with notes on the right | No       |

When none of these fits, say so and propose a new type with its layout
before drawing it. In the ai-toolkit repository, a new type is added to
this table, to `references/types.md` and to `examples/`, so the next
diagram of that kind looks the same.

## 3. Draw It

Write a short generator script in a scratch folder, not in the repository.
It imports the helpers and writes the SVG beside the page that uses it:

```python
import sys
sys.path.insert(0, "<plugin>/scripts")
from diagram import svg, box, arrow, text, HEAT_STYLE

body = box(30, 40, 1, "Person", "Set the goal", ["One line of description"], num=1)
body += arrow([(280, 102), (325, 102)])
body += box(325, 40, 2, "Agent", "Write the spec", ["Up to two lines"], num=2)
svg("docs/delivery-workflow.svg", 220, "Delivery workflow", "Two steps: ...", body)
```

`box(x, y, colour, label, title, lines, num=None)` takes colour 1, 2 or 3,
or 0 for neutral. `svg()` adds the shared styles, the dark theme, the arrow
head and the `<title>` and `<desc>`. A heatmap passes
`extra_style=HEAT_STYLE`. Read `diagram.py` for the class names when you
draw bands, dots or loose labels.

These rules hold for every type:

- Give each box a label in capitals, a title of up to three words and at
  most two lines of description.
- Let colour mean one thing in a diagram. In a workflow it is who owns the
  step. In most other types it is the group, the route or the row, and in a
  heatmap it is the size of the value. Write the same thing in text, in the
  box's label or the cell, so colour is never the only signal.
- Draw the main path solid. Draw optional inputs and feedback dashed, each
  with a short label.
- Use a `viewBox` 900 units wide. Titles are 20px, descriptions 15px, and no
  text is smaller than 12px.
- Use the system font stack. Load no external fonts, images or scripts.
- Keep the styles inside the file, with a `prefers-color-scheme: dark`
  block. Every box and band carries its own fill, and arrows and loose
  labels use a mid grey, so the diagram holds on a light or a dark page.
- Include `<title>` and `<desc>` elements.
- Use invented names, such as Acme, in an example. Never copy a client's
  names or figures into a diagram meant for another audience.

### Values

Sizes are in `viewBox` units.

| Part                       | Value                                                       |
| -------------------------- | ----------------------------------------------------------- |
| Box                        | 250 wide, 124 tall, corner radius 10, 2 px border           |
| Gap between boxes          | 45 across, 88 down in a workflow, 24 down between rows      |
| Margin                     | 30 at each side                                             |
| Number circle              | Radius 13, number 14px bold                                 |
| Box label                  | 12.5px bold, capitals, letter spacing 1.2px                 |
| Column heading             | The same as a box label, in the loose label colour          |
| Band                       | Corner radius 12, 1.5 px border, 24 padding                 |
| Band heading and its line  | 18px bold, then 14px                                        |
| Card inside a band         | 84 tall, a title and one line, no label                     |
| Cards across a band        | Three at 248 wide, or four at 174 wide                      |
| Arrows                     | 2.5 px line, dashes of 7 and 5 for optional paths           |
| Arrows and loose labels    | `#6f7780` on light, `#9198a1` on dark                       |
| Title and description text | `#1f2328` and `#32383f`, or `#f0f6fc` and `#d1d9e0` on dark |
| Band fill and border       | `#f6f8fa` and `#d0d7de`, or `#151b23` and `#3d444d` on dark |

There are three colours. Each has a fill, a border and a label colour, in a
light and a dark set. Use them in this order. A box that belongs to no
group, such as a start, a shared result or an unused share, is neutral. It
uses the band fill with a border of `#8c959f`, or `#656d76` on dark.

| Colour | In a workflow | Light fill, border, label       | Dark fill, border, label        |
| ------ | ------------- | ------------------------------- | ------------------------------- |
| First  | Person        | `#ddf4ff`, `#0969da`, `#0550ae` | `#121d2f`, `#4493f8`, `#79c0ff` |
| Second | Agent         | `#fff8c5`, `#9a6700`, `#7d4e00` | `#2a2111`, `#d29922`, `#e3b341` |
| Third  | Machine       | `#dafbe1`, `#1a7f37`, `#116329` | `#12261e`, `#3fb950`, `#56d364` |

## 4. Check It

```sh
python3 <plugin>/scripts/diagram.py check docs/delivery-workflow.svg
python3 <plugin>/scripts/diagram.py render docs/delivery-workflow.svg --out <scratch folder>
```

`check` lints the file against the rules above and exits non-zero with a
list of problems. `render` writes a light and a dark PNG. Open both and read
every label before the SVG is committed: overlapping text, a label outside
its box and an arrow through a box are not caught by `check`.

## 5. Place It on the Page

- The heading above the diagram names what it is, such as "Workflow".
- Embed it with an alt text of one to three words. Do not write a sentence
  of alt text.
- Do not put an explanatory paragraph under the diagram. For a workflow,
  put the step by step text in a collapsed `<details>` block with a
  `<summary>`, as a numbered list that matches the numbers in the diagram.
- For any other type, every amount and name in the diagram must also be in
  the page's text, in the section around it, in a table or in a collapsed
  `<details>` block. A reader who cannot see the image must lose nothing.
