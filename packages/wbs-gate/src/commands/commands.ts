import { basename, join } from "node:path";
import { parse, stringify } from "yaml";

import type {
  GradedTree,
  PlantedDefect,
  ScorerSheet,
  SheetOptions,
} from "../grading";
import type { CheckResult, RawDelivery, Tree } from "../tree";
import type { CommandIo } from "./interfaces";

import { Closes, Drift } from "../drift";
import {
  Calibration,
  Differences,
  Eligibility,
  PassRules,
  Records,
  Reports,
  ScorerChecks,
  ShapeView,
  TREE_GROUP,
} from "../grading";
import { Seeder } from "../seeding";
import { Checks, Trees } from "../tree";

export const USAGE = `Usage:
  wbs-gate check [dir] [--record] [--epics-only]
  wbs-gate grades [dir] --from F --round N --grader G --model M [--run T] [--graded-tree F]
  wbs-gate groups [dir]
  wbs-gate view [dir]
  wbs-gate report [dir] [--seeded-dir D --planted F] [--writer-model M] [--sheets F,F]
  wbs-gate seed [dir] --out D --planted F [--seed N]
  wbs-gate calibration [dir] [--count N] [--seed N] [--force] [--graded-tree F]
  wbs-gate differences [dir] --sheets F,F [--force]
  wbs-gate drift [dir] --repo owner/name
  wbs-gate closes [dir] --repo owner/name --pr N

  dir            the folder with tree.yaml and sources.yaml (default wbs)
  --record       append failures to checks.jsonl in dir
  --epics-only   stage 1: the tree holds epics only, so skip the rules that
                 need features and leaves
  --from         one grader's output: one JSON object per line
  --round        the round the scores belong to, 1 or more
  --grader       the grader's name, such as g1
  --model        the model the grader ran on
  --run          the time of the grading run (default now)
  --graded-tree  grades: the tree.yaml the grader read, needed with --run.
                 calibration: the tree.yaml older grades without a hash were
                 given on, or one per range of rounds, such as
                 1-4=a.yaml,5-10=b.yaml; a group that changed since is
                 skipped
  --sheets       the filled calibration sheets, one per scorer; differences
                 needs at least two. Without it, report reads
                 calibration-sheet.md in dir
  --seeded-dir   the seeded copy's folder, with its own grades.jsonl
  --planted      the file that records the planted defects; keep it away
                 from writers and graders
  --writer-model the model the writers used, to compare with the graders'
  --repo         the repository that holds the issues of an approved tree
  --pr           closes: the pull request that must close the issue of a
                 story or task in the tree

Exit codes: 0 done; 1 a check failed, drift found, no leaf closed or a file\nis wrong; 2 usage.`;

const VALUE_FLAGS = new Set([
  "count",
  "from",
  "graded-tree",
  "grader",
  "model",
  "out",
  "planted",
  "pr",
  "repo",
  "round",
  "run",
  "seed",
  "seeded-dir",
  "sheets",
  "writer-model",
]);
const BOOLEAN_FLAGS = new Set(["epics-only", "force", "record"]);

interface Parsed {
  dir: string;
  flags: Map<string, string | true>;
}

class UsageError extends Error {}

/** The `wbs-gate` command line. */
export class Commands {
  /** Run one command and return its exit code. */
  static async run(argv: string[], io: CommandIo): Promise<number> {
    const [command, ...rest] = argv;
    try {
      const p = Commands.parse(rest);
      switch (command) {
        case "calibration":
          return Commands.calibration(p, io);
        case "check":
          return Commands.check(p, io);
        case "closes":
          return await Commands.closes(p, io);
        case "differences":
          return Commands.differences(p, io);
        case "drift":
          return await Commands.drift(p, io);
        case "grades":
          return Commands.grades(p, io);
        case "groups":
          return Commands.groups(p, io);
        case "report":
          return Commands.report(p, io);
        case "seed":
          return Commands.seed(p, io);
        case "view":
          return Commands.view(p, io);
        default:
          throw new UsageError(
            command ? `Unknown command: ${command}` : "No command given",
          );
      }
    } catch (error) {
      if (error instanceof UsageError) {
        io.err(error.message);
        io.err(USAGE);
        return 2;
      }
      io.err(error instanceof Error ? error.message : String(error));
      return 1;
    }
  }

