#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
/**
 * questions — the commander's question list. Each open question or
 * confirmation for the operator is one entry, however many sessions ask it,
 * and it leaves the list when it is answered or its work settles it. The
 * task database holds work only.
 *
 * Usage:
 *   bun questions.ts [show]                 print the list
 *   bun questions.ts add --client <c> --text <question> --by <session>
 *        [--recommended <r>] [--holds-up <work>] [--task <id>]
 *        [--pr <owner/repo#n>] [--handoff <id>] [--ask-again <date>]
 *        [--owner-only]
 *   bun questions.ts add-list --client <c> --by <session> [--handoff <id>]
 *        < reply.txt                        each item of the To do list the
 *                                           reply ends with, as `add`
 *   bun questions.ts answer <id> --answer <words> --by operator|commander
 *        [--rule <the standing rule or reason>]
 *   bun questions.ts close <id> --evidence <what settled it>
 *   bun questions.ts merge <id> --into <older id>
 *                                           the same question twice: move
 *                                           its askers and links over
 *   bun questions.ts check [--dry-run]      close what its work settled;
 *                                           list what is due for a check
 *   bun questions.ts checked <id> [--ask-again <date>]
 *
 * Only the roster's commander writes the list: every command but `show`
 * refuses in another session. A question that matches an open entry of the
 * same client joins it, with its session as one more asker. An entry whose
 * text names money, credentials, customers, production or a permanent
 * change is the operator's alone, and `answer --by commander` refuses it.
 *
 * `answer`, `close` and `check` close the entry and send the answer, or
 * what settled it, to every session that asked, through the tasks server, in the operator's own words
 * when the operator gave it. An entry with a `--task` marks that task as
 * waiting on the commander while it is open, and takes the wait off when it
 * closes. `check` closes an entry whose task is done or dropped, or whose
 * pull request merged, and prints the entries open for a day or more that
 * the commander has not checked today.
 *
 * Files: questions.json in the commander's folder (COMMANDER_HOME, default
 * ~/.claude/commander) holds the list; questions.md beside it is rewritten
 * from it on every change. Exit code: 0 done, 1 failed, 2 usage, 4 refused.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { callTool, tasksEndpoint } from "./ask.system.ts";
import { isCommanderSession } from "./closing.ts";
import { home, readConfig, tasks } from "./day/io.ts";
import { today } from "./day/model.ts";
import { toDoItems } from "./day/waiting.ts";
import {
  addQuestion,
  answerMessage,
  type Closed,
  closeEntry,
  dueForCheck,
  emptyList,
  type Entry,
  matchOf,
  mergeEntries,
  type QuestionList,
  refusal,
  render,
} from "./questions-logic.ts";

const listFile = () => join(home(), "questions.json");

function readList(): QuestionList {
  if (!existsSync(listFile())) return emptyList();
  return { ...emptyList(), ...JSON.parse(readFileSync(listFile(), "utf8")) };
}

function writeList(list: QuestionList): void {
  mkdirSync(home(), { recursive: true });
  const tmp = `${listFile()}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(list, null, 2)}\n`);
  renameSync(tmp, listFile());
  writeFileSync(join(home(), "questions.md"), render(list));
}

function fail(message: string, code = 1): never {
  console.error(`questions: ${message}`);
  process.exit(code);
}

function option(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const config = readConfig();
const by = config.by ?? "Commander";

/** Mark a task as waiting on the commander for an entry, or take the wait off. Fails open. */
function markTask(entry: Entry, waiting: boolean, note: string): string {
  if (!entry.task || process.env.QUESTIONS_TASKS === "off") return "";
  try {
    if (waiting)
      tasks(["--by", by, "wait", "--on", by, "--note", note, entry.task]);
    else tasks(["--by", by, "unblock", "--note", note, entry.task]);
    return "";
  } catch (error) {
    return ` (task ${entry.task} not changed: ${(error as Error).message.split("\n")[0]})`;
  }
}

/** Take the wait off an entry's task, unless another open entry still links it. */
function release(list: QuestionList, entry: Entry, note: string): string {
  if (!entry.task || list.open.some((e) => e.task === entry.task)) return "";
  return markTask(entry, false, note);
}

