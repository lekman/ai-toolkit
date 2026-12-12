import { Document, isMap, isSeq, parseDocument, type YAMLSeq } from "yaml";

import type {
  CatalogShape,
  DriftItem,
  Entity,
  FileSettings,
  MergeReport,
} from "./types";

import { CatalogShapes } from "./catalog-shape";

/** The top-level key that holds the entity list. */
export const ENTITIES_KEY = "entities";
const SCHEMA_LINE = /^#\s*yaml-language-server:\s*\$schema=(\S+)/;
/** Fields a rerun rewrites on a generated entry. Any other field it carries over. */
const GENERATED_FIELDS = [
  "ref",
  "kind",
  "title",
  "source",
  "description",
  "type",
  "links",
  "system",
  "path",
];
const KEY_ORDER = [
  "ref",
  "kind",
  "title",
  "source",
  "description",
  "type",
  "lifecycle",
  "path",
  "system",
  "owner",
];

/** Reads, merges and checks a catalog file. */
export class CatalogFile {
  /**
   * Components the code shows with no entry, and generated entries for
   * components the code no longer shows. An entry matches a component by its
   * path first, then by its ref, so an entry renamed by hand still matches.
   */
  static drift(fromCode: Entity[], inFile: Entity[]): DriftItem[] {
    const code = fromCode.filter((e) => e.kind === "component");
    const file = inFile.filter((e) => e.kind === "component");
    const matches = (c: Entity, f: Entity) =>
      c.path !== undefined && f.path !== undefined
        ? c.path === f.path
        : c.ref === f.ref;
    const out: DriftItem[] = [];
    for (const c of code)
      if (!file.some((f) => matches(c, f)))
        out.push({
          detail: `the code has this component${c.path ? ` in ${c.path}` : ""}, and the catalog has no entry for it`,
          problem: "missing",
          ref: c.ref,
        });
    for (const f of file)
      if (
        (f.source ?? "generated") === "generated" &&
        !code.some((c) => matches(c, f))
      )
        out.push({
          detail:
            "the catalog has a generated entry, and the code no longer has the component",
          problem: "removed",
          ref: f.ref,
        });
    return out;
  }

  /** The entity list of a file's text, or [] when it has none. */
  static entitiesOf(text: string): Entity[] {
    const data = parseDocument(text).toJS() as Record<string, unknown> | null;
    const list = data?.[ENTITIES_KEY];
    // Entries that are not objects with a ref and a kind are the schema's to report.
    return Array.isArray(list)
      ? (list.filter(
          (e) =>
            typeof e === "object" &&
            e !== null &&
            typeof e.ref === "string" &&
            typeof e.kind === "string",
        ) as Entity[])
      : [];
  }

