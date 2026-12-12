import type { IssueSnapshot } from "./types";

/** Reads issues from a repository. */
export interface IIssueReader {
  /** The issues with these numbers. A number that does not exist is left out. */
  read(repo: string, numbers: number[]): Promise<Map<number, IssueSnapshot>>;
}
