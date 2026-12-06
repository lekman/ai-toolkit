# Step-Through Page

A step-through page explains how something changes, one step at a time: a
rate limiter, a cache, a queue, an election between servers. The reader
presses Next, and the figure, the numbers and the text move together.

It is one HTML file with no network use, under 60 KB, so it fits inline in a
blog post or a documentation site. GitHub does not run the script in a
README, so a README gets a workflow SVG, or a screenshot of the page linked
to the file.

Example: [`step-through.html`](../examples/step-through.html), a token
bucket rate limiter.

## One Model Drives Everything

The page holds one `PAGE` object, written in the page's own script.

| Part       | What it is                                                                                    |
| ---------- | --------------------------------------------------------------------------------------------- |
| `variants` | One or more named sets of parameters, such as two bucket sizes. Buttons switch between them   |
| `steps`    | The storyboard: what happens at each step, and a `text(state, params)` function for its words |
| `model`    | A pure function, `model(params, steps)`, that returns one state for each step                 |
| `draw`     | Sets the figure's text and classes from one state                                             |
| `checks`   | Known answers: for a variant and a step, the values the model must give                       |

Every number in the figure and in the text comes from the state that the
model returns. Never type a number from the example into a sentence. A step
text is a function, so it stays right when the reader switches variant or
the parameters change, and the check fails a page whose text is fixed.

## Write It

1. Copy the example page beside the page that uses it, and rename it.
2. Keep the engine, the block under "The step-through engine", unchanged.
3. Write the model first, as a pure function. Work out three to five
   answers by hand, such as "a burst of 15 into a bucket of 10 serves 10
   and rejects 5", and put them in `checks`.
4. Write four to eight steps. Each step changes one thing, and its text
   says what changed and why, in one or two sentences.
5. Draw the figure as an SVG in the house style: a `viewBox` 900 units
   wide, the box, band and colour classes from the example, a `<title>` and
   a `<desc>`. Give each element that changes an `id`, and let `draw` set
   its text or toggle the `off` class.
6. Add a second variant when a different parameter teaches something, such
   as a bigger bucket that absorbs the same burst.

Use invented names, such as Acme, in an example.

## Check It

```sh
python3 <plugin>/scripts/diagram.py check docs/rate-limit.html
python3 <plugin>/scripts/diagram.py render docs/rate-limit.html --out <scratch folder>
```

`check` lints the page and runs its checks in headless Chrome. It fails on
any of these:

- the page is larger than 60 KB, or loads a file or calls the network;
- the figure breaks the SVG rules;
- a step's text is fixed and not computed from the model;
- the model or a text throws an error;
- a check's value differs from the model's;
- the page has no checks.

`render` writes a light and a dark screenshot of every step. Open them and
read every label, as for an SVG.

## Place It on the Page

- Embed the file inline where the site allows a script, or in an `iframe`
  of the file. Link to it from a README, with a screenshot of one step.
- The page carries "All steps as text", a list of every step's words, so a
  reader who cannot see the figure loses nothing.
- The page reads `#step=2`, `#variant=1` and `#theme=dark` from its address,
  so a link can open a given step.
