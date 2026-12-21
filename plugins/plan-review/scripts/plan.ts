/**
 * Reads a plan file (`.plan-review/plan.md`) into a model with stable ids:
 * decisions D1, D2…, views V1, V2… and steps by their number.
 *
 * The format follows jordyvanvorselen/herdr-architect (MIT), see NOTICE.
 * Parsing never throws: anything malformed is left for the check to report.
 */

export const SECTIONS = ["Decisions", "Views", "Steps", "Risks"] as const;
export type Section = (typeof SECTIONS)[number];
export const REQUIRED: readonly Section[] = ["Views", "Steps"];

export interface Option {
  text: string;
  recommended: boolean;
  line: number;
}

export interface Decision {
  id: string;
  question: string;
  options: Option[];
  context: string;
  line: number;
}

export interface View {
  id: string;
  kind: string;
  title: string;
  heading: string;
  prose: string;
  /** The first d2 block of the view, with a trailing newline, or "" when it has none. */
  source: string;
  /** The plan line of the first line inside the d2 block. */
  sourceLine: number | null;
  d2Blocks: number;
  line: number;
}

export interface Step {
  id: number;
  title: string;
  depends: number[];
  dependsInvalid: string[];
  touches: string[];
  pr: string | null;
  detail: string;
  line: number;
}

export interface Plan {
  title: string | null;
  titleLine: number | null;
  goal: string | null;
  sections: { name: string; canonical: Section | null; line: number }[];
  decisions: Decision[];
  views: View[];
  steps: Step[];
  risks: { text: string; line: number }[];
  /** The line of a code fence that opens and never closes, or null. */
  unclosedFence: number | null;
}

interface Line {
  raw: string;
  n: number;
  /** The line opens, closes or sits inside a fenced block. */
  code: boolean;
  fenceOpen?: string;
  fenceClose?: boolean;
}

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w-]*)/;

