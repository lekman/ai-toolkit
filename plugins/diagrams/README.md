# Diagrams

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Diagrams in one house style, on every machine and in every repository that
has the plugin. A diagram of an idea, a process or a set of values is an SVG
laid out by hand to fixed values, with a light and a dark theme. A diagram of
a system drawn from code goes to [archify](https://github.com/tt-a1i/archify)
when it is installed, else to Mermaid.

```text
/plugin install diagrams@ai-toolkit
```

## Skills

- **[draw](skills/draw/SKILL.md)** chooses the form and the type, then draws
  the SVG with the plugin's script, checks it and places it on the page. It
  holds every value needed: eleven types, their layout, the three colours and
  their dark set, and the sizes. Each type has its own rules in
  [references/types.md](skills/draw/references/types.md) and an example in
  `skills/draw/examples/`, such as
  [workflow.svg](skills/draw/examples/workflow.svg). It also builds a
  step-through page, described below.
- **[check](skills/check/SKILL.md)** lints SVGs and step-through pages
  against the rules and renders each in both themes to read every label. Run it before committing an SVG,
  or across a repository.

## The Script

[scripts/diagram.py](scripts/diagram.py) needs Python 3.8 or later and
nothing else.

| Use                                     | What it does                                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `from diagram import svg, box, arrow`   | The shared styles, the dark theme, an arrow head, boxes and text, for a short generator script                                                         |
| `diagram.py check <file.svg>...`        | Lints each file: a 900 wide viewBox, a title and description, a dark block, no text under 12px, no scripts, images or external files, the system fonts |
| `diagram.py render <file.svg> --out D`  | Writes a light and a dark PNG, with Quick Look on macOS, else Chrome or Chromium, else `rsvg-convert`                                                  |
| `diagram.py check <page.html>...`       | Lints a step-through page, then runs its checks in headless Chrome: known answers, and narration computed from the model                               |
| `diagram.py render <page.html> --out D` | Writes a light and a dark screenshot of every step, with Chrome or Chromium                                                                            |

## Gallery

### Hand-Drawn SVG

Each type has its own rules in
[references/types.md](skills/draw/references/types.md). The images below are
the examples the draw skill copies. They follow the reader's light or dark
theme.

| Type         | Shows                                                                     |
| ------------ | ------------------------------------------------------------------------- |
| Workflow     | Steps in order, with or without a loop                                    |
| Groups       | Separate questions, each with its own options                             |
| Routes       | Inputs that take different paths to one result                            |
| Comparison   | The same stages set side by side for two subjects                         |
| Budget       | Parts of a whole, drawn to scale                                          |
| Layers       | Controls or scopes that sit one inside another                            |
| Matrix       | Items placed on two scales, in four named quadrants                       |
| Grid of four | Four short lists that belong together, such as a SWOT                     |
| Map          | Places, and what is at each                                               |
| Tree         | A hierarchy with relations in several directions                          |
| Heatmap      | A share or a count for each pair from two lists, such as a score per team |

#### Workflow

![Workflow](skills/draw/examples/workflow.svg)

#### Groups

![Groups](skills/draw/examples/groups.svg)

#### Routes

![Routes](skills/draw/examples/routes.svg)

#### Comparison

![Comparison](skills/draw/examples/comparison.svg)

#### Budget

![Budget](skills/draw/examples/budget.svg)

#### Layers

![Layers](skills/draw/examples/layers.svg)

#### Matrix

![Matrix](skills/draw/examples/matrix.svg)

#### Grid of Four

![Grid of four](skills/draw/examples/grid-of-four.svg)

#### Map

![Map](skills/draw/examples/map.svg)

#### Tree

![Tree](skills/draw/examples/tree.svg)

#### Heatmap

![Heatmap](skills/draw/examples/heatmap.svg)

### Step-Through Page

One HTML file that explains how something changes, one step at a time. One
model computes every number in the figure and the text, and known answers in
the page check it. The example is a token bucket rate limiter with two bucket
sizes, 17 KB with no network use. GitHub cannot run it, so this is a
screenshot of step 2; open
[step-through.html](skills/draw/examples/step-through.html) in a browser to
step through it. The rules are in
[references/step-through.md](skills/draw/references/step-through.md).

![Step-through page](examples/step-through/step-2.png)

The idea comes from [Visualize](https://github.com/Aaryan1524/Visualize)
(MIT), read and run in isolation at commit `3818769` as the
[third-party skills](../../practices/engineering/third-party-skills.md)
practice asks. The decision was to take the idea:

- **Taken:** one model that drives the picture, the readouts and the tests;
  a storyboard of steps; checks against known answers; a headless
  screenshot of each step.
- **Left out:** the 3D engine, the voice, the reviewer subagents and the
  533 MB of dependencies. Its page for the same token bucket was 9.2 MB and
  took about eleven times longer to build than a plain page.
- **Fixed:** its narration was fixed text, so under a second variant the
  words disagreed with the numbers. Here every step's text is a function of
  the model's state, and `check` fails a page whose text is fixed.

### Mermaid With mmd

When archify is not installed, the draw skill draws a system in Mermaid with
[`@lekman/mmd`](https://www.npmjs.com/package/@lekman/mmd), and prefers C4
and sequence diagrams. The rules are in
[references/mermaid.md](skills/draw/references/mermaid.md). Each example
below links to its source.

#### C4 Context

[c4-context.mmd](examples/mermaid/c4-context.mmd)

![C4 context](examples/mermaid/c4-context.png)

#### C4 Container

[c4-container.mmd](examples/mermaid/c4-container.mmd)

![C4 container](examples/mermaid/c4-container.png)

#### Mermaid Sequence

[sequence.mmd](examples/mermaid/sequence.mmd)

![Sequence](examples/mermaid/sequence.png)

The repository's `.mermaid.json` points mmd at `examples/mermaid/`. To
render them again after an edit, run this from the repository root, then
make the PNGs from the SVGs:

```sh
bunx @lekman/mmd render --force
```

### Archify

The same booking system drawn by archify from a JSON description. Each
example links to its source. Archify writes an interactive HTML page; these
PNGs come from its static SVG export.

#### Archify Architecture

[architecture.json](examples/archify/architecture.json)

![Archify architecture](examples/archify/architecture.png)

#### Archify Sequence

[sequence.json](examples/archify/sequence.json)

![Archify sequence](examples/archify/sequence.png)

To draw one again, with archify installed:

```sh
export ARCHIFY_UPDATE_CHECK_DISABLED=1
A=~/.claude/skills/archify
node "$A/bin/archify.mjs" finalize architecture examples/archify/architecture.json out.html --quality showcase --json
node "$A/bin/export-svg.mjs" out.html out.svg light
```

## Archify for System Diagrams

[Archify](https://github.com/tt-a1i/archify) is a third-party skill
(Apache-2.0) that draws architecture, sequence, data flow, lifecycle, ERD,
class, tree, timeline and waterfall diagrams from a JSON description or a
repository. It validates each diagram in a real browser and writes an
interactive HTML page, and exports a static SVG for a README. The draw skill
uses it for system diagrams when it is installed, and leaves the rest to the
hand-drawn types. This plugin does not bundle or install it.

It needs Node.js 18 or later, and Chrome or Chromium for its browser check.
Two of its defaults change what a session does, so set them when you install
it:

- Each delivery checks `archify.si` for a newer release. Set
  `ARCHIFY_UPDATE_CHECK_DISABLED=1` in the `env` of `~/.claude/settings.json`
  to stop the call.
- It offers an "Explainer" page at the end of long answers. Add the line
  `[archify explainer: on-demand]` to `~/.claude/CLAUDE.md` so it makes a
  page only when asked.

To install a pinned release into the personal skills folder, or to update
to a newer tag after reading its release notes, set the tag and run:

```sh
TAG=v3.3.5
SRC="$(mktemp -d)"
git clone --depth 1 --branch "$TAG" https://github.com/tt-a1i/archify "$SRC"
rm -rf ~/.claude/skills/archify
cp -R "$SRC/archify" ~/.claude/skills/archify
rm -rf "$SRC"
```

Each run clones into a new folder and replaces the installed skill, so an
update leaves no files from the old release.