  private static calibration(p: Parsed, io: CommandIo): number {
    const result = Checks.run(Commands.load(p.dir, io));
    if (result.failures.length > 0 || !result.tree)
      return Commands.failed(result, io);
    const tree = result.tree;
    const path = join(p.dir, "calibration-sheet.md");
    const existing = io.files.read(path);
    // An N/A the sheet filled in is not a score; only a number from a scorer is.
    // --force replaces the sheet without reading it, so a sheet that does not parse can still be replaced.
    if (
      existing &&
      !p.flags.has("force") &&
      Calibration.parse(existing).some((s) => s.score !== null)
    ) {
      io.err(`${path} already holds scores; pass --force to replace it`);
      return 1;
    }
    const count = Commands.integer(p, "count", 10, 1);
    const groups = Trees.groups(tree);
    const grades = Records.current(
      Records.grades(io.files.read(join(p.dir, "grades.jsonl")) ?? ""),
      tree,
    );
    const gradedPath = Commands.value(p, "graded-tree");
    const allowed = Eligibility.of(groups, {
      graded: gradedPath ? Commands.gradedTrees(gradedPath, io) : [],
      grades,
      sources: result.sources,
      tree,
    });
    for (const s of allowed.skipped) io.err(`skipped ${s.group}: ${s.reason}`);
    if (allowed.unchecked.length > 0)
      io.err(
        `not checked for changes: ${allowed.unchecked.join(", ")}; their grades carry no hash, so pass --graded-tree with the trees they were graded on`,
      );
    const drawable = allowed.groups.length;
    if (drawable < count)
      io.err(
        `only ${drawable} groups can be drawn, fewer than --count ${count}`,
      );
    const seed = Commands.seed_(p, io);
    // Each page draws its own groups from a generator started at the same seed, so both hold the same groups.
    const options = (): SheetOptions => ({
      count,
      random: Seeder.random(seed),
      seed,
      sources: result.sources,
      tree,
    });
    io.files.write(path, Calibration.sheet(allowed.groups, options()));
    io.out(`wrote ${path}`);
    const html = join(p.dir, "calibration-sheet.html");
    io.files.write(html, Calibration.html(allowed.groups, options()));
    io.out(`wrote ${html}`);
    return 0;
  }

  private static check(p: Parsed, io: CommandIo): number {
    const result = Checks.run(Commands.load(p.dir, io), {
      epicsOnly: p.flags.has("epics-only"),
    });
    for (const f of result.failures) io.out(Checks.format(f));
    if (p.flags.has("record") && result.failures.length > 0) {
      const run = io.now().toISOString();
      io.files.append(
        join(p.dir, "checks.jsonl"),
        Records.write(result.failures.map((f) => ({ run, ...f }))),
      );
    }
    if (result.failures.length > 0) return 1;
    io.out(
      `ok: ${result.tree?.nodes.length ?? 0} nodes, ${result.sources?.sources.length ?? 0} source items, every check passed`,
    );
    return 0;
  }

  private static checked(dir: string, io: CommandIo): Tree | undefined {
    const result = Checks.run(Commands.load(dir, io));
    if (result.failures.length === 0) return result.tree;
    Commands.failed(result, io);
    return undefined;
  }

  /** Print why the tree fails Part A, and give the exit code for it. */
  private static failed(result: CheckResult, io: CommandIo): number {
    for (const f of result.failures) io.err(Checks.format(f));
    io.err("The tree fails Part A; run `wbs-gate check` and fix it first");
    return 1;
  }