function scan(text: string): { lines: Line[]; unclosed: number | null } {
  const out: Line[] = [];
  let fence: string | null = null;
  let opened = 0;
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .forEach((raw, i) => {
      const m = FENCE.exec(raw);
      if (!fence && m) {
        fence = m[1]!;
        opened = i + 1;
        out.push({ raw, n: i + 1, code: true, fenceOpen: m[2]!.toLowerCase() });
      } else if (
        fence &&
        raw.trim().startsWith(fence) &&
        raw.trim().replace(/[`~]/g, "") === ""
      ) {
        out.push({ raw, n: i + 1, code: true, fenceClose: true });
        fence = null;
      } else out.push({ raw, n: i + 1, code: fence !== null });
    });
  return { lines: out, unclosed: fence ? opened : null };
}

const canonical = (name: string): Section | null =>
  SECTIONS.find((s) => s.toLowerCase() === name.trim().toLowerCase()) ?? null;

const prose = (lines: Line[]) =>
  lines
    .map((l) => l.raw)
    .join("\n")
    .replace(/^\n+|\s+$/g, "");

const list = (value: string) =>
  value
    .split(/[,;]/)
    .map((s) => s.trim().replace(/^`|`$/g, ""))
    .filter(Boolean);

interface Block {
  heading: string;
  line: number;
  body: Line[];
}

/** The `### ` blocks of a section, outside code. */
function blocks(body: Line[]): Block[] {
  const out: Block[] = [];
  for (const l of body) {
    const m = !l.code && /^###\s+(.*?)(?:\s+#+)?\s*$/.exec(l.raw);
    if (m) out.push({ heading: m[1]!, line: l.n, body: [] });
    else out.at(-1)?.body.push(l);
  }
  return out;
}

function decision(block: Block, index: number): Decision {
  const written = /^D(\d+)\s*[:.]\s*/i.exec(block.heading);
  const options: Option[] = [];
  const context: Line[] = [];
  for (const l of block.body) {
    const m = !l.code && /^[-*+]\s+(.*)$/.exec(l.raw);
    if (m) {
      const rec = /^\(recommended\)\s*/i.exec(m[1]!);
      options.push({
        text: m[1]!.slice(rec ? rec[0].length : 0).trim(),
        recommended: !!rec,
        line: l.n,
      });
    } else if (l.raw.trim()) context.push(l);
  }
  return {
    id: written ? `D${Number(written[1])}` : `D${index + 1}`,
    question: block.heading.slice(written ? written[0].length : 0).trim(),
    options,
    context: prose(context),
    line: block.line,
  };
}

function view(block: Block, index: number): View {
  const colon = block.heading.indexOf(":");
  const found: { start: number; lines: string[] }[] = [];
  const text: Line[] = [];
  let current: { start: number; lines: string[] } | null = null;
  for (const l of block.body) {
    if (!current && l.fenceOpen === "d2") {
      current = { start: l.n + 1, lines: [] };
    } else if (current) {
      if (l.fenceClose) {
        found.push(current);
        current = null;
      } else current.lines.push(l.raw);
    } else text.push(l);
  }
  if (current) found.push(current);
  const first = found[0];
  return {
    id: `V${index + 1}`,
    kind: (colon >= 0 ? block.heading.slice(0, colon) : block.heading).trim(),
    title: colon >= 0 ? block.heading.slice(colon + 1).trim() : "",
    heading: block.heading,
    prose: prose(text),
    source: first ? first.lines.join("\n") + "\n" : "",
    sourceLine: first ? first.start : null,
    d2Blocks: found.length,
    line: block.line,
  };
}

function steps(body: Line[]): Step[] {
  const out: Step[] = [];
  const details: string[][] = [];
  for (const l of body) {
    const head = !l.code && /^(\d+)[.)]\s+(.*)$/.exec(l.raw);
    if (head) {
      out.push({
        id: Number(head[1]),
        title: head[2]!.trim(),
        depends: [],
        dependsInvalid: [],
        touches: [],
        pr: null,
        detail: "",
        line: l.n,
      });
      details.push([]);
      continue;
    }
    const step = out.at(-1);
    if (!step) continue;
    const field =
      !l.code && /^\s*[-*+]\s+(depends|touches|pr)\s*:\s*(.*)$/i.exec(l.raw);
    if (field) {
      const key = field[1]!.toLowerCase();
      const value = field[2]!.trim();
      if (key === "depends")
        for (const token of list(value)) {
          const n = /^(?:step\s*)?(\d+)$/i.exec(token);
          if (n) step.depends.push(Number(n[1]));
          else step.dependsInvalid.push(token);
        }
      else if (key === "touches") step.touches.push(...list(value));
      else step.pr = value || null;
    } else details.at(-1)!.push(l.raw.replace(/^ {1,4}/, ""));
  }
  out.forEach((s, i) => {
    s.detail = details[i]!.join("\n").replace(/^\n+|\s+$/g, "");
  });
  return out;
}

function risks(body: Line[]) {
  const out: { text: string; line: number }[] = [];
  for (const l of body) {
    const m = !l.code && /^[-*+]\s+(.*)$/.exec(l.raw);
    if (m) out.push({ text: m[1]!.trim(), line: l.n });
    else if (out.length && /^\s+\S/.test(l.raw))
      out.at(-1)!.text += " " + l.raw.trim();
  }
  return out;
}

/** Reads a plan's Markdown into its model. */
export function parsePlan(text: string): Plan {
  let title: string | null = null;
  let titleLine: number | null = null;
  const goal: string[] = [];
  const sections: {
    name: string;
    canonical: Section | null;
    line: number;
    body: Line[];
  }[] = [];
  const scanned = scan(String(text ?? ""));
  for (const l of scanned.lines) {
    const h1 = !l.code && /^#\s+(.*?)(?:\s+#+)?\s*$/.exec(l.raw);
    const h2 = !l.code && /^##\s+(.*?)(?:\s+#+)?\s*$/.exec(l.raw);
    if (h1 && title === null && !sections.length) {
      title = h1[1]!;
      titleLine = l.n;
    } else if (h2)
      sections.push({
        name: h2[1]!,
        canonical: canonical(h2[1]!),
        line: l.n,
        body: [],
      });
    else if (sections.length) sections.at(-1)!.body.push(l);
    else if (!l.code && /^>\s?/.test(l.raw))
      goal.push(l.raw.replace(/^>\s?/, "").trim());
  }
  const goalText = goal.join(" ").trim();
  const body = (name: Section) =>
    sections.find((s) => s.canonical === name)?.body ?? [];
  return {
    title,
    titleLine,
    goal: goalText ? goalText.replace(/^goal\s*:\s*/i, "") : null,
    sections: sections.map(({ name, canonical, line }) => ({
      name,
      canonical,
      line,
    })),
    decisions: blocks(body("Decisions")).map(decision),
    views: blocks(body("Views")).map(view),
    steps: steps(body("Steps")),
    risks: risks(body("Risks")),
    unclosedFence: scanned.unclosed,
  };
}
