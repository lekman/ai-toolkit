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

/**
 * One thing the capture does on a page after it has loaded and before the
 * screenshot. A selector is a Playwright selector, such as `text=Save`.
 */
export type Step =
  | { clearStorage: true }
  | { click: string }
  | { fill: string; value: string }
  | { goto: string }
  | { press: string }
  | { sessionStorage: Record<string, string> }
  | { storage: Record<string, string> }
  | { wait: number }
  | { waitFor: string };

/** One screen of one side. */
export interface Shot {
  /** The image's file name without its extension. */
  name: string;
  /** What to do on the page before the screenshot, in order. */
  steps: Step[];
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
  /**
   * Differences that someone chose, one line each. Reviewers report each at
   * most once per pair, under "intended".
   */
  intended: string[];
  reference: Side;
  summary: string;
  /** The viewport width of every screenshot, in CSS pixels. */
  width: number;
}

/** A question the comparison leaves for a person to answer. */
export interface Decision {
  /** What waits for the answer, or "" when nothing does. */
  blocks: string;
  /** The answers to choose between, or none for an open question. */
  options: string[];
  /** The ids of the pairs the question came from. */
  pairs: string[];
  question: string;
}

const fixStates = ["fixed", "partly", "open"] as const;

/** How one difference from an earlier run stands now. */
export type FixState = (typeof fixStates)[number];

/** A difference an earlier run found, carried into this one. */
export interface EarlierPoint {
  /** What the earlier run said about a point it had itself carried. */
  note: string;
  /** How a carried point stood in the earlier run, or null when it was new there. */
  state: "open" | "partly" | null;
  text: string;
}

/** A reviewer's answer on one earlier point. */
export interface EarlierCheck {
  /** What the screen shows now. */
  note: string;
  /** The point's number in the pair's list, from 1. */
  point: number;
  state: FixState;
}

/** What earlier.json holds. */
export interface Earlier {
  /** The work directory of the earlier run. */
  from: string;
  /** The points by pair id. */
  points: Record<string, EarlierPoint[]>;
}

/** What a reviewer found on one pair. */
export interface Findings {
  /** Questions this pair raises for a person to answer. */
  decide: Decision[];
  /**
   * What the built screen does differently from the reference. After an
   * earlier run, only what that run did not have.
   */
  differs: string[];
  /** How each point of the earlier run stands now. */
  earlier: EarlierCheck[];
  /** Differences made on purpose, which do not count as differences. */
  intended: string[];
  /** What the built screen has as the reference shows it. */
  matches: string[];
}

/** A work directory read from disk. */
export interface Work {
  config: Config;
  /**
   * The questions from `decide.json`, the final list a person reads. Null
   * when the file is absent, and the reviewers' own questions stand.
   */
  decide: Decision[] | null;
  directory: string;
  /** The points carried from an earlier run, or null for a first run. */
  earlier: Earlier | null;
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

const stepKinds: Record<string, "list" | "number" | "text" | "true"> = {
  clearStorage: "true",
  click: "text",
  fill: "text",
  goto: "text",
  press: "text",
  sessionStorage: "list",
  storage: "list",
  wait: "number",
  waitFor: "text",
};

function stepValueFits(kind: string, value: unknown): boolean {
  switch (stepKinds[kind]) {
    case "list":
      return (
        isRecord(value) &&
        Object.values(value).every((item) => typeof item === "string")
      );
    case "number":
      return typeof value === "number" && value >= 0 && value <= 60_000;
    case "text":
      return typeof value === "string" && value !== "";
    case "true":
      return value === true;
    default:
      return false;
  }
}

/**
 * Check the steps of a screen. Each step is an object with one action, and
 * `fill` also carries the `value` to type.
 * @param where - The pair and side, for the error text.
 * @param value - The parsed `steps`, or undefined when the screen has none.
 * @param problems - The list each problem is added to.
 * @returns The steps, or none when any of them is wrong.
 */
function checkSteps(where: string, value: unknown, problems: string[]): Step[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problems.push(`${where} has "steps" that are not a list`);
    return [];
  }
  const before = problems.length;
  value.forEach((step: unknown, i) => {
    const at = `${where}, step ${i + 1}`;
    const keys = isRecord(step)
      ? Object.keys(step).filter((key) => key !== "value")
      : [];
    const [kind] = keys;
    if (!isRecord(step) || keys.length !== 1 || kind === undefined) {
      problems.push(
        `${at} must be an object with one of ${Object.keys(stepKinds).join(", ")}`,
      );
    } else if (!stepValueFits(kind, step[kind])) {
      problems.push(
        stepKinds[kind] === undefined
          ? `${at} has "${kind}", not one of ${Object.keys(stepKinds).join(", ")}`
          : `${at} has a "${kind}" of the wrong shape`,
      );
    } else if ((kind === "fill") !== (typeof step.value === "string")) {
      problems.push(
        kind === "fill"
          ? `${at} fills "${String(step.fill)}" but has no "value" text`
          : `${at} has a "value", which only "fill" takes`,
      );
    }
  });
  return problems.length > before ? [] : (value as Step[]);
}