  /**
   * Writes the generated entities into the file. Operator entries, and their
   * comments, stay as they are; a generated entry with an operator entry's
   * ref, or a component with an operator entry's path, is left out, and an old generated entry for it is removed. A generated entry that is still found is rewritten, and
   * keeps any field the generator does not write, such as an owner
   * set by hand. One that is no longer found is removed. With a shape, a
   * rewritten entry keeps only what the shape allows, carried fields
   * included.
   */
  static merge(
    existing: null | string,
    generated: Entity[],
    settings: Partial<FileSettings>,
    shape?: CatalogShape,
  ): { report: MergeReport; text: string } {
    const report: MergeReport = {
      added: [],
      kept: [],
      removed: [],
      updated: [],
    };
    let doc: Document;
    if (existing !== null && existing.trim() !== "") {
      doc = parseDocument(existing);
      if (!isMap(doc.contents))
        throw new Error("The catalog file is not a YAML map.");
    } else {
      if (!settings.schemaUrl || !settings.apiVersion)
        throw new Error(
          "A new catalog file needs a schema URL and an apiVersion.",
        );
      doc = new Document({
        apiVersion: settings.apiVersion,
        [ENTITIES_KEY]: [],
      });
    }
    // The schema line may sit above the document or above its first key, so
    // read it from the text, not from where the parser attached it.
    if (existing === null || CatalogFile.schemaUrlOf(existing) === undefined) {
      if (!settings.schemaUrl)
        throw new Error(
          "The catalog file has no schema line, and no schema URL was given.",
        );
      doc.commentBefore = ` yaml-language-server: $schema=${settings.schemaUrl}${doc.commentBefore ? `\n${doc.commentBefore}` : ""}`;
    }
    if (!doc.has("apiVersion")) {
      if (!settings.apiVersion)
        throw new Error(
          "The catalog file has no apiVersion, and none was given.",
        );
      (doc.contents as { items: unknown[] }).items.unshift(
        doc.createPair("apiVersion", settings.apiVersion),
      );
    }

    let seq = doc.get(ENTITIES_KEY, true);
    if (!isSeq(seq)) {
      doc.set(ENTITIES_KEY, doc.createNode([]));
      seq = doc.get(ENTITIES_KEY, true);
    }
    const list = seq as YAMLSeq;
    const fresh = new Map(generated.map((e) => [e.ref, e]));
    const freshPaths = new Map(
      generated
        .filter((e) => e.kind === "component" && e.path)
        .map((e) => [e.path as string, e]),
    );
    const entries = list.items.map((node) => ({
      node,
      old: (node as { toJSON(): Entity }).toJSON(),
    }));
    const operatorRefs = new Set(
      entries.filter((e) => e.old?.source === "operator").map((e) => e.old.ref),
    );
    const operatorPaths = new Set(
      entries
        .filter(
          (e) =>
            e.old?.source === "operator" &&
            e.old.kind === "component" &&
            e.old.path,
        )
        .map((e) => e.old.path),
    );
    // An operator entry owns its ref, and for a component also its path.
    const taken = (e: Entity | undefined) =>
      e !== undefined &&
      (operatorRefs.has(e.ref) ||
        (e.kind === "component" &&
          e.path !== undefined &&
          operatorPaths.has(e.path)));
    const items: unknown[] = [];
    for (const { node, old } of entries) {
      if (old?.source === "operator") {
        report.kept.push(old.ref);
        items.push(node);
        continue;
      }
      // A component is the same component when its folder is the same: refs
      // with a "-2" suffix can move when a package of the same name goes.
      const found =
        old?.kind === "component" && typeof old.path === "string"
          ? freshPaths.get(old.path)
          : fresh.get(old?.ref);
      const next =
        taken(found) || (found && !fresh.has(found.ref)) ? undefined : found;
      if (!next) {
        report.removed.push(old?.ref ?? "(no ref)");
        continue;
      }
      const joined = { ...CatalogFile.carried(old, next), ...next };
      const merged = CatalogFile.ordered(
        shape ? CatalogShapes.fitOne(joined, shape) : joined,
      );
      if (JSON.stringify(CatalogFile.ordered(old)) !== JSON.stringify(merged))
        report.updated.push(next.ref);
      items.push(doc.createNode(merged));
      fresh.delete(next.ref);
    }
    for (const e of fresh.values()) {
      if (taken(e)) continue;
      items.push(doc.createNode(CatalogFile.ordered(e)));
      report.added.push(e.ref);
    }
    list.items = items as YAMLSeq["items"];
    return { report, text: doc.toString({ lineWidth: 0 }) };
  }

  /** The schema URL on the file's first line, if it has one. */
  static schemaUrlOf(text: string): string | undefined {
    return text.split("\n", 1)[0]?.match(SCHEMA_LINE)?.[1];
  }

  /** The fields of an old generated entry that a rerun keeps: those the generator did not write this time. */
  private static carried(old: Entity, next: Entity): Partial<Entity> {
    return Object.fromEntries(
      Object.entries(old).filter(
        ([k]) => !GENERATED_FIELDS.includes(k) && !(k in next),
      ),
    );
  }

  /** The entry with its keys in a fixed order, so reruns give the same text. */
  private static ordered(e: Entity): Entity {
    const keys = Object.keys(e).sort((a, b) => {
      const ia = KEY_ORDER.indexOf(a);
      const ib = KEY_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
    return Object.fromEntries(keys.map((k) => [k, e[k]])) as Entity;
  }
}
