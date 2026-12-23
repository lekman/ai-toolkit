import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  addQuestion,
  closeEntry,
  dueForCheck,
  emptyList,
  isOwnerOnly,
  mergeEntries,
  refusal,
  render,
} from "./questions-logic.ts";

const at = "2026-03-02T09:00:00Z";

describe("the question list", () => {
  it("joins the same question from another session, in other words, to one entry", () => {
    const list = emptyList();
    const first = addQuestion(list, {
      client: "Acme",
      text: "Approve acme/app#9 so the release can go out",
      session: "Builder",
      at,
    });
    const second = addQuestion(list, {
      client: "acme",
      text: "Approve acme/app#9",
      session: "Reviewer",
      at,
    });
    expect(first.joined).toBe(false);
    expect(second.joined).toBe(true);
    expect(list.open).toHaveLength(1);
    expect(list.open[0]!.askers.map((a) => a.session)).toEqual([
      "Builder",
      "Reviewer",
    ]);
  });

  it("keeps different questions and other clients apart", () => {
    const list = emptyList();
    addQuestion(list, {
      client: "Acme",
      text: "Approve acme/app#9",
      session: "A",
      at,
    });
    addQuestion(list, {
      client: "Acme",
      text: "Decide whether to revert acme/app#9",
      session: "A",
      at,
    });
    addQuestion(list, {
      client: "Globex",
      text: "Approve acme/app#9",
      session: "B",
      at,
    });
    expect(list.open.map((e) => e.id)).toEqual(["Q1", "Q2", "Q3"]);
  });

  it("does not add the same session's same words twice", () => {
    const list = emptyList();
    addQuestion(list, {
      client: "Acme",
      text: "Pick a voice",
      session: "A",
      at,
    });
    addQuestion(list, {
      client: "Acme",
      text: "Pick a voice",
      session: "A",
      at,
    });
    expect(list.open[0]!.askers).toHaveLength(1);
  });

  it("keeps money, credentials, customers, production and deletions for the operator", () => {
    expect(isOwnerOnly("Delete the production snapshot")).toBe(true);
    expect(isOwnerOnly("Renew the licence for the editor")).toBe(true);
    expect(isOwnerOnly("Rotate the API key")).toBe(true);
    expect(isOwnerOnly("Should the plan review page come next?")).toBe(false);
    for (const text of [
      "Rotate the credentials",
      "Email the customers",
      "Rotate the API keys",
      "Deleting the old backups",
      "Should we issue a refund?",
      "Deploy to prod",
    ])
      expect(isOwnerOnly(text)).toBe(true);
    const list = emptyList();
    const { entry } = addQuestion(list, {
      client: "Acme",
      text: "Delete the old database copies",
      session: "A",
      at,
    });
    expect(refusal(entry, "commander")).toContain("operator's to answer");
    expect(refusal(entry, "operator")).toBeNull();
  });

  it("closes an entry with its askers, and keeps it among the closed", () => {
    const list = emptyList();
    addQuestion(list, {
      client: "Acme",
      text: "Pick a voice",
      session: "A",
      at,
    });
    addQuestion(list, {
      client: "Acme",
      text: "Pick a voice",
      session: "B",
      at,
    });
    const closed = closeEntry(list, "Q1", "operator", "The second one", at);
    expect(closed.askers).toEqual(["A", "B"]);
    expect(list.open).toHaveLength(0);
    expect(render(list)).toContain("The second one");
    expect(() => closeEntry(list, "Q1", "operator", "again", at)).toThrow();
  });

  it("merges a duplicate into the older entry with its askers and links", () => {
    const list = emptyList();
    addQuestion(list, {
      client: "Acme",
      text: "Pick a voice",
      session: "A",
      at,
    });
    addQuestion(list, {
      client: "Acme",
      text: "Which voice reads the asks aloud?",
      session: "B",
      at,
      task: "t-1",
    });
    const { kept } = mergeEntries(list, "Q2", "Q1", at);
    expect(kept.askers.map((a) => a.session)).toEqual(["A", "B"]);
    expect(kept.task).toBe("t-1");
    expect(list.open.map((e) => e.id)).toEqual(["Q1"]);
  });

  it("shows an entry open for a day for a check, once a day", () => {
    const list = emptyList();
    addQuestion(list, {
      client: "Acme",
      text: "Pick a voice",
      session: "A",
      at,
    });
    expect(dueForCheck(list, "2026-03-02")).toHaveLength(0);
    expect(dueForCheck(list, "2026-03-03")).toHaveLength(1);
    list.open[0]!.checked = "2026-03-03";
    expect(dueForCheck(list, "2026-03-03")).toHaveLength(0);
  });
});

