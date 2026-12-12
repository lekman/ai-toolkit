import type { IRepo } from "../../src/inventory";

/** A repository held in memory: file paths and their text. */
export class MemoryRepo implements IRepo {
  /** The repository's name and its files. */
  constructor(
    private readonly repoName: string,
    private readonly content: Record<string, string>,
  ) {}

  /** Every file path. */
  files(): string[] {
    return Object.keys(this.content);
  }

  /** The repository's name. */
  name(): string {
    return this.repoName;
  }

  /** A file's text, or null. */
  read(path: string): null | string {
    return this.content[path] ?? null;
  }
}
