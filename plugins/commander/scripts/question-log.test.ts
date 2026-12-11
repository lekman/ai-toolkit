import { describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { logFile, logQuestion, toRecord } from "./question-log.ts";

const now = new Date("2026-12-11T14:20:00Z");
const questions = [
  { header: "Region", options: [{ label: "West" }], question: "Which region?" },
];
const asked = {
  cwd: "/work/acme-portal",
  hook_event_name: "PreToolUse",
  session_id: "s-1",
  tool_input: { questions },
  tool_name: "AskUserQuestion",
  tool_use_id: "toolu_1",
};
const answered = {
  ...asked,
  hook_event_name: "PostToolUse",
  tool_response: { answers: { "Which region?": "West" } },
};

describe("toRecord", () => {
  it("records a question when it is asked", () => {
    expect(toRecord(asked, now)).toEqual({
      at: "2026-12-11T14:20:00.000Z",
      class: null,
      decided_by: null,
      event: "question",
      id: "q-toolu_1",
      input: questions,
      outcome: null,
      project: "acme-portal",
      rule: null,
      session: "s-1",
      step: "asked",
    });
  });

  it("records the answer, pointing at the question", () => {
    const record = toRecord(answered, now);
    expect(record?.id).toBe("a-toolu_1");
    expect(record?.answers).toBe("q-toolu_1");
    expect(record?.decided_by).toBe("operator");
    expect(record?.step).toBe("answered");
    expect(record?.outcome).toEqual({ answers: { "Which region?": "West" } });
  });

  it("ignores every other tool and event", () => {
    expect(toRecord({ ...asked, tool_name: "Bash" }, now)).toBeNull();
    expect(toRecord({ ...asked, hook_event_name: "Stop" }, now)).toBeNull();
  });

  it("still records when fields are missing", () => {
    const record = toRecord(
      { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion" },
      now,
    );
    expect(record?.id).toBe(`q-${now.getTime()}`);
    expect(record?.project).toBe("");
    expect(record?.input).toBeNull();
  });
});

describe("logQuestion", () => {
  it("appends one line for each record", () => {
    const file = join(mkdtempSync(join(tmpdir(), "qlog-")), "d", "q.jsonl");
    const env = { QUESTION_LOG_FILE: file };
    expect(logQuestion(JSON.stringify(asked), env, now)).toBe(true);
    expect(logQuestion(JSON.stringify(answered), env, now)).toBe(true);
    const lines = readFileSync(file, "utf8").trim().split("\n");
    expect(lines.map((l) => JSON.parse(l).id)).toEqual([
      "q-toolu_1",
      "a-toolu_1",
    ]);
  });

  it("writes nothing when turned off, or for input it cannot read", () => {
    const file = join(mkdtempSync(join(tmpdir(), "qlog-")), "q.jsonl");
    const off = { QUESTION_LOG: "off", QUESTION_LOG_FILE: file };
    expect(logQuestion(JSON.stringify(asked), off, now)).toBe(false);
    expect(logQuestion("not json", { QUESTION_LOG_FILE: file }, now)).toBe(
      false,
    );
  });

  it("defaults to the account folder", () => {
    expect(logFile({ CLAUDE_CONFIG_DIR: "/acct" })).toBe(
      "/acct/commander/decisions/questions.jsonl",
    );
  });
});