function checkShot(
  where: string,
  field: SideName,
  value: unknown,
  problems: string[],
): null | Shot {
  if (typeof value === "string") {
    return value === ""
      ? null
      : { name: nameOf(value), steps: [], target: value };
  }
  if (
    isRecord(value) &&
    typeof value.target === "string" &&
    value.target !== "" &&
    (value.name === undefined ||
      (typeof value.name === "string" && /^[\p{L}\p{N}_-]+$/u.test(value.name)))
  ) {
    const steps = checkSteps(`${where}, "${field}"`, value.steps, problems);
    return {
      name: (value.name as string | undefined) ?? nameOf(value.target),
      steps,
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
  // A screen is its target and its steps, so one page in two states needs
  // two names.
  const names: Record<SideName, Map<string, string>> = {
    built: new Map(),
    reference: new Map(),
  };
  // The keys of a step are sorted, because their order means nothing.
  const screen = (shot: Shot) =>
    JSON.stringify([
      shot.target,
      shot.steps.map((step) =>
        Object.entries(step).sort(([a], [b]) => a.localeCompare(b)),
      ),
    ]);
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
      if (taken !== undefined && taken !== screen(shot)) {
        const [target] = JSON.parse(taken) as [string];
        problems.push(
          target === shot.target
            ? `${where} gives the ${side} image "${shot.name}" to "${shot.target}" with other steps than an earlier pair. Set a "name" on one of them`
            : `${where} gives the ${side} image "${shot.name}" to "${shot.target}", but "${target}" has that name. Set a "name" on one of them`,
        );
      }
      names[side].set(shot.name, screen(shot));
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
  const { heading, intended, summary, width } = parsed;
  if (intended !== undefined && !isStringArray(intended)) {
    problems.push(
      `"intended" must be a list of text, one line for each choice`,
    );
  }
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
    for (const [name, side] of Object.entries({ built, reference })) {
      const scripted = pairs.some(
        (pair) => (pair[name as SideName]?.steps.length ?? 0) > 0,
      );
      if (side?.kind === "images" && scripted) {
        problems.push(
          `"${name}" is images, which are not opened in a browser, so its screens cannot have "steps"`,
        );
      }
    }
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
    intended: (intended as string[] | undefined) ?? [],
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
 * Check a list of questions for a person, from a findings entry or from
 * decide.json.
 * @param where - The file, and the pair when there is one, for the error text.
 * @param value - The parsed list, or undefined when there is none.
 * @param pairs - The pairs a question belongs to when it names none.
 * @returns The questions with every field filled in.
 * @throws {Error} Naming the first question that is malformed.
 */
export function checkDecisions(
  where: string,
  value: unknown,
  pairs: string[] = [],
): Decision[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`${where}: "decide" must be a list of questions`);
  }
  return value.map((entry: unknown, i) => {
    const {
      blocks,
      options,
      pairs: own,
      question,
    } = isRecord(entry) ? entry : {};
    if (
      typeof question !== "string" ||
      question === "" ||
      (options !== undefined && !isStringArray(options)) ||
      (blocks !== undefined && typeof blocks !== "string") ||
      (own !== undefined && !isStringArray(own))
    ) {
      throw new Error(
        `${where}, question ${i + 1}: needs "question" as text, and "options" as a list of text, "blocks" as text and "pairs" as a list of ids when they are there`,
      );
    }
    return {
      blocks: blocks ?? "",
      options: options ?? [],
      pairs: own ?? pairs,
      question,
    };
  });
}

/**
 * Check a reviewer's answers on the earlier run's points.
 * @param where - The file and the pair, for the error text.
 * @param value - The parsed list, or undefined when there is none.
 * @returns The answers.
 * @throws {Error} Naming the first answer that is malformed or given twice.
 */
function checkEarlier(where: string, value: unknown): EarlierCheck[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`${where}: "earlier" must be a list`);
  }
  const seen = new Set<number>();
  return value.map((entry: unknown, i) => {
    const { note, point, state } = isRecord(entry) ? entry : {};
    if (
      !Number.isInteger(point) ||
      !fixStates.includes(state as FixState) ||
      typeof note !== "string"
    ) {
      throw new Error(
        `${where}, earlier ${i + 1}: needs "point" as a number, "state" as one of ${fixStates.join(", ")}, and "note" as text`,
      );
    }
    if (seen.has(point as number)) {
      throw new Error(
        `${where}: earlier point ${String(point)} is answered twice`,
      );
    }
    seen.add(point as number);
    return { note, point: point as number, state: state as FixState };
  });
}

