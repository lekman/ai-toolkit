/** What drift reads from one GitHub issue. */
export interface IssueSnapshot {
  number: number;
  /** The parent issue's number, when it has one. */
  parent?: number;
  /** The parent issue's repository as `owner/name`, when it has a parent. */
  parentRepo?: string;
  state: "closed" | "open";
  stateReason?: string;
  title: string;
  /** The issue type's name, such as `Story`, when the organisation has types. */
  type?: string;
}

/** One way an issue differs from the approved baseline. */
export interface DriftLine {
  message: string;
  node: string;
}

/** The fields drift reads from the GitHub REST issue response. */
export interface RestIssue {
  number: number;
  repository_url?: string;
  state: "closed" | "open";
  state_reason?: null | string;
  title: string;
  type?: null | { name: string };
}

/** The GraphQL answer for the issues a pull request closes. */
export interface ClosingResponse {
  data?: {
    repository?: null | {
      pullRequest?: null | {
        closingIssuesReferences?: {
          nodes: { number: number; repository: { nameWithOwner: string } }[];
        };
      };
    };
  };
}

/** Whether a pull request closes a leaf of the tree, and why. */
export interface ClosesResult {
  /** One line a person can act on. */
  message: string;
  ok: boolean;
}