/** Send an answer to every session that asked. Returns the sessions told and those that were not. */
async function tell(
  closed: Closed,
  entry: Entry,
): Promise<{ told: string[]; failed: string[] }> {
  const told: string[] = [];
  const failed: string[] = [];
  const endpoint = tasksEndpoint();
  const clientId = config.homeClientId;
  for (const session of closed.askers) {
    if (process.env.QUESTIONS_SEND === "off" || !endpoint || !clientId) {
      failed.push(session);
      continue;
    }
    const asked =
      entry.askers.find((a) => a.session === session)?.text ?? entry.text;
    try {
      await callTool(endpoint, "message_send", {
        by,
        clientId,
        text: answerMessage(closed, asked),
        to: session,
      });
      told.push(session);
    } catch {
      failed.push(session);
    }
  }
  return { told, failed };
}

/** Whether a pull request has merged, from gh. */
function merged(pr: string): boolean {
  const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(pr);
  if (!m) return false;
  const r = spawnSync(
    "gh",
    ["pr", "view", m[2]!, "--repo", m[1]!, "--json", "state", "--jq", ".state"],
    { encoding: "utf8", timeout: 20_000 },
  );
  return r.status === 0 && r.stdout.trim() === "MERGED";
}

/** A task's state, or null when it cannot be read. */
function taskState(id: string): null | string {
  try {
    return tasks<{ state?: string }>(["show", id]).state ?? null;
  } catch {
    return null;
  }
}

