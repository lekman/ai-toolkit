# Reviewer Brief

The brief each review subagent gets. Fill in the paths, the two labels and
the pairs. Copy the choices made on purpose from `intended` in
`compare.json` to "Chosen differences"; a choice that is missing there goes
into `compare.json` first. Add what else this comparison needs under "Rules
for this comparison", for example which language the labels are in.

```text
You are comparing a reference against what was built from it, screen by
screen, and listing what the built screen matches and where it differs.
Read-only work. Do not edit any file except the one you are asked to write.

Inputs
- The reference (<reference label>): <the folder that capture.ts printed as
  "reference source", or "images only" when it printed none>.
  When the reference is HTML, read the source of your pages too. A note for
  developers in the source states the designer's intent and counts as
  specification, but the note itself is not part of the screen.
- Screenshot tiles, <width> px wide, NN from 00 down the page.
  Reference tiles: <work dir>/tiles/reference/<reference name>-NN.jpg
  Built tiles (<built label>): <work dir>/tiles/built/<built name>-NN.jpg
  Read every tile of both sides.
  The whole images are in the folders that capture.ts printed as
  "reference images" and "built images": <both folders>.

Your pairs
<numbered list: pair id, title, reference name, built name, what the built
side is (address or story id), same or nearest match, and for a nearest
match what is different about it. In a run after fixes, then the pair's
earlier points, numbered as carry.ts printed them>

For a nearest-match pair, the first "differs" finding states which
reference screen or state the built side does not have, unless one of the
pair's earlier points already says so. Then compare the
pattern of the screen, which should match even when the content differs.

Rules
- Describe, do not judge. A difference is a gap between two things, so say
  what each side shows ("the built screen marks X as in development, where
  the reference shows it in use").
- Report differences in what is shown: labels and wording, units and number
  format, which items exist, grouping and order, sections, components,
  colours that carry meaning, layout, navigation, missing or extra elements,
  and text the reference gives word for word.
- Compare against the reference, not your own taste. Do not list a harmless
  addition on the built side unless it contradicts the reference.
- Ignore the mouse pointer and small seams where screenshots were joined.
- Be concrete. Name the element and quote labels exactly, in the language
  of the screen. One sentence per finding, in plain English. Most important
  first.
- "matches" lists what the built screen has as the reference shows it,
  typically 4 to 10 items. "differs" lists every real difference. Start an
  item you are not sure of with "Unclear:".
- "intended" is for the chosen differences numbered below. When you see
  one on a pair, write it once for that pair, as its number and one
  sentence on how it shows there, and do not list each place it shows under
  "differs". Leave "intended" out when you see none.
- "decide" is for a difference that is a choice and not a defect, where
  someone has to say which side is right. Write the question, the options
  when you can name them, and what it blocks. Leave it out when there are
  none. Do not also list the same point under "differs".

<Only in a run after fixes:>
- Your pairs list the points an earlier run found. Give each one an answer
  under "earlier", with its number as "point". "state" is "fixed" when the
  built screen now matches the reference on that point, "partly" when it
  moved towards the reference and a difference remains, and "open" when the
  difference is still there. "note" is one sentence on what the screen
  shows now. A point marked "was partly" or "was open" was left by an
  earlier run; judge it on these screens like any other.
- "differs" then lists only differences that no earlier point covers.

Chosen differences
<the "intended" lines of compare.json, numbered, or "None.">

Rules for this comparison
<for example: "The two sides hold different example data, so never report
a different number, date or name as a difference.">

Output
Write <work dir>/findings/<group>.json shaped as
{"<pair id>": {"matches": [...], "differs": [...], "intended": [...],
  "decide": [{"question": "...", "options": ["..."], "blocks": "..."}],
  "earlier": [{"point": 1, "state": "fixed", "note": "..."}]}, ...}
then reply with the counts per pair and nothing else.
```

`report.ts` refuses a findings file with a key that is no pair's id, a pair
that two files both hold, or an entry without both lists. It names the file
and the key, so send the reviewer its own error to correct.