/**
 * Check earlier.json.
 * @param path - The file's path, for the error text.
 * @param parsed - The parsed JSON.
 * @returns The points by pair id.
 * @throws {Error} When the file does not have the shape carry.ts writes.
 */
export function checkEarlierFile(path: string, parsed: unknown): Earlier {
  const { from, points } = isRecord(parsed) ? parsed : {};
  if (typeof from !== "string" || !isRecord(points)) {
    throw new Error(`${path} is not a file that carry.ts wrote`);
  }
  const checked = dictionary<EarlierPoint[]>();
  for (const [id, list] of Object.entries(points)) {
    const valid =
      Array.isArray(list) &&
      list.every(
        (point: unknown) =>
          isRecord(point) &&
          typeof point.text === "string" &&
          typeof point.note === "string" &&
          (point.state === null ||
            point.state === "open" ||
            point.state === "partly"),
      );
    if (!valid) {
      throw new Error(`${path}, pair "${id}" is not a list of points`);
    }
    checked[id] = list as EarlierPoint[];
  }
  return { from, points: checked };
}

/** One earlier point with the answer on it, or null when nobody checked it. */
export type AnsweredPoint = EarlierPoint & { now: EarlierCheck | null };

/**
 * The earlier run's points on one pair, each with how it stands now.
 * @param work - The work directory.
 * @param id - The pair's id.
 * @returns The points in their numbered order.
 */
export function earlierPoints(work: Work, id: string): AnsweredPoint[] {
  const answers = work.findings[id]?.earlier ?? [];
  return (work.earlier?.points[id] ?? []).map((point, i) => ({
    ...point,
    now: answers.find((answer) => answer.point === i + 1) ?? null,
  }));
}

/**
 * What a finished run hands to the next one. These are the points it
 * carried itself that are not fixed, then the differences it found.
 * A carried point that nobody checked stays open.
 * @param work - The finished run.
 * @returns The points by pair id, without the pairs that have none.
 */
export function pointsToCarry(work: Work): Record<string, EarlierPoint[]> {
  const points = dictionary<EarlierPoint[]>();
  for (const { id } of work.config.pairs) {
    const carried = earlierPoints(work, id).flatMap((point): EarlierPoint[] => {
      if (point.now?.state === "fixed") return [];
      return [
        {
          note: point.now?.note ?? point.note,
          state: point.now?.state ?? "open",
          text: point.text,
        },
      ];
    });
    const found = (work.findings[id]?.differs ?? []).map((text) => ({
      note: "",
      state: null,
      text,
    }));
    if (carried.length + found.length > 0) points[id] = [...carried, ...found];
  }
  return points;
}

/**
 * The earlier points no reviewer has answered.
 * @param work - The work directory.
 * @returns For example "overview 2", one for each point.
 */
export function unchecked(work: Work): string[] {
  return work.config.pairs.flatMap(({ id }) =>
    earlierPoints(work, id).flatMap((point, i) =>
      point.now === null ? [`${id} ${i + 1}`] : [],
    ),
  );
}