async function main(argv: string[]): Promise<void> {
  const command = argv[0] ?? "show";
  if (command === "show" || command === "list") {
    console.log(render(readList()));
    return;
  }
  if (
    process.env.QUESTIONS_WRITER !== "any" &&
    !isCommanderSession(process.env.CLAUDE_CODE_SESSION_ID, process.env)
  )
    fail(
      "only the commander writes the question list. Send the question to the commander with /commander:ask, or end your reply with a To do list.",
      4,
    );
  const list = readList();
  const now = new Date().toISOString();
  const day = today(config.timezone);

  if (command === "add") {
    const client = option(argv, "--client");
    const text = option(argv, "--text");
    const session = option(argv, "--by");
    if (!client || !text || !session)
      fail("add needs --client, --text and --by", 2);
    const task = option(argv, "--task");
    const before = task ? matchOf(list, client, text)?.task : undefined;
    const { entry, joined } = addQuestion(list, {
      client,
      text,
      session,
      at: now,
      recommended: option(argv, "--recommended"),
      holdsUp: option(argv, "--holds-up"),
      task,
      pr: option(argv, "--pr"),
      handoff: option(argv, "--handoff"),
      askAgain: option(argv, "--ask-again"),
      ...(argv.includes("--owner-only") ? { ownerOnly: true } : {}),
    });
    writeList(list);
    // Mark the task when this question linked it: a new entry, or a joined one that had no task.
    const linked =
      !!task && entry.task === task && !(joined && before === task);
    const marked = linked
      ? markTask(
          entry,
          true,
          `Waits on question ${entry.id}: ${text.slice(0, 100)}`,
        )
      : "";
    const unlinked =
      task && entry.task !== task
        ? ` (task ${task} not linked: ${entry.id} already links ${entry.task})`
        : "";
    console.log(
      JSON.stringify({
        id: entry.id,
        joined,
        ownerOnly: entry.ownerOnly,
        askers: entry.askers.length,
      }) +
        marked +
        unlinked,
    );
    return;
  }

  if (command === "add-list") {
    const client = option(argv, "--client");
    const session = option(argv, "--by");
    if (!client || !session) fail("add-list needs --client and --by", 2);
    const reply = await Bun.stdin.text();
    // An item's reason in brackets, such as (identity), is not part of the
    // question, but identity and money make it the operator's alone.
    const items = toDoItems(reply).map((item) => {
      const reason = /\s*\((identity|money|judge?ment)\b[^)]*\)\s*$/i.exec(
        item,
      );
      return {
        text: (reason ? item.slice(0, reason.index) : item).trim(),
        ownerOnly: /^(?:identity|money)$/i.test(reason?.[1] ?? ""),
      };
    });
    const out = items.map(({ text, ownerOnly }) => {
      const { entry, joined } = addQuestion(list, {
        client,
        text,
        session,
        at: now,
        handoff: option(argv, "--handoff"),
        ...(ownerOnly ? { ownerOnly: true } : {}),
      });
      return { id: entry.id, joined, ownerOnly: entry.ownerOnly };
    });
    if (out.length) writeList(list);
    console.log(JSON.stringify(out));
    return;
  }

  if (command === "merge") {
    const id = argv[1];
    const into = option(argv, "--into");
    if (!id || !into || id === into)
      fail("merge needs <id> --into <older id>", 2);
    const { kept, dropped } = mergeEntries(list, id, into, now);
    writeList(list);
    // The task wait stays: the question is still open, now under the older entry.
    const freed =
      dropped.task && kept.task !== dropped.task
        ? ` (task ${dropped.task} stays waiting: ${into} links ${kept.task ?? "no task"})`
        : "";
    console.log(
      JSON.stringify({ id, into, askers: kept.askers.length }) + freed,
    );
    return;
  }

  if (command === "answer" || command === "close") {
    const id = argv[1];
    if (!id) fail(`${command} needs the entry's id`, 2);
    const entry = list.open.find((e) => e.id === id);
    if (!entry) fail(`no open question ${id}. Run show for the list.`, 2);
    let closedBy: Closed["by"];
    let answer: string;
    if (command === "answer") {
      const who = option(argv, "--by");
      const words = option(argv, "--answer");
      if ((who !== "operator" && who !== "commander") || !words)
        fail("answer needs --answer and --by operator|commander", 2);
      closedBy = who;
      const refused = refusal(entry, closedBy);
      if (refused) fail(refused, 4);
      const rule = option(argv, "--rule");
      answer =
        closedBy === "commander" && rule ? `${words} (rule: ${rule})` : words;
    } else {
      const evidence = option(argv, "--evidence");
      if (!evidence) fail("close needs --evidence", 2);
      closedBy = "work";
      answer = evidence;
    }
    const closed = closeEntry(list, id, closedBy, answer, now);
    writeList(list);
    const marked = release(
      list,
      entry,
      `Question ${id} closed: ${answer.slice(0, 100)}`,
    );
    const { told, failed } = await tell(closed, entry);
    console.log(
      JSON.stringify({ id, closed: closedBy, told, failed }) + marked,
    );
    return;
  }

  if (command === "checked") {
    const entry = list.open.find((e) => e.id === argv[1]);
    if (!entry) fail(`no open question ${argv[1]}`, 2);
    entry.checked = day;
    const again = option(argv, "--ask-again");
    if (again) entry.askAgain = again;
    writeList(list);
    console.log(
      JSON.stringify({ id: entry.id, checked: day, askAgain: entry.askAgain }),
    );
    return;
  }

  if (command === "check") {
    const dry = argv.includes("--dry-run");
    const found: { entry: Entry; evidence: string }[] = [];
    for (const entry of list.open) {
      let evidence: null | string = null;
      if (entry.task) {
        const state = taskState(entry.task);
        if (state === "done" || state === "dropped")
          evidence = `task ${entry.task} is ${state}`;
      }
      if (!evidence && entry.pr && merged(entry.pr))
        evidence = `${entry.pr} merged`;
      if (evidence) found.push({ entry, evidence });
    }
    const settled: { id: string; evidence: string; told?: string[] }[] = [];
    // The reads above can take a while: close on the list as it is now.
    const current = dry ? list : readList();
    for (const { entry, evidence } of found) {
      const open = current.open.find((e) => e.id === entry.id);
      if (!open) continue;
      if (dry) {
        settled.push({ id: entry.id, evidence });
        continue;
      }
      const closed = closeEntry(current, entry.id, "work", evidence, now);
      writeList(current);
      release(current, open, `Question ${entry.id} closed: ${evidence}`);
      const { told } = await tell(closed, open);
      settled.push({ id: entry.id, evidence, told });
    }
    const due = dueForCheck(current, day).map((e) => ({
      id: e.id,
      client: e.client,
      text: e.text,
      since: e.since,
      askAgain: e.askAgain,
    }));
    console.log(JSON.stringify({ settled, due, dryRun: dry }, null, 2));
    return;
  }

  fail(`unknown command ${command}`, 2);
}

if (import.meta.main) await main(process.argv.slice(2));
