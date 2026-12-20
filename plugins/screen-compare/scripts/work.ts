/**
 * Read and check a comparison work directory.
 *
 * The work directory holds:
 *
 *   compare.json    the heading, the two sides and the pairs
 *   reference/      one image per reference screen, from capture.ts
 *   built/          one image per built screen, from capture.ts
 *   captures.json   what capture.ts opened and when
 *   findings.json   what the review found per pair, or
 *   findings/       one JSON file per reviewer, merged in name order
 *   tiles/          the images cut into readable pieces, from tiles.ts
 *   report/         the HTML report, from report.ts
 *
 * People write compare.json and the findings by hand, so both are checked
 * here and every problem is reported at once, with the entry it is in.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** Where a side's screens come from. */
export type Kind = "folder" | "images" | "storybook" | "urls" | "zip";

/** The two columns of a comparison. */
export type SideName = "built" | "reference";

/** One side of the comparison. */
export interface Side {
  /** Selectors of elements to hide before the screenshot. */
  hide: string[];
  kind: Kind;
  /** The column heading in the report. */
  label: string;
  /** A zip, a folder of pages or a folder of images, by kind. */
  path?: string;
  /** The folder inside a zip or folder that holds the pages. */
  root?: string;
  /** A Storybook address, or the base address of a list of URLs. */
  url?: string;
  /** Milliseconds to wait after a page has loaded. */
  wait: number;
}

/** One screen of one side. */
export interface Shot {
  /** The image's file name without its extension. */
  name: string;
  /** A page path, a URL, a story id or an image file, by the side's kind. */
  target: string;
}

/** How well the built screen answers the reference screen. */
export type Match = "missing" | "nearest" | "same";

/** A reference screen and the built screen beside it. */
export interface Pair {
  /** Null when nothing was built for the reference screen. */
  built: null | Shot;
  /** The key of the pair's findings. */
  id: string;
  match: Match;
  note: string;
  reference: Shot;
  title: string;
}

/** The content of compare.json after checking. */
export interface Config {
  built: Side;
  heading: string;
  pairs: Pair[];
  reference: Side;
  summary: string;
  /** The viewport width of every screenshot, in CSS pixels. */
  width: number;
}

/** What a reviewer found on one pair. */
export interface Findings {
  /** What the built screen does differently from the reference. */
  differs: string[];
  /** Differences made on purpose, which do not count as differences. */
  intended: string[];
  /** What the built screen has as the reference shows it. */
  matches: string[];
}

/** A work directory read from disk. */
export interface Work {
  config: Config;
  directory: string;
  findings: Record<string, Findings>;
}

/** The label of each match in the report. */
export const matchLabel: Record<Match, string> = {
  missing: "Not built",
  nearest: "Nearest match",
  same: "Same screen",
};

const kinds: readonly string[] = [
  "folder",
  "images",
  "storybook",
  "urls",
  "zip",
];
const matches: readonly string[] = ["missing", "nearest", "same"];
const imageTypes: readonly string[] = [".png", ".jpg", ".jpeg"];
const defaultLabel: Record<SideName, string> = {
  built: "Built",
  reference: "Reference",
};

/**
 * Whether a value is an object with named fields.
 * @param value - Any parsed JSON value.
 * @returns True for an object that is not a list.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * An empty object with no inherited names, so a pair id such as
 * `constructor` is absent until it is set.
 */
function dictionary<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

/**
 * The image name a target gets when the pair does not set one. A page loses
 * its `.html`, an image its extension, a URL its origin, and every run of
 * other characters becomes one hyphen.
 * @param target - The page path, URL, story id or image file.
 * @returns A name that is safe as a file name.
 */
