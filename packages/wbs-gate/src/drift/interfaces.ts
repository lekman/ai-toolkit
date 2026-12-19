import type { IssueSnapshot } from "./types";

/** Reads issues from a repository. */
export interface IIssueReader {
  /**
   * The numbers of the issues in `repo` that pull request `pr` of `repo`
   * closes when it merges. An issue in another repository is left out.
   */
  closing(repo: string, pr: number): Promise<number[]>;
  /** The issues with these numbers. A number that does not exist is left out. */
  read(repo: string, numbers: number[]): Promise<Map<number, IssueSnapshot>>;
}
