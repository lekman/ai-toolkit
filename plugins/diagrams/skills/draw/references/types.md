# Diagram Types

The rules each type adds to the general ones in the skill. Read only the
section for the type you draw, and open its example in `../examples/`.

## Workflow

Example: [`workflow.svg`](../examples/workflow.svg).

Number the steps in reading order, with each number in a
filled circle at the top left of its box. Add a legend along the bottom.

## Groups

Example: [`groups.svg`](../examples/groups.svg).

Give each band a heading and one line under it that says what
the group decides or costs. Join two bands with a line of text when they
are independent, and with an arrow only when one follows the other. The
cards in a band may form a short sequence of their own.

## Routes

Example: [`routes.svg`](../examples/routes.svg).

Keep each route on one row and in one colour. Give the result
its own colour and place it level with the middle of the rows. Routes may
also start from one box and split.

## Comparison

Example: [`comparison.svg`](../examples/comparison.svg).

Put a heading in capitals above each column. Keep each
subject on one row and in one colour.

## Budget

Example: [`budget.svg`](../examples/budget.svg).

Make each part as wide as its share of the whole, and write its
amount as the title. Mark a limit with a dashed line and a label, and put
the scale under the bar.

## Layers

Example: [`layers.svg`](../examples/layers.svg).

Draw each layer as a band inside the one that encloses it, 24
in from every side, and give each its own colour. Put its name and one
line at the top left, and what makes it fail at the top right. Place the
subject in the middle as a neutral box.

## Matrix

Example: [`matrix.svg`](../examples/matrix.svg).

Draw the grid 720 by 440, with its left edge at 130, and make
each quadrant a band with no gap between them. Put each quadrant's name at
its top left as a box label in the loose label colour, because colour here
belongs to the items. Run a mid-grey axis arrow up the left side and one
along the bottom, each with a loose label that names the scale and its
direction. Draw each item as a dot of radius 8 in its group's colour, with
a 14px label 14 to its right that gives the item's name and its group in
brackets, so colour is never the only signal. Keep each label inside its
quadrant, and put a legend of the groups under the bottom axis.

## Grid of Four

Example: [`grid-of-four.svg`](../examples/grid-of-four.svg).

Draw four bands 411 by 236, 18 apart across and down,
three in the three colours and the fourth neutral. Put a box label and one
14px line at the top left of each, then four 15px lines that start with a
bullet, 34 apart.

## Map

Example: [`map.svg`](../examples/map.svg).

Draw the outline as a polygon with the neutral fill and border. It
is a sketch, not to scale. Mark each place with a dot of radius 8 in its
group's colour, and join it with a dashed loose line to a box 310 wide in a
column on the right, the boxes 150 apart. Put a band heading and its line
above the column.

## Tree

Example: [`tree.svg`](../examples/tree.svg).

Put the root box at the top centre and each level below it in a
row of up to three, 88 apart, and centre a shorter row. Give each level its
own colour, the three colours in order, and name the level in the box
label. A tree holds three levels and at most three boxes a level, which
keeps it near the eight boxes a hand-drawn SVG can hold. A larger
hierarchy is a Mermaid diagram. Draw the main relation as solid arrows
running down, the reverse relation as dashed arrows running up, and a
relation between siblings as dashed arrows with a head at each end, across
the gap. Say what each kind of arrow means in one line of loose labels
along the bottom, not on the arrows, because labels between the rows
collide with them.

## Heatmap

Example: [`heatmap.svg`](../examples/heatmap.svg).

Draw each cell 88 by 40 with corner radius 4, 4 apart,
with the first column at 164. Put each row's name in 15px, right-aligned
at 150, and each column's heading above it as a box label in the loose
label colour. Here colour is the size of the value, so use the heatmap
scale below, not the three colours. Write the value in every cell in 14px
bold, so colour is never the only signal. Mark up to three standout cells
with a 2.5 px outline in the title text colour, drawn 2 outside the cell
so it shows on every step, and a 12px number at the cell's top left.
Explain each in a note in a column at 650: a 14px bold line that names
the row, the column and the value, then up to two 14px lines. Put the
scale under the table as five swatches, each labelled with its range. A heatmap holds
at most eight rows and five columns. A larger grid is a table in the page.

The heatmap scale is one hue in five steps, each a fifth of the range. A
percentage uses 0 to 100. A count or any other value uses 0 to the largest
value the scale could show, such as the most incidents a team could have,
and the scale's labels give that range in its unit. A value on the line
between two steps takes the higher step, so every value has exactly one.
On a dark page the strongest step is the lightest, so a higher value
always stands out more.

| Step | Range           | Light fill, value text | Dark fill, value text |
| ---- | --------------- | ---------------------- | --------------------- |
| 1    | 0 to under 20%  | `#ddf4ff`, `#1f2328`   | `#121d2f`, `#f0f6fc`  |
| 2    | 20 to under 40% | `#b6e3ff`, `#1f2328`   | `#0c2d6b`, `#f0f6fc`  |
| 3    | 40 to under 60% | `#80ccff`, `#1f2328`   | `#0d419d`, `#f0f6fc`  |
| 4    | 60 to under 80% | `#54aeff`, `#1f2328`   | `#1158c7`, `#f0f6fc`  |
| 5    | 80 to 100%      | `#0550ae`, `#ffffff`   | `#79c0ff`, `#0d1117`  |