export function nameOf(target: string): string {
  let text = target;
  if (/^https?:\/\//i.test(target)) {
    try {
      const url = new URL(target);
      text = `${decodeURIComponent(url.pathname)}${url.search}${url.hash}`;
    } catch {
      // Not a URL after all, so the text is used as it is.
    }
  }
  const name = text
    .replace(/\.(?:html?|png|jpe?g)(?=$|[?#])/i, "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return name === "" ? "index" : name;
}

function checkSide(
  name: SideName,
  value: unknown,
  problems: string[],
): Side | undefined {
  if (!isRecord(value)) {
    problems.push(`"${name}" must be an object with a "kind"`);
    return undefined;
  }
  const before = problems.length;
  const { hide, kind, label, path, root, url, wait } = value;
  if (typeof kind !== "string" || !kinds.includes(kind)) {
    problems.push(
      `"${name}" has "kind" ${JSON.stringify(kind)}, not one of ${kinds.join(", ")}`,
    );
  }
  for (const [field, text] of Object.entries({ label, path, root, url })) {
    if (text !== undefined && (typeof text !== "string" || text === "")) {
      problems.push(`"${name}" has a "${field}" that is not text`);
    }
  }
  if ((kind === "zip" || kind === "folder") && path === undefined) {
    problems.push(`"${name}" is a ${kind} and needs a "path"`);
  }
  if (kind === "storybook" && url === undefined) {
    problems.push(`"${name}" is a Storybook and needs its "url"`);
  }
  if (typeof url === "string" && !/^https?:\/\//i.test(url)) {
    problems.push(`"${name}" has a "url" that does not start with http`);
  }
  if (hide !== undefined && !isStringArray(hide)) {
    problems.push(`"${name}" has a "hide" that is not a list of selectors`);
  }
  if (
    wait !== undefined &&
    (typeof wait !== "number" || !(wait >= 0 && wait <= 60_000))
  ) {
    problems.push(`"${name}" has a "wait" that is not 0 to 60000 milliseconds`);
  }
  if (problems.length > before) return undefined;
  return {
    hide: (hide as string[] | undefined) ?? [],
    kind: kind as Kind,
    label: (label as string | undefined) ?? defaultLabel[name],
    ...(path === undefined ? {} : { path: path as string }),
    ...(root === undefined ? {} : { root: root as string }),
    ...(url === undefined ? {} : { url: url as string }),
    wait: (wait as number | undefined) ?? 600,
  };
}

function checkShot(
  where: string,
  field: SideName,
  value: unknown,
  problems: string[],
): null | Shot {
  if (typeof value === "string") {
    return value === "" ? null : { name: nameOf(value), target: value };
  }
  if (
    isRecord(value) &&
    typeof value.target === "string" &&
    value.target !== "" &&
    (value.name === undefined ||
      (typeof value.name === "string" && /^[\p{L}\p{N}_-]+$/u.test(value.name)))
  ) {
    return {
      name: (value.name as string | undefined) ?? nameOf(value.target),
      target: value.target,
    };
  }
  problems.push(
    `${where} has a "${field}" that is neither text nor { "target", "name" } with a name of letters, digits, "-" and "_"`,
  );
  return null;
}

function checkPair(
  where: string,
  entry: unknown,
  problems: string[],
): Pair | undefined {
  if (!isRecord(entry)) {
    problems.push(`${where} is not an object`);
    return undefined;
  }
  const before = problems.length;
  const { id, match, note, title } = entry;
  if (typeof title !== "string" || title === "") {
    problems.push(`${where} has no "title"`);
  }
  if (typeof match !== "string" || !matches.includes(match)) {
    problems.push(
      `${where} has "match" ${JSON.stringify(match)}, not one of ${matches.join(", ")}`,
    );
  }
  if (note !== undefined && typeof note !== "string") {
    problems.push(`${where} has a "note" that is not text`);
  }
  if (id !== undefined && (typeof id !== "string" || id === "")) {
    problems.push(`${where} has an "id" that is not text`);
  }
  const reference = checkShot(where, "reference", entry.reference, problems);
  if (reference === null && problems.length === before) {
    problems.push(`${where} has an empty "reference"`);
  }
  const built = checkShot(where, "built", entry.built ?? "", problems);
  if (problems.length === before) {
    if (match === "missing" && built !== null) {
      problems.push(`${where} is "missing" but names a "built" screen`);
    }
    if (match !== "missing" && built === null) {
      problems.push(
        `${where} has an empty "built", which only a "missing" pair may have`,
      );
    }
  }
  if (problems.length > before || reference === null) return undefined;
  return {
    built,
    id: (id as string | undefined) ?? reference.name,
    match: match as Match,
    note: (note as string | undefined) ?? "",
    reference,
    title: title as string,
  };
}

/**
 * Two targets of one side must not share an image name, and two pairs must
 * not share an id, because the second would replace the first in silence.
 * @param pairs - The checked pairs.
 * @param problems - The list each clash is added to.
 */
function checkClashes(pairs: Pair[], problems: string[]): void {
  const ids = new Set<string>();
  const names: Record<SideName, Map<string, string>> = {
    built: new Map(),
    reference: new Map(),
  };
  pairs.forEach((pair, i) => {
    const where = `pair ${i + 1}`;
    if (ids.has(pair.id)) {
      problems.push(
        `${where} repeats the id "${pair.id}". Give one of the pairs its own "id"`,
      );
    }
    ids.add(pair.id);
    for (const side of ["reference", "built"] as const) {
      const shot = pair[side];
      if (shot === null) continue;
      const taken = names[side].get(shot.name);
      if (taken !== undefined && taken !== shot.target) {
        problems.push(
          `${where} gives the ${side} image "${shot.name}" to "${shot.target}", but "${taken}" has that name. Set a "name" on one of them`,
        );
      }
      names[side].set(shot.name, shot.target);
    }
  });
}

/**
 * Check the content of compare.json.
 * @param path - The file's path, for the error text.
 * @param parsed - The parsed JSON.
 * @returns The checked configuration.
 * @throws {Error} With every problem found, one per line.
 */
export function checkConfig(path: string, parsed: unknown): Config {
  if (!isRecord(parsed)) throw new Error(`${path} must be an object`);
  const problems: string[] = [];
  const { heading, summary, width } = parsed;
  if (typeof heading !== "string" || heading === "") {
    problems.push(`"heading" is missing`);
  }
  if (summary !== undefined && typeof summary !== "string") {
    problems.push(`"summary" is not text`);
  }
  if (
    width !== undefined &&
    (typeof width !== "number" ||
      !Number.isInteger(width) ||
      width < 320 ||
      width > 3840)
  ) {
    problems.push(`"width" must be a whole number from 320 to 3840`);
  }
  const reference = checkSide("reference", parsed.reference, problems);
  const built = checkSide("built", parsed.built, problems);
  const pairs: Pair[] = [];
  if (!Array.isArray(parsed.pairs) || parsed.pairs.length === 0) {
    problems.push(`"pairs" must be a list with at least one pair`);
  } else {
    parsed.pairs.forEach((entry: unknown, i) => {
      const pair = checkPair(`pair ${i + 1}`, entry, problems);
      if (pair) pairs.push(pair);
    });
    checkClashes(pairs, problems);
  }
  if (problems.length > 0 || !reference || !built) {
    throw new Error(
      [
        `${path} has these problems:`,
        ...problems.map((problem) => `  ${problem}`),
      ].join("\n"),
    );
  }
  return {
    built,
    heading: heading as string,
    pairs,
    reference,
    summary: (summary as string | undefined) ?? "",
    width: (width as number | undefined) ?? 1440,
  };
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

/**
 * Check one findings file.
 * @param file - The file's path, for the error text.
 * @param parsed - The parsed JSON.
 * @returns The findings by pair id.
 * @throws {Error} When an entry lacks either list.
 */
export function checkFindings(
  file: string,
  parsed: unknown,
): Record<string, Findings> {
  if (!isRecord(parsed)) {
    throw new Error(`${file} is not an object keyed by pair id`);
  }
  const findings = dictionary<Findings>();
  for (const [id, entry] of Object.entries(parsed)) {
    const { differs, intended, matches: same } = isRecord(entry) ? entry : {};
    if (
      !isStringArray(same) ||
      !isStringArray(differs) ||
      (intended !== undefined && !isStringArray(intended))
    ) {
      throw new Error(
        `${file}, pair "${id}": "matches" and "differs" must both be lists of text, and "intended" too when it is there`,
      );
    }
    findings[id] = { differs, intended: intended ?? [], matches: same };
  }
  return findings;
}

function findingsFiles(directory: string): string[] {
  const single = join(directory, "findings.json");
  const folder = join(directory, "findings");
  return [
    ...(existsSync(single) ? [single] : []),
    ...(existsSync(folder)
      ? readdirSync(folder)
          .filter((name) => name.endsWith(".json"))
          .sort()
          .map((name) => join(folder, name))
      : []),
  ];
}

/**
 * Merge the findings files of a work directory. A pair in two files, or a
 * key that is no pair's id, is refused, because either would change the
 * totals in silence.
 * @param files - Each file's path and parsed content, in name order.
 * @param ids - The pair ids of the comparison.
 * @returns The findings by pair id.
 * @throws {Error} Naming each file and key that is wrong.
 */
export function mergeFindings(
  files: { content: unknown; path: string }[],
  ids: string[],
): Record<string, Findings> {
  const findings = dictionary<Findings>();
  const sources = dictionary<string>();
  const problems: string[] = [];
  for (const { content, path } of files) {
    for (const [id, entry] of Object.entries(checkFindings(path, content))) {
      if (sources[id]) {
        problems.push(`"${id}" is in ${sources[id]} and in ${path}`);
      } else if (!ids.includes(id)) {
        problems.push(`"${id}" in ${path} is not the id of a pair`);
      } else {
        findings[id] = entry;
        sources[id] = path;
      }
    }
  }
  if (problems.length > 0) {
    throw new Error(
      [
        "The findings have these problems:",
        ...problems.map((problem) => `  ${problem}`),
        `The pair ids are: ${ids.join(", ")}`,
      ].join("\n"),
    );
  }
  return findings;
}

/**
 * Read a work directory.
 * @param argument - The directory, absolute or relative to the current one.
 * @returns The checked configuration and findings.
 * @throws {Error} When compare.json is missing or anything in it is wrong.
 */
export function readWork(argument: string): Work {
  const directory = resolve(argument);
  const path = join(directory, "compare.json");
  if (!existsSync(path)) throw new Error(`${path} is missing`);
  const config = checkConfig(path, readJson(path));
  const findings = mergeFindings(
    findingsFiles(directory).map((file) => ({
      content: readJson(file),
      path: file,
    })),
    config.pairs.map((pair) => pair.id),
  );
  return { config, directory, findings };
}

/**
 * The image of a screen, whichever of PNG and JPEG it was saved as.
 * @param directory - The work directory.
 * @param side - The side the screen belongs to.
 * @param name - The image name without extension.
 * @param exists - Replaces the file system in tests.
 * @returns The image's path, or null when there is none.
 */
export function imageFile(
  directory: string,
  side: SideName,
  name: string,
  exists: (path: string) => boolean = existsSync,
): null | string {
  for (const type of imageTypes) {
    const path = join(directory, side, `${name}${type}`);
    if (exists(path)) return path;
  }
  return null;
}

/**
 * The screens of one side, each once, in pair order.
 * @param config - The checked configuration.
 * @param side - The side.
 * @returns The side's screens without repeats.
 */
export function shotsOf(config: Config, side: SideName): Shot[] {
  const seen = new Set<string>();
  const shots: Shot[] = [];
  for (const pair of config.pairs) {
    const shot = pair[side];
    if (shot === null || seen.has(shot.name)) continue;
    seen.add(shot.name);
    shots.push(shot);
  }
  return shots;
}

/**
 * The screens that have no image yet.
 * @param work - The work directory.
 * @param exists - Replaces the file system in tests.
 * @returns One line per missing image, or none.
 */
export function missingImages(
  work: Work,
  exists: (path: string) => boolean = existsSync,
): string[] {
  return (["reference", "built"] as const).flatMap((side) =>
    shotsOf(work.config, side)
      .filter(
        (shot) => imageFile(work.directory, side, shot.name, exists) === null,
      )
      .map((shot) => `${side}/${shot.name} (${shot.target})`),
  );
}

/**
 * The pairs a reviewer still has to look at. A pair with nothing built
 * needs no findings.
 * @param work - The work directory.
 * @returns The ids of the pairs without findings.
 */
export function unreviewed(work: Work): string[] {
  return work.config.pairs
    .filter((pair) => pair.built !== null && !work.findings[pair.id])
    .map((pair) => pair.id);
}

/**
 * The counts over every pair.
 * @param work - The work directory.
 * @returns How many findings each list holds in all.
 */
export function totals(work: Work): {
  differs: number;
  intended: number;
  matches: number;
} {
  const sum = { differs: 0, intended: 0, matches: 0 };
  for (const pair of work.config.pairs) {
    const found = work.findings[pair.id];
    if (!found) continue;
    sum.differs += found.differs.length;
    sum.intended += found.intended.length;
    sum.matches += found.matches.length;
  }
  return sum;
}

/** One side of a pair in the exported file. */
export interface ExportedShot extends Shot {
  /** The image's path, or null when the screen has no image yet. */
  image: null | string;
}

/** What export.ts writes, for a repository's own tooling to read. */
export interface Exported {
  heading: string;
  labels: Record<SideName, string>;
  pairs: {
    built: ExportedShot | null;
    /** Null when the pair has not been reviewed. */
    findings: Findings | null;
    id: string;
    match: Match;
    note: string;
    reference: ExportedShot;
    title: string;
  }[];
  summary: string;
  width: number;
}

/**
 * The comparison as one object, with every default filled in, each image's
 * path and each pair's findings, so other tooling does not repeat the rules
 * of compare.json.
 * @param work - The work directory.
 * @param exists - Replaces the file system in tests.
 * @returns The comparison, ready to write as JSON.
 */
export function exported(
  work: Work,
  exists: (path: string) => boolean = existsSync,
): Exported {
  const shot = (side: SideName, value: Shot): ExportedShot => ({
    image: imageFile(work.directory, side, value.name, exists),
    name: value.name,
    target: value.target,
  });
  const { built, heading, pairs, reference, summary, width } = work.config;
  return {
    heading,
    labels: { built: built.label, reference: reference.label },
    pairs: pairs.map((pair) => ({
      built: pair.built === null ? null : shot("built", pair.built),
      findings: work.findings[pair.id] ?? null,
      id: pair.id,
      match: pair.match,
      note: pair.note,
      reference: shot("reference", pair.reference),
      title: pair.title,
    })),
    summary,
    width,
  };
}
