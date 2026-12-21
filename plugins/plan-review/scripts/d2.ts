/**
 * Runs the `d2` binary on one view: validates it, renders it to SVG and lists
 * the shapes and connections the SVG holds. Every view gets the same
 * classes from PRELUDE, so a plan describes structure and never colours.
 */
import { spawnSync } from "node:child_process";

/** Shape classes: what kind of thing a part is. */
export const SHAPES = ["service", "store", "queue", "person", "external"];
/** Status classes: what the plan does to a part. */
export const STATUSES = ["new", "changed", "removed"];
export const CLASSES = [...SHAPES, ...STATUSES];

export const PRELUDE = `classes: {
  service: {shape: rectangle}
  store: {shape: cylinder}
  queue: {shape: queue}
  person: {shape: person}
  external: {shape: cloud}
  new: {style: {fill: "#dafbe1"; stroke: "#1a7f37"; stroke-width: 2; font-color: "#0f3d1c"}}
  changed: {style: {fill: "#fff8c5"; stroke: "#9a6700"; stroke-width: 2; font-color: "#3d2c00"}}
  removed: {style: {fill: "#ffebe9"; stroke: "#cf222e"; stroke-width: 2; stroke-dash: 4; font-color: "#5c0a10"}}
}
`;
const PRELUDE_LINES = PRELUDE.split("\n").length - 1;

export interface Diagnostic {
  severity: "error" | "warning";
  message: string;
  /** The line in the view's own d2 block, counted from 1. */
  line: number | null;
}

/** The d2 binary on the PATH, or null when there is none. */
export function d2Binary(env = process.env): null | string {
  const found = spawnSync("sh", ["-c", "command -v d2"], {
    encoding: "utf8",
    env,
  });
  const path = found.stdout.trim();
  return found.status === 0 && path ? path : null;
}

/** Validates one view's source with the classes added. */
export function validate(source: string, d2 = "d2"): Diagnostic[] {
  const run = spawnSync(d2, ["validate", "--json", "-"], {
    input: PRELUDE + source,
    encoding: "utf8",
  });
  let report: {
    diagnostics?: { severity: string; message: string; line?: number }[];
  };
  try {
    report = JSON.parse(run.stdout || "{}");
  } catch {
    return [
      {
        severity: "error",
        message: (run.stderr || run.stdout).trim(),
        line: null,
      },
    ];
  }
  return (report.diagnostics ?? []).map((d) => ({
    severity: d.severity === "error" ? "error" : "warning",
    message: d.message,
    line: d.line ? Math.max(1, d.line - PRELUDE_LINES) : null,
  }));
}

/** Renders one view to SVG. Throws with d2's message when it fails. */
export function renderSvg(source: string, d2 = "d2"): string {
  const run = spawnSync(
    d2,
    ["--pad", "24", "--stdout-format", "svg", "-", "-"],
    { input: PRELUDE + source, encoding: "utf8", maxBuffer: 64 << 20 },
  );
  if (run.status !== 0 || !run.stdout.includes("<svg"))
    throw new Error((run.stderr || "d2 wrote no SVG").trim());
  return run.stdout;
}

/**
 * The shapes and connections of a rendered view, by their d2 ids, such as
 * `backend.api` and `backend.(api -> jobs)[0]`. d2 writes each id base64
 * encoded as the first class of the element's group.
 */
export function objectsOf(svg: string): {
  shapes: string[];
  connections: string[];
} {
  const shapes = new Set<string>();
  const connections = new Set<string>();
  for (const m of svg.matchAll(/<g class="([A-Za-z0-9+/=]+)(?:\s[^"]*)?"/g)) {
    let id: string;
    try {
      id = Buffer.from(m[1]!, "base64").toString("utf8");
    } catch {
      continue;
    }
    if (!id || /[^\x20-\x7e\u00a0-\uffff]/.test(id)) continue;
    // d2 writes the arrows of a connection id escaped, as `-&gt;`.
    id = id
      .replaceAll("&gt;", ">")
      .replaceAll("&lt;", "<")
      .replaceAll("&amp;", "&");
    if (/\(.*(?:->|<-|--).*\)\[\d+\]$/.test(id)) connections.add(id);
    else shapes.add(id);
  }
  return { shapes: [...shapes], connections: [...connections] };
}

/** The class names a view's source uses, with the line in its d2 block. */
export function classUses(source: string): { name: string; line: number }[] {
  const out: { name: string; line: number }[] = [];
  source.split("\n").forEach((text, i) => {
    for (const m of text.matchAll(/\bclass\s*:\s*(\[[^\]]*\]|[\w-]+)/g))
      for (const name of m[1]!.replace(/[[\]]/g, "").split(/[;,]/))
        if (name.trim()) out.push({ name: name.trim(), line: i + 1 });
  });
  return out;
}

/** Lines that set a style in the source, which only the classes may do. */
export function styleUses(source: string): { key: string; line: number }[] {
  const out: { key: string; line: number }[] = [];
  source.split("\n").forEach((text, i) => {
    const m = /\bstyle(?:\.[\w-]+)?\s*:/.exec(text);
    if (m) out.push({ key: m[0].replace(/\s*:$/, ""), line: i + 1 });
  });
  return out;
}

/** The text with each quoted string blanked, so an arrow or colon in a label does not count. */
const unquoted = (text: string) =>
  text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, (m) =>
    " ".repeat(m.length),
  );

const ARROW = /<->|->|<-|--/;

/**
 * Connections written without a label, such as `a -> b` or
 * `a -> b {class: new}`. A line is a connection when an arrow comes before
 * its first colon; a label is the text after that colon, or `label:` in its
 * braces.
 */
export function unlabelled(source: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  const lines = source.split("\n");
  // Same length as each line, without its comment and with quoted strings blanked.
  const blanked = lines.map((raw) => unquoted(raw.replace(/#.*$/, "")));
  blanked.forEach((text, i) => {
    const plain = lines[i]!.replace(/#.*$/, "");
    const colon = text.indexOf(":");
    const brace = text.indexOf("{");
    const head = text.slice(
      0,
      [colon, brace]
        .filter((n) => n >= 0)
        .reduce((a, b) => Math.min(a, b), text.length),
    );
    if (!ARROW.test(head)) return;
    const labelled =
      (colon >= 0 &&
        (brace < 0 || colon < brace) &&
        plain
          .slice(colon + 1)
          .replace(/\{.*$/, "")
          .trim() !== "") ||
      /\blabel\s*:/.test(text) ||
      blockHasLabel(blanked, i);
    if (!labelled)
      out.push({ text: lines[i]!.trim().replace(/\s*\{.*$/, ""), line: i + 1 });
  });
  return out;
}

/** Whether the block a line opens, and that closes on a later line, sets `label:` at its own level. */
function blockHasLabel(blanked: string[], at: number): boolean {
  let depth = 0;
  for (let i = at; i < blanked.length; i++) {
    const text = blanked[i]!;
    if (i > at && depth === 1 && /^\s*label\s*:/.test(text)) return true;
    for (const c of text)
      if (c === "{") depth++;
      else if (c === "}") depth--;
    if (depth <= 0) return false;
  }
  return false;
}
