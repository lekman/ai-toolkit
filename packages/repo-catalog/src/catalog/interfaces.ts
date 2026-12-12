/** Where the catalog's file and schema come from. */
export interface ICatalogStore {
  /** The schema, from a file path or an http(s) URL. */
  loadSchema(location: string): Promise<Record<string, unknown>>;
  /** The file's text, or null when there is no file. Throws when the file exists and cannot be read. */
  read(path: string): null | string;
  write(path: string, text: string): void;
}
