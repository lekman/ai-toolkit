/** A repository as the inventory reads it. */
export interface IRepo {
  /** Every file git tracks, relative to the root, with "/" separators. */
  files(): string[];
  /** The repository's name, from its origin remote or its folder. */
  name(): string;
  /** A file's text, or null when it cannot be read. */
  read(path: string): null | string;
}
