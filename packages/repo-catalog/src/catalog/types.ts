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

/**
 * The constraints one schema object puts on an entity. All of them apply
 * together.
 */
export interface ShapeRule {
  /** For each `additionalProperties: false`, the fields its own object names. */
  closed: string[][];
  /** Every field the object and its plain `allOf` parts name. */
  declared: string[];
  /** The link types allowed in `links[].rel`, or null for any. */
  rels: null | string[];
  required: string[];
  /** True when `unevaluatedProperties: false` limits fields to those named. */
  unevaluated: boolean;
  /** For a field with an `enum` or `const`, the values it allows. */
  values: Record<string, string[]>;
}

/** What a schema allows, read from the schema itself. */
export interface CatalogShape {
  /** What applies to every entity. */
  base: ShapeRule;
  /**
   * The `oneOf` or `anyOf` branches by the kind each names; an entity must
   * match one. Branches that name no kind are under "*".
   */
  branches: Record<string, ShapeRule[]>;
  /** What `if`/`then` rules add for one kind, on top of the rest. */
  conditions: Record<string, ShapeRule>;
  /** The kinds the schema allows, or null when it does not limit them. */
  kinds: null | string[];
}

/** What a schema allows for one kind, with every rule that applies to it resolved. */
export interface KindShape {
  /** The fields allowed, or null when any field is. */
  fields: null | string[];
  /** The link types allowed in `links[].rel`, or null for any. */
  rels: null | string[];
  required: string[];
  /** For a field with a list of values, the values allowed. */
  values: Record<string, string[]>;
}

/** An entity that lacks fields its kind requires. */
export interface MissingFields {
  fields: string[];
  ref: string;
}
