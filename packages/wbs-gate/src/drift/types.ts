/** What drift reads from one GitHub issue. */
export interface IssueSnapshot {
  number: number;
  /** The parent issue's number in the same repository, when it has one. */
  parent?: number;
  state: "closed" | "open";
  stateReason?: string;
  title: string;
  /** The issue type's name, such as `Story`, when the organisation has types. */
  type?: string;
}
