#!/usr/bin/env bun
/**
 * question-log — `PreToolUse` and `PostToolUse` hooks on `AskUserQuestion`
 * that append one record for each question an agent asks and one for each
 * answer it gets, to a JSON Lines file on this machine.
 *
 * It only records. It never answers, blocks or changes a question, and it
 * prints nothing, so the dialog runs as it would without it. The records are
 * the data for judging automatic steering later: which questions reached a
 * person, what they chose, and how long the work waited.
 *
 * A record has the decision log's shape (see
 * practices/factory/steering-what-we-tried.md):
 *
 *   {"id": "q-toolu_01…", "at": "…", "project": "…", "session": "…",
 *    "event": "question", "step": "asked", "decided_by": null,
 *    "class": null, "rule": null, "input": [questions], "outcome": null}
 *
 * The answer record has `step` "answered", `id` "a-…", `answers` pointing at
 * the question's id, `decided_by` "operator", and the tool's response as it
 * came, in `outcome`. The hooks reference does not document the response's
 * shape for this tool, so it is kept whole.
 *
 * The file holds the question text, which can be client text. It stays in
 * the account folder and never goes into a repository or onto a shared page.
 *
 * Environment: QUESTION_LOG=off turns it off; QUESTION_LOG_FILE sets the
 * file (default <account folder>/commander/decisions/questions.jsonl).
 * Every failure is silent and lets the tool run.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

/** One line of the log. */
export interface QuestionRecord {
  answers?: string;
  at: string;
  class: null;
  decided_by: "operator" | null;
  event: "question";
  id: string;
  input: unknown;
  outcome: unknown;
  project: string;
  rule: null;
  session: string;
  step: "answered" | "asked";
}

const TOOL = "AskUserQuestion";

/** The record for one hook call, or null when the call is not one to log. */
export function toRecord(
  input: Record<string, unknown>,
  now: Date,
): null | QuestionRecord {
  if (input.tool_name !== TOOL) return null;
  const event = input.hook_event_name;
  if (event !== "PreToolUse" && event !== "PostToolUse") return null;
  const useId =
    typeof input.tool_use_id === "string" && input.tool_use_id
      ? input.tool_use_id
      : `${now.getTime()}`;
  const toolInput = input.tool_input as Record<string, unknown> | undefined;
  const base = {
    at: now.toISOString(),
    class: null,
    event: "question" as const,
    input: toolInput?.questions ?? toolInput ?? null,
    project: typeof input.cwd === "string" ? basename(input.cwd) : "",
    rule: null,
    session: typeof input.session_id === "string" ? input.session_id : "",
  };
  if (event === "PreToolUse")
    return {
      ...base,
      decided_by: null,
      id: `q-${useId}`,
      outcome: null,
      step: "asked",
    };
  return {
    ...base,
    answers: `q-${useId}`,
    decided_by: "operator",
    id: `a-${useId}`,
    outcome: input.tool_response ?? null,
    step: "answered",
  };
}

/** Where the log is written. */
export function logFile(env: Record<string, string | undefined>): string {
  if (env.QUESTION_LOG_FILE) return env.QUESTION_LOG_FILE;
  const account = env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), ".claude");
  return join(account, "commander", "decisions", "questions.jsonl");
}

/** Appends the record for this hook call, if there is one. Never throws. */
export function logQuestion(
  raw: string,
  env: Record<string, string | undefined>,
  now = new Date(),
): boolean {
  try {
    if (env.QUESTION_LOG === "off") return false;
    const record = toRecord(JSON.parse(raw) as Record<string, unknown>, now);
    if (!record) return false;
    const file = logFile(env);
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(record)}\n`);
    return true;
  } catch {
    return false;
  }
}

if (import.meta.main) {
  logQuestion(await Bun.stdin.text(), process.env);
  process.exit(0);
}
