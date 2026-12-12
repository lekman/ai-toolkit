/** Who wrote an entry. A rerun rewrites "generated" entries and leaves "operator" entries alone. */
export type Source = "generated" | "operator";

/** A typed link from one entity to another, by ref. */
export interface Link {
  rel: string;
  to: string;
}

/**
 * One catalog entry. `ref` is "kind:slug", lowercase kebab, unique across the
 * organisation. Fields beyond these depend on the kind and the schema.
 */
export interface Entity {
  [field: string]: unknown;
  cell?: string;
  description?: string;
  kind: string;
  lifecycle?: "beta" | "planned" | "production";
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
