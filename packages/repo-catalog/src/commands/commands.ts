import { isAbsolute, join } from "node:path";
import { parse } from "yaml";

import type { ICommandIo } from "./interfaces";

import {
  CatalogFile,
  type CatalogShape,
  CatalogShapes,
  DEFAULT_SCHEMA,
  Entities,
  SchemaCheck,
} from "../catalog";
import { Inventories } from "../inventory";

export const USAGE = `repo-catalog: write and check a repository's catalog file

  repo-catalog infer    [dir] [--json]
      List what the code shows, with the file behind each find.
  repo-catalog generate [dir] [--file F] [--out F] [--schema P|U] [--schema-url U] [--api-version V] [--dry-run]
      Write or refresh the catalog file, with only the kinds, fields and link
      types the schema allows. Operator entries stay as they are.
  repo-catalog check    [dir] [--file F] [--schema P|U]
      Fail on schema errors, and on components added or removed in code
      without a catalog entry.

  --file         the catalog file, relative to dir (default .github/catalog.yaml)
  --out          write here instead of the catalog file
  --schema-url   for a new file's first line (or REPO_CATALOG_SCHEMA_URL)
  --api-version  for a new file (or REPO_CATALOG_API_VERSION)
  --schema       a schema file or URL (or REPO_CATALOG_SCHEMA); default: the
                 URL on the file's first line, then the built-in default schema

Exit codes: 0 ok, 1 the check failed or a step could not run, 2 usage.`;

interface Parsed {
  dir: string;
  flags: Map<string, string | true>;
}

/** The three commands, with their I/O passed in. */
export class Commands {
  /** Checks the file against its schema and the code; 1 when either fails. */
  static async check(p: Parsed, io: ICommandIo): Promise<number> {
    const file = Commands.filePath(p);
    const text = io.store.read(file);
    if (text === null) {
      io.err(`No catalog file at ${file}. Run repo-catalog generate first.`);
      return 1;
    }
    let failed = false;
    const location =
      Commands.explicitSchema(p, io) ?? CatalogFile.schemaUrlOf(text);
    let schema = DEFAULT_SCHEMA;
    let label = "the built-in default schema, as the file names none";
    let loaded = true;
    if (location) {
      label = location;
      try {
        schema = await io.store.loadSchema(location);
      } catch (e) {
        failed = true;
        loaded = false;
        io.out(`schema: FAIL, ${(e as Error).message}`);
      }
    }
    if (loaded) {
      const errors = SchemaCheck.validate(schema, parse(text));
      if (errors.length === 0) io.out(`schema: ok (${label})`);
      else {
        failed = true;
        io.out(`schema: FAIL, ${errors.length} problem(s) against ${label}`);
        for (const e of errors) io.out(`  ${e}`);
      }
    }
    const fromCode = CatalogShapes.fit(
      Entities.fromInventory(Inventories.scan(io.repo(p.dir))),
      CatalogShapes.fromSchema(schema),
    );
    const drift = CatalogFile.drift(fromCode, CatalogFile.entitiesOf(text));
    if (drift.length === 0)
      io.out("components: ok, the catalog matches the code");
    else {
      failed = true;
      io.out(
        `components: FAIL, ${drift.length} difference(s). Run repo-catalog generate, or add the entry by hand.`,
      );
      for (const d of drift) io.out(`  ${d.ref}: ${d.detail}`);
    }
    return failed ? 1 : 0;
  }

  /** Writes or refreshes the file, or prints it with --dry-run. */
  static async generate(p: Parsed, io: ICommandIo): Promise<number> {
    const file = Commands.filePath(p);
    const outFlag = Commands.flag(p, "out");
    const out = outFlag ? Commands.resolve(outFlag, process.cwd()) : file;
    const existing = io.store.read(file);
    const schemaUrl =
      Commands.flag(p, "schema-url") ?? io.env.REPO_CATALOG_SCHEMA_URL;
    const { notes, shape } = await Commands.shapeFor(
      Commands.explicitSchema(p, io),
      (existing === null ? undefined : CatalogFile.schemaUrlOf(existing)) ??
        schemaUrl,
      io,
    );
    const inv = Inventories.scan(io.repo(p.dir));
    const generated = CatalogShapes.fit(Entities.fromInventory(inv), shape);
    try {
      const { report, text } = CatalogFile.merge(
        existing,
        generated,
        {
          apiVersion:
            Commands.flag(p, "api-version") ?? io.env.REPO_CATALOG_API_VERSION,
          schemaUrl,
        },
        shape,
      );
      if (p.flags.has("dry-run")) io.out(text);
      else io.store.write(out, text);
      io.out(
        `${p.flags.has("dry-run") ? "would write" : "wrote"} ${out}: ${report.added.length} added, ${report.updated.length} updated, ${report.removed.length} removed, ${report.kept.length} operator entries kept`,
      );
      for (const [what, refs] of Object.entries(report))
        if (refs.length > 0) io.out(`  ${what}: ${refs.join(", ")}`);
      for (const n of notes) io.out(`  note: ${n}`);
      for (const m of CatalogShapes.missing(
        CatalogFile.entitiesOf(text),
        shape,
      ))
        io.out(
          `  note: ${m.ref} has no ${m.fields.join(", ")}, which the schema requires and the code does not show. Add it and mark the entry source: operator.`,
        );
      return 0;
    } catch (e) {
      io.err((e as Error).message);
      return 1;
    }
  }

