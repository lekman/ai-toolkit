/** Who wrote an entry. A rerun rewrites "generated" entries and leaves "operator" entries alone. */
export type Source = "generated" | "operator";

/** A typed link from one entity to another, by ref. */
export interface Link {
  rel: string;
  to: string;
}

/**
 * One catalog entry. `ref` is "kind:slug", lowercase kebab, unique across the
 * organisation. Which kinds and fields a file may hold is the schema's to say.
 */
export interface Entity {
  [field: string]: unknown;
  description?: string;
  kind: string;
  lifecycle?: string;
  links?: Link[];
  owner?: string;
  /** A component's folder, relative to the repository root; "." for the root. */
  path?: string;
  ref: string;
  source?: Source;
  system?: string;
  tags?: string[];
  title: string;
  type?: string;
}

/** What a rerun did to the file. */
export interface MergeReport {
  added: string[];
  kept: string[];
  removed: string[];
  updated: string[];
}

/** A component the code and the catalog disagree on. */
export interface DriftItem {
  detail: string;
  problem: "missing" | "removed";
  ref: string;
}

/** The file's settings that the code cannot show. */
export interface FileSettings {
  apiVersion: string;
  schemaUrl: string;
}

/** What a schema allows for one kind of entity, or for every kind. */
export interface KindShape {
  /** The fields the schema names, or null when it allows any field. */
  fields: null | string[];
  /** The link types allowed in `links[].rel`, or null for any. */
  rels: null | string[];
  required: string[];
  /** For a field with an `enum` or `const`, the values it allows. */
  values: Record<string, string[]>;
}

/** What a catalog schema allows, read from the schema itself. */
export interface CatalogShape {
  /** What applies to every entity. */
  base: KindShape;
  /** What applies to one kind, on top of `base`. */
  byKind: Record<string, KindShape>;
  /** The kinds the schema allows, or null when it does not say. */
  kinds: null | string[];
}

/** An entity that lacks fields its kind requires. */
export interface MissingFields {
  fields: string[];
  ref: string;
}
