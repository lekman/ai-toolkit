import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { IIssueReader } from "./interfaces";
import type { IssueSnapshot } from "./types";

const run = promisify(execFile);

interface RestIssue {
  number: number;
  state: "closed" | "open";
  state_reason?: null | string;
  title: string;
  type?: null | { name: string };
}

/** Reads issues with the GitHub CLI, which must be signed in. */
export class GhIssueReader implements IIssueReader {
  /** Read each issue and its parent through `gh api`. */
  async read(
    repo: string,
    numbers: number[],
  ): Promise<Map<number, IssueSnapshot>> {
    const out = new Map<number, IssueSnapshot>();
    for (const n of numbers) {
      const issue = await this.json<RestIssue>(`repos/${repo}/issues/${n}`);
      if (!issue) continue;
      const parent = await this.json<{ number: number }>(
        `repos/${repo}/issues/${n}/parent`,
      );
      out.set(n, {
        number: issue.number,
        parent: parent?.number,
        state: issue.state,
        stateReason: issue.state_reason ?? undefined,
        title: issue.title,
        type: issue.type?.name,
      });
    }
    return out;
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
