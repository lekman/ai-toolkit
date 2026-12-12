import type { ICatalogStore } from "../../src/catalog";

/** Catalog files and schemas held in memory. */
export class MemoryStore implements ICatalogStore {
  /** Catalog files by path, and schemas by location. */
  constructor(
    readonly files: Record<string, string> = {},
    private readonly schemas: Record<string, Record<string, unknown>> = {},
  ) {}

  /** A schema, or an HTTP 404 error. */
  async loadSchema(location: string): Promise<Record<string, unknown>> {
    const s = this.schemas[location];
    if (!s)
      throw new Error(`Could not fetch the schema from ${location}: HTTP 404`);
    return s;
  }

  /** A file's text, or null. */
  read(path: string): null | string {
    return this.files[path] ?? null;
  }

  /** Stores a file's text. */
  write(path: string, text: string): void {
    this.files[path] = text;
  }
}
