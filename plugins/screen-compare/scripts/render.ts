/**
 * The HTML of the comparison report.
 *
 * Rendering is kept apart from report.ts, which reads and writes files, so
 * the tests can check the page without a browser or a work directory.
 */

import {
  decisions,
  earlierPoints,
  type FixState,
  matchLabel,
  type Pair,
  type SideName,
  totals,
  unreviewed,
  type Work,
} from "./work.ts";

/** How report.ts tells the page where its images are. */
export interface RenderOptions {
  /** One sentence on when and at what width the screens were captured. */
  captured?: string;
  /** The `src` of a screen's image, or null when it has none. */
  image: (side: SideName, name: string) => null | string;
  /** Whether an image links to itself, to open at full size. */
  link: boolean;
}

/**
 * Escape text for HTML.
 * @param text - Any text.
 * @returns The text, safe between tags and inside a quoted attribute.
 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Escape a finding or a note, and show its backtick spans as code.
 * @param text - The text as the reviewer wrote it.
 * @returns HTML.
 */
export function inline(text: string): string {
  return escapeHtml(text).replace(/`([^`]+)`/g, "<code>$1</code>");
}

function list(items: string[], kind: string): string {
  return items.length === 0
    ? `<p class="none">None.</p>`
    : `<ol class="${kind}">${items.map((item) => `<li>${inline(item)}</li>`).join("")}</ol>`;
}

const stateLabel: Record<FixState, string> = {
  fixed: "Fixed",
  open: "Still open",
  partly: "Partly fixed",
};

function earlierBlock(work: Work, pair: Pair): string {
  const points = earlierPoints(work, pair.id);
  if (points.length === 0) return "";
  const items = points
    .map(({ now, text }) => {
      const state = now?.state ?? "unchecked";
      const label = now === null ? "Not checked" : stateLabel[now.state];
      const note =
        now === null || now.note === ""
          ? ""
          : `<p class="note">${inline(now.note)}</p>`;
      return `<li><span class="state ${state}">${label}</span> ${inline(text)}${note}</li>`;
    })
    .join("");
  return `\n<div class="earlier"><h3>From the earlier run (${points.length})</h3><ol>${items}</ol></div>`;
}

function findingsBlock(work: Work, pair: Pair): string {
  const found = work.findings[pair.id];
  const earlier = earlierBlock(work, pair);
  if (!found) {
    return pair.built === null
      ? `<p class="none">Nothing was built for this screen.</p>${earlier}`
      : `<p class="pending">Not reviewed yet.</p>${earlier}`;
  }
  const differs = work.earlier === null ? "Differs" : "New differences";
  const intended =
    found.intended.length === 0
      ? ""
      : `\n<div class="intended"><h3>Different on purpose (${found.intended.length})</h3>${list(found.intended, "chosen")}</div>`;
  return `<div class="findings">
  <div><h3 class="ok">Matches (${found.matches.length})</h3>${list(found.matches, "ok")}</div>
  <div><h3 class="bad">${differs} (${found.differs.length})</h3>${list(found.differs, "bad")}</div>
</div>${earlier}${intended}`;
}

function figure(
  work: Work,
  pair: Pair,
  side: SideName,
  options: RenderOptions,
): string {
  const label = escapeHtml(work.config[side].label);
  const shot = pair[side];
  if (shot === null) {
    return `<figure><figcaption>${label}</figcaption><p class="pending">Not built.</p></figure>`;
  }
  const caption = `<figcaption>${label} · <code>${escapeHtml(shot.target)}</code></figcaption>`;
  const src = options.image(side, shot.name);
  if (src === null) {
    return `<figure>${caption}<p class="pending">No screenshot.</p></figure>`;
  }
  const image = `<img loading="lazy" src="${escapeHtml(src)}" alt="${label}: ${escapeHtml(pair.title)}">`;
  return `<figure>${caption}${options.link ? `<a href="${escapeHtml(src)}">${image}</a>` : image}</figure>`;
}

function chosenBlock(work: Work): string {
  const { intended } = work.config;
  if (intended.length === 0) return "";
  return `<section id="chosen">
