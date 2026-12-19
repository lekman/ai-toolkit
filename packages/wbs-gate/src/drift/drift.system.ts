import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { IIssueReader } from "./interfaces";
import type { ClosingResponse, IssueSnapshot, RestIssue } from "./types";

const run = promisify(execFile);

const CLOSING_QUERY = `query($owner: String!, $name: String!, $pr: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      closingIssuesReferences(first: 100) {
        nodes { number repository { nameWithOwner } }
      }
    }
  }
}`;

/** Reads issues with the GitHub CLI, which must be signed in. */
export class GhIssueReader implements IIssueReader {
  /** Read the pull request's closing references through `gh api graphql`. */
  async closing(repo: string, pr: number): Promise<number[]> {
    const [owner, name] = repo.split("/");
    const { stdout } = await run("gh", [
      "api",
      "graphql",
      "-f",
      `query=${CLOSING_QUERY}`,
      "-f",
      `owner=${owner}`,
      "-f",
      `name=${name}`,
      "-F",
      `pr=${pr}`,
    ]);
    return GhIssueReader.closingNumbers(
      JSON.parse(stdout) as ClosingResponse,
      repo,
    );
  }

  /** The issue numbers in a closing references response that sit in `repo`. */
  static closingNumbers(response: ClosingResponse, repo: string): number[] {
    const nodes =
      response.data?.repository?.pullRequest?.closingIssuesReferences?.nodes ??
      [];
    return nodes
      .filter(
        (n) => n.repository.nameWithOwner.toLowerCase() === repo.toLowerCase(),
      )
      .map((n) => n.number);
  }

  /** Read each issue and its parent through `gh api`. */
  async read(
    repo: string,
    numbers: number[],
  ): Promise<Map<number, IssueSnapshot>> {
    const out = new Map<number, IssueSnapshot>();
    for (const n of numbers) {
      const issue = await this.json<RestIssue>(`repos/${repo}/issues/${n}`);
      if (!issue) continue;
      const parent = await this.json<RestIssue>(
        `repos/${repo}/issues/${n}/parent`,
      );
      out.set(n, {
        number: issue.number,
        parent: parent?.number,
        parentRepo: GhIssueReader.repoOf(parent?.repository_url),
        state: issue.state,
        stateReason: issue.state_reason ?? undefined,
        title: issue.title,
        type: issue.type?.name,
      });
    }
    return out;
  }

  /** `owner/name` from an API repository URL such as `.../repos/owner/name`. */
  static repoOf(url: string | undefined): string | undefined {
    const match = url?.match(/\/repos\/([^/]+\/[^/]+)$/);
    return match?.[1];
  }

  private async json<T>(path: string): Promise<T | undefined> {
    try {
      const { stdout } = await run("gh", ["api", path]);
      return JSON.parse(stdout) as T;
    } catch (error) {
      if (
        String((error as { stderr?: string }).stderr ?? "").includes("HTTP 404")
      )
        return undefined;
      throw error;
    }
  }
}
