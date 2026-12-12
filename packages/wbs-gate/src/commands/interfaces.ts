import type { IIssueReader } from "../drift";

/** Reads and writes the delivery's files. */
export interface IFiles {
  /** Add text to the end of a file, creating it when it is missing. */
  append(path: string, text: string): void;
  /** Make a folder and its parents. */
  mkdir(path: string): void;
  /** The file's text, or null when it does not exist. */
  read(path: string): null | string;
  /** Replace a file's text. */
  write(path: string, text: string): void;
}

/** Everything a command touches outside its own logic. */
export interface CommandIo {
  err: (line: string) => void;
  files: IFiles;
  issues: IIssueReader;
  now: () => Date;
  out: (line: string) => void;
}