/**
 * Check one findings file.
 * @param file - The file's path, for the error text.
 * @param parsed - The parsed JSON.
 * @returns The findings by pair id.
 * @throws {Error} When an entry lacks either list, or a question is malformed.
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
    findings[id] = {
      decide: checkDecisions(
        `${file}, pair "${id}"`,
        isRecord(entry) ? entry.decide : undefined,
        [id],
      ),
      differs,
      earlier: checkEarlier(
        `${file}, pair "${id}"`,
        isRecord(entry) ? entry.earlier : undefined,
      ),
      intended: intended ?? [],
      matches: same,
    };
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
  const ids = config.pairs.map((pair) => pair.id);
  const decidePath = join(directory, "decide.json");
  const decide = existsSync(decidePath)
    ? checkDecisions(decidePath, readJson(decidePath))
    : null;
  const unknown = (decide ?? []).flatMap((decision) =>
    decision.pairs.filter((id) => !ids.includes(id)),
  );
  if (unknown.length > 0) {
    throw new Error(
      `${decidePath} names pairs that compare.json does not have: ${unknown.join(", ")}`,
    );
  }
  const earlierPath = join(directory, "earlier.json");
  const earlier = existsSync(earlierPath)
    ? checkEarlierFile(earlierPath, readJson(earlierPath))
    : null;
  refuseLostPoints(earlier, findings, ids);
  return { config, decide, directory, earlier, findings };
}

/**
 * Refuse a new list of earlier points for a pair whose old list has been
 * answered. An answer names its point by number, so it would land on
 * another point.
 * @param before - The points the work directory has now, or null.
 * @param next - The points that would replace them.
 * @param findings - The findings by pair id.
 * @throws {Error} Naming each pair whose answers would move.
 */
export function refuseMovedAnswers(
  before: Earlier | null,
  next: Earlier,
  findings: Record<string, Findings>,
): void {
  const moved = Object.entries(findings)
    .filter(([id, found]) => {
      const texts = (points: EarlierPoint[] | undefined) =>
        JSON.stringify((points ?? []).map((point) => point.text));
      return (
        before !== null &&
        found.earlier.length > 0 &&
        texts(before.points[id]) !== texts(next.points[id])
      );
    })
    .map(([id]) => id);
  if (moved.length > 0) {
    throw new Error(
      `The earlier run's points changed on pairs that already have answers: ${moved.join(", ")}. Remove "earlier" from their findings, carry again, and have them reviewed again`,
    );
  }
}

/**
 * Refuse earlier points that would drop out of the report, and answers on
 * points that do not exist.
 * @param earlier - The carried points, or null for a first run.
 * @param findings - The findings by pair id.
 * @param ids - The pair ids of the comparison.
 * @throws {Error} Naming each pair and point that is wrong.
 */
export function refuseLostPoints(
  earlier: Earlier | null,
  findings: Record<string, Findings>,
  ids: string[],
): void {
  const points = earlier?.points ?? dictionary<EarlierPoint[]>();
  const problems = [
    ...Object.keys(points)
      .filter((id) => !ids.includes(id))
      .map(
        (id) =>
          `The earlier run has points on "${id}", which is no pair here. Give its pair that "id"`,
      ),
    ...Object.entries(findings).flatMap(([id, found]) =>
      found.earlier
        .filter(({ point }) => point < 1 || point > (points[id]?.length ?? 0))
        .map(
          ({ point }) =>
            `"${id}" answers earlier point ${point}, and it has ${points[id]?.length ?? 0}`,
        ),
    ),
  ];
  if (problems.length > 0) throw new Error(problems.join("\n"));
}

/**
 * The questions the report ends with. `decide.json` is the final list when
 * it exists. Without it, each reviewer's questions stand, in pair order.
 * @param work - The work directory.
 * @returns The questions for a person to answer.
 */
export function decisions(work: Work): Decision[] {
  return (
    work.decide ??
    work.config.pairs.flatMap((pair) => work.findings[pair.id]?.decide ?? [])
  );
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
  /** The earlier run's points by how they stand now. */
  earlier: Record<"unchecked" | FixState, number>;
  intended: number;
  matches: number;
} {
  const sum = {
    differs: 0,
    earlier: { fixed: 0, open: 0, partly: 0, unchecked: 0 },
    intended: 0,
    matches: 0,
  };
  for (const pair of work.config.pairs) {
    for (const { now } of earlierPoints(work, pair.id)) {
      sum.earlier[now?.state ?? "unchecked"]++;
    }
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
  /** The questions the report ends with. */
  decide: Decision[];
  heading: string;
  /** The differences compare.json lists as chosen. */
  intended: string[];
  labels: Record<SideName, string>;
  pairs: {
    built: ExportedShot | null;
    /** The earlier run's points, each with how it stands now. */
    earlier: AnsweredPoint[];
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
    steps: value.steps,
    target: value.target,
  });
  const { built, heading, pairs, reference, summary, width } = work.config;
  return {
    decide: decisions(work),
    heading,
    intended: work.config.intended,
    labels: { built: built.label, reference: reference.label },
    pairs: pairs.map((pair) => ({
      built: pair.built === null ? null : shot("built", pair.built),
      earlier: earlierPoints(work, pair.id),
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