  private static differences(p: Parsed, io: CommandIo): number {
    const sheets = Commands.sheets(p, io);
    if (sheets.length < 2)
      throw new UsageError("differences needs --sheets with two or more files");
    const tree = Commands.checked(p.dir, io);
    if (!tree) return 1;
    const path = join(p.dir, "calibration-differences.md");
    const existing = io.files.read(path);
    if (
      existing &&
      !p.flags.has("force") &&
      Differences.rulings(existing).some((r) => r.ruling !== "open")
    ) {
      io.err(`${path} already holds rulings; pass --force to replace it`);
      return 1;
    }
    const grades = Records.current(
      Records.grades(Commands.readOptional(io, join(p.dir, "grades.jsonl"))),
      tree,
    );
    for (const problem of ScorerChecks.problems(sheets, grades))
      io.err(problem);
    const found = Differences.find(sheets, grades);
    const compared = new Set(
      sheets.flatMap((s) =>
        s.scores
          .filter((x) => x.score !== null)
          .map((x) => `${x.group} ${x.criterion}`),
      ),
    ).size;
    io.files.write(path, Differences.render(found, compared));
    io.out(`wrote ${path}: ${found.length} real differences in ${compared}`);
    return 0;
  }

  private static async closes(p: Parsed, io: CommandIo): Promise<number> {
    const repo = Commands.value(p, "repo");
    if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo) || !p.flags.has("pr"))
      throw new UsageError("closes needs --repo owner/name and --pr N");
    const pr = Commands.integer(p, "pr", 0, 1);
    const tree = Checks.run(Commands.load(p.dir, io)).tree;
    if (!tree) {
      io.err("tree.yaml could not be read; run `wbs-gate check` and fix it");
      return 1;
    }
    if (!tree.baseline) {
      io.err(
        "tree.yaml has no baseline; closes applies after the operator approves the shape and the issues exist",
      );
      return 1;
    }
    const result = Closes.judge(tree, await io.issues.closing(repo, pr), pr);
    if (result.ok) io.out(result.message);
    else io.err(result.message);
    return result.ok ? 0 : 1;
  }

  private static async drift(p: Parsed, io: CommandIo): Promise<number> {
    const repo = Commands.value(p, "repo");
    if (!repo) throw new UsageError("drift needs --repo owner/name");
    const tree = Commands.checked(p.dir, io);
    if (!tree) return 1;
    if (!tree.baseline) {
      io.err(
        "tree.yaml has no baseline; drift applies after the operator approves the shape and the issues exist",
      );
      return 1;
    }
    const numbers = tree.nodes
      .map((n) => n.issue)
      .filter((n): n is number => n !== undefined);
    const lines = Drift.compare(
      tree,
      await io.issues.read(repo, numbers),
      repo,
    );
    for (const l of lines) io.out(`drift ${l.node}: ${l.message}`);
    if (lines.length > 0) return 1;
    io.out(`ok: ${numbers.length} issues match the baseline`);
    return 0;
  }

  private static grades(p: Parsed, io: CommandIo): number {
    const from = Commands.value(p, "from");
    const grader = Commands.value(p, "grader");
    const model = Commands.value(p, "model");
    if (!from || !grader || !model || !p.flags.has("round"))
      throw new UsageError(
        "grades needs --from, --round, --grader and --model",
      );
    const round = Commands.integer(p, "round", 1, 1);
    const given = Commands.value(p, "run");
    const run = given ?? io.now().toISOString();
    const text = io.files.read(from);
    if (text === null) throw new Error(`${from} does not exist`);
    // Each grade carries the hash of the group the grader read. Without --run the
    // grading is now, so the tree now is the one read; with --run it is only known
    // from --graded-tree. A hash the grader's output already has is kept.
    const gradedPath = Commands.value(p, "graded-tree");
    const checked = Checks.run(Commands.load(p.dir, io));
    const read = gradedPath
      ? Commands.tree(gradedPath, io)
      : given
        ? undefined
        : checked.tree;
    const hashes = read
      ? Eligibility.hashes(read, checked.sources)
      : new Map<string, string>();
    if (!read)
      io.err(
        "these grades carry no hash, because --run names an earlier grading; pass --graded-tree with the tree the grader read",
      );
    const records = Records.stamp(text, { grader, model, round, run }).map(
      (r) =>
        r.hash === undefined && hashes.has(r.group)
          ? { ...r, hash: hashes.get(r.group) }
          : r,
    );
    io.files.append(join(p.dir, "grades.jsonl"), Records.write(records));
    io.out(
      `added ${records.length} scores from ${grader} to ${join(p.dir, "grades.jsonl")}`,
    );
    return 0;
  }

  private static groups(p: Parsed, io: CommandIo): number {
    const tree = Commands.checked(p.dir, io);
    if (!tree) return 1;
    const groups = Trees.groups(tree).map((g) => ({
      children: g.children.map((c) => c.id),
      epic: Trees.epicOf(tree, g.parent.id),
      graders: g.children.every((c) => c.type === "task") ? 2 : 3,
      group: g.parent.id,
    }));
    io.out(
      JSON.stringify(
        [
          ...groups,
          { children: [], epic: null, graders: 3, group: TREE_GROUP },
        ],
        null,
        2,
      ),
    );
    return 0;
  }

  /** A whole-number flag, at least `min`, or `fallback` when it is absent. */
  private static integer(
    p: Parsed,
    name: string,
    fallback: number,
    min: number,
  ): number {
    const given = Commands.value(p, name);
    if (given === undefined) return fallback;
    const n = Number(given);
    if (!/^-?\d+$/.test(given) || !Number.isSafeInteger(n) || n < min)
      throw new UsageError(
        `--${name} must be a whole number of ${min} or more, not ${given}`,
      );
    return n;
  }

  /**
   * The trees the grades were given on: one file for every round, or
   * rounds and files such as "1-4=a.yaml,5-10=b.yaml".
   */
  private static gradedTrees(value: string, io: CommandIo): GradedTree[] {
    if (!value.includes("="))
      return [{ from: 1, to: Infinity, tree: Commands.tree(value, io) }];
    return value.split(",").map((part) => {
      const m = /^\s*(\d+)(?:-(\d+))?=(.+)$/.exec(part);
      if (!m)
        throw new UsageError(
          `--graded-tree takes a file, or rounds and files such as 1-4=a.yaml,5-10=b.yaml, not ${part}`,
        );
      const from = Number(m[1]);
      const to = m[2] ? Number(m[2]) : from;
      if (
        !Number.isSafeInteger(from) ||
        from < 1 ||
        !Number.isSafeInteger(to) ||
        to < from
      )
        throw new UsageError(
          `--graded-tree rounds must run from 1 or more upwards, not ${part}`,
        );
      return { from, to, tree: Commands.tree((m[3] as string).trim(), io) };
    });
  }

  /** A tree.yaml read from a path, such as the tree the grades were given on. */
  private static tree(path: string, io: CommandIo): Tree {
    const text = io.files.read(path);
    if (text === null) throw new Error(`${path} does not exist`);
    let raw: unknown;
    try {
      raw = parse(text);
    } catch (error) {
      throw new Error(
        `${path} is not valid YAML: ${(error as Error).message}`,
        {
          cause: error,
        },
      );
    }
    if (!Array.isArray((raw as Partial<Tree> | null)?.nodes))
      throw new Error(`${path} has no nodes list`);
    return raw as Tree;
  }

  private static load(dir: string, io: CommandIo): RawDelivery {
    const read = (name: string): unknown => {
      const text = io.files.read(join(dir, name));
      if (text === null) throw new Error(`${join(dir, name)} does not exist`);
      try {
        return parse(text);
      } catch (error) {
        throw new Error(
          `${join(dir, name)} is not valid YAML: ${(error as Error).message}`,
          { cause: error },
        );
      }
    };
    return { sources: read("sources.yaml"), tree: read("tree.yaml") };
  }

  private static parse(args: string[]): Parsed {
    const flags = new Map<string, string | true>();
    const positional: string[] = [];
    for (let i = 0; i < args.length; i += 1) {
      const a = args[i] as string;
      if (!a.startsWith("--")) {
        positional.push(a);
        continue;
      }
      const name = a.slice(2);
      if (BOOLEAN_FLAGS.has(name)) flags.set(name, true);
      else if (VALUE_FLAGS.has(name)) {
        const v = args[i + 1];
        if (v === undefined || v.startsWith("--"))
          throw new UsageError(`--${name} needs a value`);
        flags.set(name, v);
        i += 1;
      } else throw new UsageError(`Unknown flag: ${a}`);
    }
    if (positional.length > 1)
      throw new UsageError(`Too many arguments: ${positional.join(" ")}`);
    return { dir: positional[0] ?? "wbs", flags };
  }

  private static readOptional(io: CommandIo, path: string): string {
    return io.files.read(path) ?? "";
  }

  private static required(io: CommandIo, path: string): string {
    const text = io.files.read(path);
    if (text === null) throw new Error(`${path} does not exist`);
    return text;
  }

  private static report(p: Parsed, io: CommandIo): number {
    const tree = Commands.checked(p.dir, io);
    if (!tree) return 1;
    const seededDir = Commands.value(p, "seeded-dir");
    const plantedFile = Commands.value(p, "planted");
    if (Boolean(seededDir) !== Boolean(plantedFile))
      throw new UsageError("--seeded-dir and --planted go together");
    const at = (name: string): string =>
      Commands.readOptional(io, join(p.dir, name));
    const seeded =
      seededDir && plantedFile
        ? {
            grades: Records.grades(
              Commands.required(io, join(seededDir, "grades.jsonl")),
            ),
            planted: JSON.parse(
              Commands.required(io, plantedFile),
            ) as PlantedDefect[],
          }
        : undefined;
    const path = join(p.dir, "report.md");
    io.files.write(
      path,
      Reports.render({
        calibration: p.flags.has("sheets")
          ? Commands.sheets(p, io)
          : [
              Commands.sheet(
                "calibration-sheet.md",
                at("calibration-sheet.md"),
              ),
            ],
        checks: Records.checks(at("checks.jsonl")),
        decisions: Records.decisions(at("decisions.jsonl")),
        grades: Records.grades(at("grades.jsonl")),
        rulings: Differences.rulings(at("calibration-differences.md")),
        seeded,
        tree,
        writerModel: Commands.value(p, "writer-model"),
      }),
    );
    io.out(`wrote ${path}`);
    return 0;
  }

  private static seed(p: Parsed, io: CommandIo): number {
    const out = Commands.value(p, "out");
    const planted = Commands.value(p, "planted");
    if (!out || !planted)
      throw new UsageError("seed needs --out and --planted");
    const raw = Commands.load(p.dir, io);
    const tree = Commands.checked(p.dir, io);
    if (!tree) return 1;
    const seeded = Seeder.seed(
      tree,
      raw.sources as never,
      Seeder.random(Commands.seed_(p, io)),
    );
    io.files.mkdir(out);
    io.files.write(
      join(out, "tree.yaml"),
      stringify(seeded.tree, { lineWidth: 0 }),
    );
    io.files.write(
      join(out, "sources.yaml"),
      stringify(raw.sources, { lineWidth: 0 }),
    );
    io.files.write(planted, `${JSON.stringify(seeded.planted, null, 2)}\n`);
    io.out(
      `wrote the seeded copy to ${out} and the planted record to ${planted}`,
    );
    return 0;
  }

  private static seed_(p: Parsed, io: CommandIo): number {
    return Commands.integer(p, "seed", io.now().getTime(), 0);
  }

  /** One filled sheet, named after its file. */
  private static sheet(path: string, text: string): ScorerSheet {
    try {
      return {
        blank: Calibration.blank(text),
        model: Calibration.model(text),
        name: basename(path, ".md"),
        scores: Calibration.parse(text),
      };
    } catch (error) {
      throw new Error(
        `${path}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  private static sheets(p: Parsed, io: CommandIo): ScorerSheet[] {
    const paths = (Commands.value(p, "sheets") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (new Set(paths.map((s) => basename(s, ".md"))).size !== paths.length)
      throw new UsageError("--sheets needs a different file name per scorer");
    return paths.map((path) =>
      Commands.sheet(path, Commands.required(io, path)),
    );
  }

  private static value(p: Parsed, name: string): string | undefined {
    const v = p.flags.get(name);
    return typeof v === "string" ? v : undefined;
  }

  private static view(p: Parsed, io: CommandIo): number {
    const tree = Commands.checked(p.dir, io);
    if (!tree) return 1;
    const grades = Records.grades(
      Commands.readOptional(io, join(p.dir, "grades.jsonl")),
    );
    const path = join(p.dir, "shape.md");
    io.files.write(
      path,
      ShapeView.render(tree, PassRules.judge(Records.current(grades, tree))),
    );
    io.out(`wrote ${path}`);
    return 0;
  }
}