<header><h2>Different on purpose</h2><p>These differences were chosen before the review. Under a pair, each is listed at most once and does not count as a difference.</p></header>
${list(intended, "chosen")}
</section>`;
}

function decideBlock(work: Work): string {
  const questions = decisions(work);
  if (questions.length === 0) return "";
  const number = new Map(work.config.pairs.map((pair, i) => [pair.id, i + 1]));
  const items = questions
    .map((decision) => {
      const options =
        decision.options.length === 0
          ? ""
          : `<ul>${decision.options.map((option) => `<li>${inline(option)}</li>`).join("")}</ul>`;
      const blocks =
        decision.blocks === ""
          ? ""
          : `<p class="blocks">Blocks: ${inline(decision.blocks)}</p>`;
      const from = decision.pairs
        .filter((id) => number.has(id))
        .map((id) => `<a href="#p${number.get(id)}">${number.get(id)}</a>`);
      const pairs =
        from.length === 0
          ? ""
          : `<p class="from">From pair ${from.join(", ")}</p>`;
      return `<li><strong>${inline(decision.question)}</strong>${options}${blocks}${pairs}</li>`;
    })
    .join("");
  return `<section id="decide">
<header><h2>To decide</h2><p>Questions the comparison cannot answer. Each needs a person.</p></header>
<ol class="decide">${items}</ol>
</section>`;
}

/**
 * The sentence with the totals, or none before any pair is reviewed.
 * @param work - The work directory.
 * @returns For example "2 pairs. 9 findings match and 4 differ."
 */
export function totalsLine(work: Work): string {
  if (Object.keys(work.findings).length === 0) return "";
  const sum = totals(work);
  const count = work.config.pairs.length;
  const open = unreviewed(work).length;
  const asked = decisions(work).length;
  const { fixed, open: still, partly, unchecked } = sum.earlier;
  const carried = fixed + partly + still + unchecked;
  const differ =
    work.earlier === null
      ? sum.differs === 1
        ? "differs"
        : "differ"
      : sum.differs === 1
        ? "is a new difference"
        : "are new differences";
  return [
    `${count} pair${count === 1 ? "" : "s"}.`,
    `${sum.matches} finding${sum.matches === 1 ? " matches" : "s match"} and ${sum.differs} ${differ}.`,
    ...(carried > 0
      ? [
          `Of ${carried} from the earlier run, ${fixed} fixed, ${partly} partly fixed and ${still} still open${unchecked > 0 ? `, with ${unchecked} not checked` : ""}.`,
        ]
      : []),
    ...(sum.intended > 0 ? [`${sum.intended} more differ on purpose.`] : []),
    ...(open > 0 ? [`${open} not reviewed yet.`] : []),
    ...(asked > 0
      ? [`${asked} question${asked === 1 ? "" : "s"} to decide, at the end.`]
      : []),
  ].join(" ");
}

const style = `
:root{--bg:#f6f6f6;--surface:#fff;--fg:#1c2024;--muted:#5b636c;--line:#d9dce0;--link:#1f5fa8;--ok:#256b35;--bad:#a8321c;--note:#6a5a12}
@media (prefers-color-scheme:dark){:root{--bg:#14161a;--surface:#1d2025;--fg:#e7e9ec;--muted:#a1a8b0;--line:#32363c;--link:#8ab8ee;--ok:#7fc68c;--bad:#f08a70;--note:#d8c56a}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}
.top{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:12px 16px}
.top h1{font-size:18px;margin:0 0 4px}.top p{margin:0 0 6px;color:var(--muted);font-size:13px;max-width:110ch}
nav{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px}nav a{color:var(--link);text-decoration:none}
nav a span{display:inline-block;min-width:1.4em;padding:0 5px;border-radius:9px;background:var(--bad);color:var(--surface);font-size:11px;text-align:center}
section{padding:24px 16px;border-bottom:1px solid var(--line)}section h2{margin:0;font-size:17px}section header p{margin:4px 0 12px;color:var(--muted)}
.match{font-size:12px;font-weight:500;padding:1px 7px;border-radius:9px;border:1px solid var(--line);color:var(--muted);vertical-align:2px}
.match.nearest,.match.missing{border-color:var(--bad);color:var(--bad)}
.pair,.findings{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
figure{margin:0;min-width:0}figcaption{padding:4px 0;font-size:13px;color:var(--muted);overflow-wrap:anywhere}
img{width:100%;height:auto;border:1px solid var(--line);border-radius:6px;background:#fff;display:block}
.findings{margin-top:16px}
.findings>div,.intended,.earlier{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:12px 16px}
.intended,.earlier{margin-top:16px}
.state{display:inline-block;padding:0 7px;border-radius:9px;border:1px solid currentColor;font-size:12px;color:var(--muted)}
.state.fixed{color:var(--ok)}.state.partly{color:var(--note)}.state.open{color:var(--bad)}.note{margin:2px 0 0;color:var(--muted);font-size:13px}
h3{margin:0 0 6px;font-size:14px}h3.ok{color:var(--ok)}h3.bad{color:var(--bad)}.intended h3{color:var(--note)}
ol{margin:0;padding-left:20px}li{margin:4px 0}
.pending,.none{color:var(--muted);font-style:italic;margin:12px 0 0}
.decide>li{margin:12px 0}.decide ul{margin:4px 0;padding-left:20px}
.blocks,.from{margin:4px 0 0;color:var(--muted);font-size:13px}.from a{color:var(--link)}
code{font-size:12px}
@media (max-width:900px){.pair,.findings{grid-template-columns:1fr}}
`;

/**
 * The whole report page.
 * @param work - The work directory.
 * @param options - Where the images are and what the page says about the capture.
 * @returns An HTML document.
 */
export function renderReport(work: Work, options: RenderOptions): string {
  const { heading, pairs, summary } = work.config;
  const navigation = pairs
    .map((pair, i) => {
      const left = earlierPoints(work, pair.id).filter(
        ({ now }) => now?.state !== "fixed",
      ).length;
      const found = work.findings[pair.id]?.differs.length;
      const count =
        found === undefined && left === 0 ? undefined : (found ?? 0) + left;
      const badge = count === undefined ? "" : ` <span>${count}</span>`;
      return `<a href="#p${i + 1}">${escapeHtml(pair.title)}${badge}</a>`;
    })
    .join("");
  const sections = pairs
    .map(
      (pair, i) => `<section id="p${i + 1}">
<header><h2>${i + 1}. ${escapeHtml(pair.title)} <small class="match ${pair.match}">${matchLabel[pair.match]}</small></h2>${pair.note === "" ? "" : `<p>${inline(pair.note)}</p>`}</header>
<div class="pair">
  ${figure(work, pair, "reference", options)}
  ${figure(work, pair, "built", options)}
</div>
${findingsBlock(work, pair)}
</section>`,
    )
    .join("\n");
  const decide = decideBlock(work);
  const lead = [summary, options.captured ?? "", totalsLine(work)]
    .filter((part) => part !== "")
    .map((part, i) =>
      i === 0 && summary !== "" ? inline(part) : escapeHtml(part),
    )
    .join(" ");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(heading)}</title>
<style>${style}</style></head><body>
<div class="top"><h1>${escapeHtml(heading)}</h1>${lead === "" ? "" : `<p>${lead}</p>`}<nav>${navigation}${decide === "" ? "" : `<a href="#decide">To decide</a>`}</nav></div>
${chosenBlock(work)}
${sections}
${decide}
</body></html>
`;
}
