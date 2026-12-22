#!/usr/bin/env bun
// PreToolUse(Bash) guard: an agent must not circumvent the commit hooks.
// It may propose changing them, but a human approves the change (see
// security/isolated). The reading of the command lives in the git plugin.
import { reasonIn } from "../../plugins/git/hooks/hook-skip-guard.ts";

/**
 * Returns a reason if the shell command tries to bypass git hooks, else null.
 * It reads the command as the shell would, with the git plugin's guard, so a
 * commit message, a search or quoted text that names a flag is not refused.
 */
export function findBypass(command: string): string | null {
  return reasonIn(command);
}

/** The text shown when a command is refused: what was wrong, what to do, and the rule. */
export function blockMessage(reason: string): string {
  return [
    `${reason}. An agent must not circumvent commit hooks.`,
    "Run the command without it and fix what the hook reports. If the hook is wrong, propose the change in a pull request for a person to approve.",
    "Rule: no-hook-bypass",
    "Docs: docs/checks.md#no-hook-bypass",
  ].join("\n");
}

if (import.meta.main) {
  let payload: { tool_name?: string; tool_input?: { command?: string } };
  try {
    payload = JSON.parse(await Bun.stdin.text());
  } catch {
    process.exit(0); // not our concern; let the normal flow proceed
  }
  if (payload.tool_name === "Bash") {
    const reason = findBypass(payload.tool_input?.command ?? "");
    if (reason) {
      const message = blockMessage(reason);
      // Belt and suspenders: the structured JSON deny and exit code 2 each block
      // a PreToolUse call on their own, so emit both.
      console.log(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: message,
          },
        }),
      );
      console.error(message);
      process.exit(2);
    }
  }
  process.exit(0);
}