  /** Lists what the code shows, as text or as JSON. */
  static infer(p: Parsed, io: ICommandIo): number {
    const inv = Inventories.scan(io.repo(p.dir));
    if (p.flags.has("json")) {
      io.out(JSON.stringify(inv, null, 2));
      return 0;
    }
    io.out(
      `system ${inv.system.name}: ${inv.system.title}${inv.system.owner ? `, owner ${inv.system.owner}` : ", no owner found"}`,
    );
    for (const c of inv.components) {
      io.out(`component ${c.name} (${c.type}) in ${c.dir || "."}`);
      for (const e of c.evidence) io.out(`  ${e.reason}: ${e.path}`);
    }
    for (const a of inv.apis)
      io.out(
        `api ${a.title}: ${a.file}${a.component !== undefined ? `, in ${a.component || "."}` : ""}`,
      );
    for (const r of inv.resources)
      io.out(`resource ${r.name} (${r.tool} ${r.type}): ${r.file}`);
    return 0;
  }

  /** The folder and flags of a command line, or null when it is not valid. */
  static parse(args: string[]): Parsed | null {
    const flags = new Map<string, string | true>();
    const rest: string[] = [];
    const valued = new Set([
      "file",
      "out",
      "schema-url",
      "api-version",
      "schema",
    ]);
    for (let i = 0; i < args.length; i++) {
      const a = args[i] ?? "";
      if (a.startsWith("--")) {
        const name = a.slice(2);
        if (valued.has(name)) {
          const v = args[++i];
          if (v === undefined || v.startsWith("--")) return null;
          flags.set(name, v);
        } else if (name === "json" || name === "dry-run") flags.set(name, true);
        else return null;
      } else rest.push(a);
    }
    if (rest.length > 1) return null;
    return { dir: rest[0] ?? ".", flags };
  }

  /** Runs one command line and returns its exit code. */
  static async run(args: string[], io: ICommandIo): Promise<number> {
    const [command, ...rest] = args;
    const p = Commands.parse(rest);
    if (!p || !["check", "generate", "infer"].includes(command ?? "")) {
      io.err(USAGE);
      return 2;
    }
    try {
      if (command === "infer") return Commands.infer(p, io);
      if (command === "generate") return await Commands.generate(p, io);
      return await Commands.check(p, io);
    } catch (e) {
      io.err(`repo-catalog: ${(e as Error).message}`);
      return 1;
    }
  }

  /** The schema named on the command line or in REPO_CATALOG_SCHEMA. */
  private static explicitSchema(p: Parsed, io: ICommandIo): string | undefined {
    return Commands.flag(p, "schema") ?? io.env.REPO_CATALOG_SCHEMA;
  }

  private static filePath(p: Parsed): string {
    return Commands.resolve(
      Commands.flag(p, "file") ?? ".github/catalog.yaml",
      p.dir,
    );
  }

  private static flag(p: Parsed, name: string): string | undefined {
    const v = p.flags.get(name);
    return typeof v === "string" ? v : undefined;
  }

  private static resolve(path: string, base: string): string {
    return isAbsolute(path) ? path : join(base, path);
  }

  /**
   * The shape to generate to. A schema named on purpose must load. One read
   * from the file or the schema URL may not exist yet, so when it does not
   * load, the built-in default is used and a note says so.
   */
  private static async shapeFor(
    explicit: string | undefined,
    implied: string | undefined,
    io: ICommandIo,
  ): Promise<{ notes: string[]; shape: CatalogShape }> {
    if (explicit)
      return {
        notes: [],
        shape: CatalogShapes.fromSchema(await io.store.loadSchema(explicit)),
      };
    if (implied)
      try {
        return {
          notes: [],
          shape: CatalogShapes.fromSchema(await io.store.loadSchema(implied)),
        };
      } catch (e) {
        return {
          notes: [
            `${(e as Error).message}. The entries follow the built-in default schema.`,
          ],
          shape: CatalogShapes.fromSchema(DEFAULT_SCHEMA),
        };
      }
    return { notes: [], shape: CatalogShapes.fromSchema(DEFAULT_SCHEMA) };
  }
}
