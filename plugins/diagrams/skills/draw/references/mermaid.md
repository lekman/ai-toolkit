# Mermaid With mmd

Draw Mermaid diagrams with [`@lekman/mmd`](https://www.npmjs.com/package/@lekman/mmd).
It keeps each diagram in its own `.mmd` file, renders it to a themed SVG and
puts the image link in the Markdown page. The page never holds a fenced
Mermaid block, so the diagram looks the same on GitHub, in an editor and in
a PDF.

It needs [Bun](https://bun.sh): the published command runs under Bun, so
`npx` alone cannot start it. Run it with `bunx @lekman/mmd`. Rendering starts
a headless Chromium, so the first run downloads one when the machine has none.

## Workflow

1. **Config.** When the repository has no `.mermaid.json` at its root, run
   `mmd config`. It writes the default themes, which use the same fills as
   the hand-drawn SVGs, and sets `outputDir` to `docs/mmd`.
2. **Source.** Write the diagram to `<outputDir>/<name>.mmd`. Use a name that
   says what it shows, such as `booking-context`.
3. **Anchor.** Put `<!-- mmd:<name> -->` in the Markdown page where the
   diagram goes, on a line of its own.
4. **Sync.** Run `mmd sync`. It renders every stale `.mmd` to `.svg` and
   writes the image link under each anchor. `mmd sync --force` renders all.
5. **Look.** Open the SVG, or a PNG of it, and read every label. Mermaid
   places C4 labels on the line's midpoint, and two lines that cross put
   their labels on top of each other. Fix that in the source (see C4 below)
   and sync again.
6. **Commit** the `.mmd` and the `.svg` together. Do not edit the SVG or the
   image link by hand; the next sync overwrites them.

An existing page with fenced Mermaid blocks moves over with
`mmd convert <file>`, and `mmd check` lists any block left inline.

Do not add `%%{init}%%` theme lines. mmd adds the theme from `.mermaid.json`.

## Choose the Diagram

Prefer these two. Use another Mermaid type only when neither fits.

| Shows                                                       | Mermaid type                                   |
| ----------------------------------------------------------- | ---------------------------------------------- |
| A system, the people who use it and the systems it talks to | `C4Context`                                    |
| The deployable parts of one system and how they talk        | `C4Container`                                  |
| The parts inside one container                              | `C4Component`                                  |
| The order of calls between parts for one request or task    | `sequenceDiagram`                              |
| Database tables, classes or states                          | `erDiagram`, `classDiagram`, `stateDiagram-v2` |
| A process with decisions, too big to lay out by hand        | `flowchart`                                    |

## C4

- Draw one level per diagram, and start with the context. Add a container
  diagram only when the reader needs to see inside the system.
- Keep a context diagram to about six elements and a container diagram to
  about six as well. Mermaid lays C4 out in rows in the order the elements
  are declared and does not avoid crossings, so every extra element adds a
  crossed line.
- Declare elements in reading order: people first, then the system or its
  boundary, then external systems. Put an external system that only one
  container talks to right after that container.
- Give every element a description and every `Rel` a protocol, such as
  `Rel(api, db, "Reads and writes", "SQL")`.
- Use `System_Ext` and `Container_Ext` for anything the team does not own.
  Use `ContainerDb` for a data store.
- Move a label that sits on a box or another label with
  `UpdateRelStyle(from, to, $offsetX="-50", $offsetY="-40")`. Offsets are in
  pixels from the line's midpoint.
- A container diagram that needs more than six elements, or keeps crossing
  after reordering, is two diagrams. Split it by flow, such as booking and
  notification.

## Sequence

- Start with `autonumber`, so the text can refer to step numbers.
- Declare every participant in the order they appear, left to right. Use
  `actor` for a person and `participant X as Name` for a system.
- Draw a call with `->>` and a reply with `-->>`, so replies are dashed.
- Write each message as a short verb phrase or the real request, such as
  `POST /bookings` or `201 Created`.
- Show a choice with `alt` and `else`, a retry with `loop`, and work that
  runs at the same time with `par`. Keep to one level of nesting.
- Keep a diagram to about six participants and fifteen messages. Split a
  longer flow into one diagram per stage.

## Examples

The plugin's `examples/mermaid/` folder holds a C4 context, a C4 container
and a sequence diagram, each as `.mmd` source, the SVG mmd made and a PNG.
Copy their structure, not their words.