describe("questions.ts", () => {
  const dir = mkdtempSync(join(tmpdir(), "questions-"));
  const sessions = join(dir, "sessions");
  mkdirSync(sessions);
  writeFileSync(
    join(sessions, "a.json"),
    JSON.stringify({ sessionId: "s-chief", name: "Chief" }),
  );
  writeFileSync(
    join(sessions, "b.json"),
    JSON.stringify({ sessionId: "s-worker", name: "Worker" }),
  );
  writeFileSync(
    join(dir, "roster.json"),
    JSON.stringify({ commander: "Chief", agents: [{ name: "Worker" }] }),
  );
  const script = join(import.meta.dir, "questions.ts");
  const run = (session: string, ...args: string[]) =>
    Bun.spawnSync(["bun", script, ...args], {
      env: {
        ...process.env,
        COMMANDER_HOME: dir,
        COMMANDER_ROSTER: join(dir, "roster.json"),
        CLAUDE_SESSIONS_DIR: sessions,
        CLAUDE_CODE_SESSION_ID: session,
        QUESTIONS_SEND: "off",
        QUESTIONS_TASKS: "off",
        QUESTIONS_WRITER: "",
      },
    });

  it("lets only the commander write, and anyone read", () => {
    const refused = run(
      "s-worker",
      "add",
      "--client",
      "Acme",
      "--text",
      "Pick a voice",
      "--by",
      "Worker",
    );
    expect(refused.exitCode).toBe(4);
    expect(run("s-worker", "show").exitCode).toBe(0);
  });

  it("adds, joins and answers, and the file stays valid", () => {
    const one = run(
      "s-chief",
      "add",
      "--client",
      "Acme",
      "--text",
      "Pick a voice",
      "--by",
      "Worker",
    );
    expect(one.exitCode).toBe(0);
    expect(JSON.parse(one.stdout.toString())).toMatchObject({
      id: "Q1",
      joined: false,
    });
    const two = run(
      "s-chief",
      "add",
      "--client",
      "Acme",
      "--text",
      "Pick a voice",
      "--by",
      "Builder",
    );
    expect(JSON.parse(two.stdout.toString())).toMatchObject({
      id: "Q1",
      joined: true,
      askers: 2,
    });
    const answered = run(
      "s-chief",
      "answer",
      "Q1",
      "--answer",
      "The second one",
      "--by",
      "operator",
    );
    expect(answered.exitCode).toBe(0);
    expect(JSON.parse(answered.stdout.toString())).toMatchObject({
      id: "Q1",
      closed: "operator",
      failed: ["Worker", "Builder"],
    });
    const file = JSON.parse(readFileSync(join(dir, "questions.json"), "utf8"));
    expect(file.open).toHaveLength(0);
    expect(readFileSync(join(dir, "questions.md"), "utf8")).toContain(
      "The second one",
    );
  });

  it("adds each item of a worker's To do list, without its reason", () => {
    const r = Bun.spawnSync(
      ["bun", script, "add-list", "--client", "Globex", "--by", "Worker"],
      {
        stdin: Buffer.from(
          "Done.\n\n**To do**\n1. Approve globex/app#4. (identity)\n2. Pick a voice. (judgement)",
        ),
        env: {
          ...process.env,
          COMMANDER_HOME: dir,
          COMMANDER_ROSTER: join(dir, "roster.json"),
          CLAUDE_SESSIONS_DIR: sessions,
          CLAUDE_CODE_SESSION_ID: "s-chief",
          QUESTIONS_SEND: "off",
          QUESTIONS_TASKS: "off",
        },
      },
    );
    const added = JSON.parse(r.stdout.toString());
    expect(added).toHaveLength(2);
    const file = JSON.parse(readFileSync(join(dir, "questions.json"), "utf8"));
    expect(file.open.map((e: { text: string }) => e.text)).toContain(
      "Approve globex/app#4.",
    );
  });

  it("refuses the commander's own answer to the operator's question", () => {
    const added = run(
      "s-chief",
      "add",
      "--client",
      "Acme",
      "--text",
      "Delete the production snapshot",
      "--by",
      "Worker",
    );
    const { id } = JSON.parse(added.stdout.toString());
    const r = run(
      "s-chief",
      "answer",
      id,
      "--answer",
      "Yes",
      "--by",
      "commander",
      "--rule",
      "cleanup",
    );
    expect(r.exitCode).toBe(4);
  });
});
