import { describe, expect, it } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { clientIdFor, clientNameFor } from "../todo-logic.ts";
import { renderBrief } from "./render.ts";
import {
  answeredNote,
  askedAgain,
  asWaiting,
  type Database,
  droppedNote,
  type Full,
  handoffsIn,
  handoffsOf,
  orderState,
  raisedBy,
  readTracked,
  readWaiting,
  recordToDos,
  sweepToDos,
  trackedAsks,
} from "./waiting-io.ts";
import {
  asks,
  blocks,
  cluster,
  type Cluster,
  commentOf,
  conflicts,
  hold,
  isWrapAsk,
  jaccard,
  names,
  quoted,
  refreshWaiting,
  refs,
  SAME_ABOVE,
  sameAsk,
  sameRef,
  sameSubject,
  statusOf,
  titleOf,
  toDoItems,
  type Waiting,
  words,
} from "./waiting.ts";

// The question list is read from the commander's folder: keep the tests off the real one.
process.env.COMMANDER_HOME = mkdtempSync(join(tmpdir(), "waiting-home-"));

describe("the same ask", () => {
  it("merges two wordings of one ask", () => {
    expect(
      sameAsk(
        "Send the note about the release setting to the reviewer",
        "Please send the reviewer the note on the release setting.",
      ),
    ).toBe(true);
  });

  it("keeps asks about different pull requests apart, however alike", () => {
    expect(
      sameAsk("Merge acme/app#41 when green", "Merge acme/app#42 when green"),
    ).toBe(false);
    expect(sameAsk("Approve PR 12", "Approve PR 13")).toBe(false);
    expect(
      sameAsk("Close PROJ-12 after the fix", "Close PROJ-13 after the fix"),
    ).toBe(false);
  });

  it("merges asks that name the same pull request, ticket or address in other words", () => {
    expect(
      sameAsk(
        "Merge https://github.com/acme/app/pull/41",
        "acme/app#41 is green and waits for you",
      ),
    ).toBe(true);
    expect(sameAsk("#41 needs your review", "Look at acme/app#41")).toBe(true);
    expect(
      sameAsk("Decide on PROJ-12", "The vendor asks about PROJ-12 again"),
    ).toBe(true);
    expect(
      sameAsk(
        "Read https://example.test/plan.",
        "The plan is at https://example.test/plan",
      ),
    ).toBe(true);
  });

  it("merges one action told two ways, by the thing both name", () => {
    expect(
      sameAsk(
        "Send Robin the Dependabot access note",
        "Grant Dependabot access to shared-workflows and platform-infra",
      ),
    ).toBe(true);
    expect([...names("Send Robin the Dependabot access note")]).toEqual([
      "robin",
      "dependabot",
    ]);
    expect([...names("Rebase onto shared-workflows for the PR")]).toEqual([]);
  });

  it("does not merge on a shared name alone", () => {
    expect(
      sameAsk(
        "Restart the development web-portal so it reads the key",
        "Unstack the web-portal stacks, then merge",
      ),
    ).toBe(false);
    expect(
      sameAsk(
        "Push the fix and open its PR for Robin",
        "Decide on the worktree: 2 files on fix/router-cves, no PR",
      ),
    ).toBe(false);
    expect(
      sameAsk(
        "Merge web-app#442, approved by Robin",
        "Unstack, then merge web-app#419",
      ),
    ).toBe(false);
    expect(
      sameAsk("Ask Robin about the invoice", "Send Robin the access note"),
    ).toBe(false);
    expect(
      sameAsk("Review the Dependabot alert", "Grant Dependabot access"),
    ).toBe(false);
  });

  it("does not count a word inside a pull request's repository as shared", () => {
    expect(
      sameAsk(
        "Push the alarms fix and open its PR for Robin",
        "Ask Robin to approve data-push-svc#185 and demo-svc#123",
      ),
    ).toBe(false);
  });

  it("keeps unrelated asks apart", () => {
    expect(sameAsk("Install the launchd job", "Renew the certificate")).toBe(
      false,
    );
    expect(sameAsk("", "")).toBe(false);
  });

  it("reads words and references", () => {
    expect([...words("Send the Note, to you!")]).toEqual(["send", "note"]);
    const found = refs(
      "See acme/app#41, PR 7 and PROJ-12 at https://example.test/x.",
    );
    expect([...found.prs].sort()).toEqual(["#7", "acme/app#41"]);
    expect([...found.keys]).toEqual(["PROJ-12"]);
    expect([...found.urls]).toEqual(["https://example.test/x"]);
  });
});

describe("clusters", () => {
  const item = (id: string, more: Partial<Waiting>): Waiting => ({
    id,
    title: id,
    clientId: "acme",
    since: "2026-12-01",
    raisedBy: ["Acme"],
    blocking: false,
    ...more,
  });

  it("shows one row for the same ask, with the oldest title and every session", () => {
    const rows = cluster([
      item("b", {
        title: "Please send the reviewer the note on the release setting",
        since: "2026-12-03",
        raisedBy: ["Commander"],
      }),
      item("a", {
        title: "Send the note about the release setting to the reviewer",
        since: "2026-12-01",
      }),
      item("c", { title: "Renew the certificate", since: "2026-12-02" }),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      title: "Send the note about the release setting to the reviewer",
      since: "2026-12-01",
      raisedBy: ["Acme", "Commander"],
      ids: ["a", "b"],
    });
  });

  it("joins clients only on a shared reference", () => {
    const rows = cluster([
      item("a", { title: "Merge acme/app#41" }),
      item("b", { title: "acme/app#41 waits for a merge", clientId: "home" }),
      item("c", { title: "Renew the certificate" }),
      item("d", { title: "Renew the certificate", clientId: "globex" }),
    ]);
    expect(rows.map((r) => r.ids)).toEqual([["a", "b"], ["c"], ["d"]]);
    expect(rows[0]!.clientIds).toEqual(["acme", "home"]);
  });

  it("puts what blocks a worker first, then the oldest", () => {
    const rows = cluster([
      item("old", { title: "Nice to have", since: "2026-11-01" }),
      item("new", {
        title: "Blocking thing",
        since: "2026-12-03",
        blocking: true,
      }),
    ]);
    expect(rows.map((r) => r.ids[0])).toEqual(["new", "old"]);
    expect(blocks("I cannot merge until you approve")).toBe(true);
    expect(blocks("Read the plan when you have time")).toBe(false);
  });
});

describe("the To do list of a reply", () => {
  it("takes the items under the last To do heading, as plain text", () => {
    const reply = [
      "Done.",
      "",
      "**To do**",
      "1. Merge [#41](https://github.com/acme/app/pull/41) when green.",
      "2. Decide whether to install the `launchd` job.",
      "   Nothing is installed.",
      "",
      "**Decide**",
      "| Decision | Options |",
    ].join("\n");
    expect(toDoItems(reply)).toEqual([
      "Merge #41 https://github.com/acme/app/pull/41 when green.",
      "Decide whether to install the launchd job. Nothing is installed.",
    ]);
  });

  it("returns nothing without a To do heading", () => {
    expect(toDoItems("All done.\n\n- a list that is not a to-do")).toEqual([]);
  });

  it("cuts a long item at a word", () => {
    const title = titleOf(`${"word ".repeat(60)}end`);
    expect(title.length).toBeLessThanOrEqual(141);
    expect(title.endsWith("…")).toBe(true);
  });
});

describe("recording a reply's to-dos", () => {
  const full = (id: string, title: string, more: Partial<Full> = {}): Full => ({
    id,
    title,
    clientId: "acme",
    state: "todo",
    blocked: true,
    blockedOn: { since: "2026-12-01", waitingFor: "Sam" },
    history: [{ by: "Acme" }],
    log: [],
    ...more,
  });
  const fake = (stored: Full[]) => {
    const added: string[] = [];
    const logged: [string, string][] = [];
    const db: Database = {
      search: (clientId) => ({
        items: stored
          .filter((t) => !clientId || t.clientId === clientId)
          .map((t) => ({ ...t, blocked: !!t.blocked })),
        cut: stored.length > 1,
      }),
      show: (id) => stored.find((t) => t.id === id)!,
      add: (input) => {
        added.push(input.title);
      },
      log: (id, note) => {
        logged.push([id, note]);
      },
    };
    return { db, added, logged };
  };
  const reply = (...items: string[]) =>
    ["Done.", "", "**To do**", ...items.map((t, i) => `${i + 1}. ${t}`)].join(
      "\n",
    );

  it("does not raise an ask again on the day it was closed", () => {
    const closed = full("t9", 'Say "wrap up" when you are done for the day.', {
      state: "done",
      blocked: false,
      blockedOn: null,
      summary: "A to-do for Sam, raised by Acme at the end of a reply.",
    });
    const { db, added, logged } = fake([closed]);
    db.active = () => [{ id: "t9", state: "done", notes: [] }];
    const record = (session: string, day?: string) =>
      recordToDos(
        {
          reply: reply('Say "wrap up" when you are done for the day'),
          session,
          clientFor: () => "acme",
          operator: "Sam",
          ...(day ? { day } : {}),
        },
        db,
      );
    expect(record("Builder", "2026-12-02")).toEqual([
      expect.objectContaining({ action: "closed today", id: "t9" }),
    ]);
    expect(added).toEqual([]);
    expect(logged).toEqual([["t9", "Also raised by Builder."]]);
    // The session that raised it is not noted again.
    record("Acme", "2026-12-02");
    expect(logged).toHaveLength(1);
    // Without the day, closed asks are not compared.
    expect(record("Builder")[0]!.action).toBe("added");
  });

  it("reads who raised a task and whom it waits on", () => {
    const task = full("t1", "Merge acme/app#41", {
      log: [
        { note: "Also raised by Commander (01abc)." },
        { note: "Checked." },
      ],
    });
    expect(raisedBy(task)).toEqual(["Acme", "Commander"]);
    expect(asWaiting(task, "sam")?.since).toBe("2026-12-01");
    expect(asWaiting(task, "Robin")).toBeNull();
    expect(asWaiting({ ...task, blocked: false }, "Sam")).toBeNull();
  });

  it("adds a new ask, and the same ask twice in one reply only once", () => {
    const { db, added } = fake([]);
    const done = recordToDos(
      {
        reply: reply("Renew the certificate.", "Please renew the certificate"),
        session: "Acme",
        clientFor: () => "acme",
        operator: "Sam",
      },
      db,
    );
    expect(added).toEqual(["Renew the certificate."]);
    expect(done.map((d) => d.action)).toEqual(["added", "already there"]);
  });

  it("leaves a note on the open task when another session raises the same ask, once", () => {
    const { db, added, logged } = fake([
      full("t1", "Merge acme/app#41 when green"),
    ]);
    const input = {
      reply: reply("Please merge acme/app#41 when green."),
      session: "Commander",
      clientFor: () => "acme",
      operator: "Sam",
    };
    expect(recordToDos(input, db)[0]).toMatchObject({
      action: "also raised",
      id: "t1",
    });
    expect(logged).toEqual([["t1", "Also raised by Commander."]]);
    expect(added).toEqual([]);
    expect(recordToDos({ ...input, session: "Acme" }, db)[0]!.action).toBe(
      "already there",
    );
    expect(logged).toHaveLength(1);
  });

  it("writes the reply's handoffs on a new task, and on a task already there only those the to-do names", () => {
    const summaries: string[] = [];
    const { db, logged } = fake([
      full("t1", "Merge acme/app#41 when green (H-1201-3)"),
    ]);
    db.add = (input) => {
      summaries.push(input.summary);
    };
    recordToDos(
      {
        reply: reply(
          "Merge acme/app#41 when green (H-1201-3)",
          `Renew the certificate ${"before it runs out ".repeat(10)}.`,
        ),
        session: "Commander",
        clientFor: () => "acme",
        operator: "Sam",
        handoffs: ["H-1201-3", "H-1201-4"],
      },
      db,
    );
    expect(logged).toEqual([
      ["t1", "Also raised by Commander (handoff H-1201-3)."],
    ]);
    // The same session with a handoff the task does not carry yet: one note, once.
    const again = fake([
      full("t1", "Merge acme/app#41 when green, H-1201-3 and H-1201-5", {
        log: [{ note: "Also raised by Acme (handoff H-1201-3)." }],
      }),
    ]);
    recordToDos(
      {
        reply: reply("Merge acme/app#41 when green, H-1201-3 and H-1201-5"),
        session: "Acme",
        clientFor: () => "acme",
        operator: "Sam",
        handoffs: ["H-1201-3", "H-1201-5", "H-1201-9"],
      },
      again.db,
    );
    expect(again.logged).toEqual([
      ["t1", "Also raised by Acme (handoff H-1201-5)."],
    ]);
    expect(summaries[0]).toStartWith(
      "A to-do for Sam, raised by Commander at the end of a reply. Handoff: H-1201-3, H-1201-4. In full: Renew",
    );
    const task = full("t2", "Renew the certificate", {
      summary: summaries[0]!,
      log: [{ note: "Also raised by Builder (handoff H-1202-1)." }],
    });
    expect(handoffsOf(task)).toEqual(["H-1201-3", "H-1201-4", "H-1202-1"]);
    expect(raisedBy(task)).toEqual(["Acme", "Builder"]);
    expect(asWaiting(task, "Sam")?.ask).toStartWith("Renew the certificate");
    expect(
      handoffsOf({ summary: "A to-do for Sam. In full: Handoff: H-1." }),
    ).toEqual([]);
  });

  it("files a to-do only on an open ask with the same text, never on one that looks alike", () => {
    const { db, added, logged } = fake([
      full("t1", "Send Robin the proposal for the service window", {
        history: [{ by: "Commander" }],
      }),
    ]);
    const done = recordToDos(
      {
        reply: reply(
          "Tell Robin the text messages wait until the service window",
          "send robin the proposal for the service window.",
        ),
        session: "Commander",
        clientFor: () => "acme",
        operator: "Sam",
        handoffs: ["H-1201-7", "H-1201-8"],
      },
      db,
    );
    expect(done.map((d) => d.action)).toEqual(["added", "already there"]);
    expect(added).toEqual([
      "Tell Robin the text messages wait until the service window",
    ]);
    // The reply's handoffs are not about the ask that was already there.
    expect(logged).toEqual([]);
  });

  it("reads a handoff id in a to-do only as a whole id", () => {
    expect(
      handoffsIn("Merge it (H-1201-30)", ["H-1201-3", "H-1201-30"]),
    ).toEqual(["H-1201-30"]);
    expect(handoffsIn("for h-1201-3.", ["H-1201-3"])).toEqual(["H-1201-3"]);
    expect(handoffsIn("XH-1201-3", ["H-1201-3"])).toEqual([]);
  });

  it("keeps one task when two runs add the same to-do at once", () => {
    const stored: Full[] = [];
    let next = 0;
    const db: Database = {
      search: (clientId) => ({
        items: stored
          .filter((t) => t.clientId === clientId && t.state === "todo")
          .map((t) => ({ ...t, blocked: true })),
        cut: false,
      }),
      show: (id) => stored.find((t) => t.id === id)!,
      add: (input) => {
        const id = `t${++next}`;
        stored.push(
          full(id, input.title, {
            summary: input.summary,
            history: [{ by: input.by }],
            createdAt: `2026-12-02T10:00:0${next}Z`,
          }),
        );
        return id;
      },
      log: (id, note) => {
        stored.find((t) => t.id === id)!.log!.push({ note });
      },
      drop: (id, note) => {
        const task = stored.find((t) => t.id === id)!;
        task.state = "dropped";
        task.log!.push({ note });
      },
    };
    const input = {
      reply: reply("Renew the certificate."),
      session: "Acme",
      clientFor: () => "acme",
      operator: "Sam",
    };
    // The second run read the open asks before the first one added its task.
    const search = db.search;
    db.search = () => ({ items: [], cut: false });
    const first = recordToDos({ ...input }, { ...db, search: db.search });
    db.search = search;
    expect(first[0]!.action).toBe("added");
    let reads = 0;
    const second = recordToDos(input, {
      ...db,
      search: (clientId) =>
        reads++ === 0 ? { items: [], cut: false } : search(clientId),
    });
    expect(second[0]).toMatchObject({ action: "added twice", id: "t1" });
    expect(stored.map((t) => [t.id, t.state])).toEqual([
      ["t1", "todo"],
      ["t2", "dropped"],
    ]);
    expect(stored[1]!.log!.at(-1)!.note).toBe(
      "Decision: same ask as t1, which stays open.",
    );
    // The run that added the older task keeps it.
    expect(recordToDos(input, db)[0]!.action).toBe("already there");
  });

  describe("a later To do list", () => {
    const toDo = (id: string, title: string, more: Partial<Full> = {}) =>
      full(id, title, {
        summary: "A to-do for Sam, raised by Acme at the end of a reply.",
        createdAt: "2026-12-01T09:00:00Z",
        ...more,
      });
    const sweep = (stored: Full[], items: string[], listedAt?: string) => {
      const { db } = fake(stored);
      const closed: [string, string, string][] = [];
      db.done = (id, note, by) => {
        closed.push([id, note, by]);
      };
      const swept = sweepToDos(
        {
          session: "acme",
          items,
          operator: "Sam",
          clientIds: ["acme", undefined],
          ...(listedAt ? { listedAt } : {}),
        },
        db,
      );
      return { closed, swept };
    };

    it("asks a given judge whether the list still holds each ask, in place of the text rule", () => {
      const { db } = fake([
        toDo("t1", "Renew the certificate."),
        toDo("t2", "Merge acme/app#41 when green"),
      ]);
      const closed: string[] = [];
      db.done = (id) => {
        closed.push(id);
      };
      const asked: string[] = [];
      sweepToDos(
        {
          session: "acme",
          items: ["acme/app#41 is green and waits for a merge."],
          operator: "Sam",
          clientIds: ["acme"],
          // The judge keeps the certificate and lets the pull request go, the opposite of the rule.
          stillHeld: (ask, items) => {
            asked.push(`${ask.id}:${items.length}`);
            return ask.id === "t1";
          },
        },
        db,
      );
      expect(closed).toEqual(["t2"]);
      expect(asked).toContain("t1:1");
    });

    it("closes the session's to-do that the list no longer holds, and names the list", () => {
      const { closed, swept } = sweep(
        [
          toDo("t1", "Renew the certificate."),
          toDo("t2", "Merge acme/app#41 when green"),
        ],
        ["Merge acme/app#41 when green."],
        "2026-12-02T10:00:00.000Z",
      );
      expect(closed).toEqual([["t1", droppedNote("acme"), "acme"]]);
      expect(swept).toEqual([
        {
          id: "t1",
          title: "Renew the certificate.",
          clientId: "acme",
          session: "acme",
        },
      ]);
    });

    it("leaves open what another session raised, work that waits, and a to-do newer than the list", () => {
      const { closed } = sweep(
        [
          toDo("t1", "Renew the certificate.", {
            log: [{ note: "Also raised by Builder." }],
          }),
          toDo("t2", "Rotate the key", { history: [{ by: "Builder" }] }),
          toDo("t3", "Build the export", { summary: "Work that waits." }),
          toDo("t4", "Name the owner", { createdAt: "2026-12-02T10:00:00Z" }),
          toDo("t5", "Pay the invoice", { createdAt: undefined }),
          toDo("t6", "Sign the form", { blockedOn: { waitingFor: "Robin" } }),
        ],
        ["Something else."],
        "2026-12-02T09:59:59.500Z",
      );
      expect(closed).toEqual([]);
    });

    it("reads one session's name in two spellings as one, and leaves out a session that passes asks on", () => {
      const { db } = fake([
        toDo("t1", "Renew the certificate.", {
          history: [{ by: "ops-portal" }],
          log: [
            { note: "Also raised by Ops Portal." },
            { note: "Also raised by Chief." },
          ],
        }),
      ]);
      const closed: string[] = [];
      db.done = (id, note) => {
        closed.push(`${id} ${note}`);
      };
      const input = {
        session: "Ops Portal",
        items: ["Something else."],
        operator: "Sam",
        clientIds: ["acme"],
      };
      expect(sweepToDos(input, db)).toEqual([]);
      sweepToDos({ ...input, relays: ["chief"] }, db);
      expect(closed).toEqual([
        "t1 Closed: no longer on ops-portal's To do list.",
      ]);
    });

    it("keeps a to-do open that another session raised between the read and the write, and says when a search was cut", () => {
      const first = toDo("t1", "Renew the certificate.");
      const { db } = fake([first, toDo("t2", "Something else.")]);
      let reads = 0;
      db.show = () =>
        reads++ === 0
          ? first
          : { ...first, log: [{ note: "Also raised by Builder." }] };
      const closed: string[] = [];
      db.done = (id) => {
        closed.push(id);
      };
      const warnings: string[] = [];
      sweepToDos(
        {
          session: "Acme",
          items: ["Something else."],
          operator: "Sam",
          clientIds: ["zeta"],
        },
        {
          ...db,
          search: () => ({ items: [{ ...first } as never], cut: true }),
        },
        warnings,
      );
      expect(closed).toEqual([]);
      expect(reads).toBe(2);
      expect(warnings).toHaveLength(1);
    });

    it("closes nothing on an empty list", () => {
      expect(sweep([toDo("t1", "Renew the certificate.")], []).closed).toEqual(
        [],
      );
    });

    it("raises a to-do again when the list holds it again on the day it was closed", () => {
      const closed = toDo("t9", "Renew the certificate.", {
        state: "done",
        blocked: false,
        blockedOn: null,
      });
      const { db, added } = fake([closed]);
      db.active = () => [
        { id: "t9", state: "done", notes: [droppedNote("Acme")] },
      ];
      const record = (session: string) =>
        recordToDos(
          {
            reply: reply("Renew the certificate."),
            session,
            clientFor: () => "acme",
            operator: "Sam",
            day: "2026-12-02",
          },
          db,
        )[0]!.action;
      // Another session that still passes the ask on does not open it again.
      expect(record("Commander")).toBe("closed today");
      expect(record("Acme")).toBe("added");
      expect(added).toEqual(["Renew the certificate."]);
    });
  });

  it("does nothing for a reply with no To do list, and reads each task once", () => {
    const { db, added } = fake([full("t1", "x")]);
    expect(
      recordToDos(
        {
          reply: "Done.",
          session: "A",
          clientFor: () => "acme",
          operator: "Sam",
        },
        db,
      ),
    ).toEqual([]);
    expect(added).toEqual([]);
    expect(readWaiting("Sam", ["acme", undefined], db)).toHaveLength(1);
  });

  it("finds the session's client from the roster, by name and then by folder", () => {
    const roster = {
      commander: "Commander",
      agents: [
        { name: "Acme", client: "Acme", cwd: "/repo/acme" },
        { name: "Globex", client: "Globex", cwd: "/repo/globex" },
      ],
    };
    expect(clientNameFor(roster, "acme-2", "/elsewhere")).toBe("Acme");
    expect(clientNameFor(roster, "Helper", "/repo/globex/app")).toBe("Globex");
    expect(clientNameFor(roster, "Helper", "/repo/globex-old")).toBeNull();
    expect(clientIdFor([{ id: "acme-ltd", name: "Acme" }], "acme")).toBe(
      "acme-ltd",
    );
    expect(
      clientIdFor([{ id: "acme-ltd", name: "Acme" }], "Globex"),
    ).toBeNull();
  });

  it("shows the list first on the brief's Decide tab", () => {
    const html = renderBrief(
      {
        date: "2026-12-04",
        brief: {
          generatedAt: "x",
          load: {
            verdict: "unknown",
            planned: 0,
            capacity: null,
            ratio: null,
            reason: "r",
          },
          usual: null,
          planned: [],
          clients: [
            { clientId: "acme", name: "Acme", items: 0, effort: 0, hours: 4 },
          ],
          meetings: [],
          meetingHours: 0,
          caughtUp: [],
          warnings: [],
          notes: [],
          waiting: [
            {
              title: "Merge <the> thing",
              clientIds: ["acme"],
              since: "2026-12-01",
              raisedBy: ["Acme", "Commander"],
              blocking: true,
              ids: ["t1", "t2"],
            },
          ],
        },
      },
      { brand: "x", logo: false },
    );
    expect(html).toContain("Waiting on you: 1 open, 0 decided");
    expect(html).toContain("Merge &lt;the&gt; thing");
    expect(html).toContain("3 d");
    expect(html).toContain("Acme, Commander");
    expect(html.indexOf("Waiting on you: 1 open")).toBeLessThan(
      html.indexOf("Today's work"),
    );
  });
});

describe("review fixes", () => {
  const long =
    "Review the production deployment plan and confirm the migration results, rollback procedure, monitoring coverage, release notes, customer communication and support handover for";

  it("matches on the whole ask when the title was shortened", () => {
    const added: string[] = [];
    const db: Database = {
      search: () => ({ items: [], cut: false }),
      show: () => {
        throw new Error("not read");
      },
      add: (input) => {
        added.push(input.title);
      },
      log: () => {},
    };
    const done = recordToDos(
      {
        reply: `**To do**\n1. ${long} acme/app#41\n2. ${long} acme/app#42`,
        session: "Acme",
        clientFor: () => "acme",
        operator: "Sam",
      },
      db,
    );
    expect(done.map((d) => d.action)).toEqual(["added", "added"]);
    expect(
      asWaiting(
        {
          id: "t",
          title: "short…",
          clientId: "acme",
          state: "todo",
          blocked: true,
          blockedOn: { waitingFor: "Sam" },
          summary: `A to-do for Sam, raised by Acme at the end of a reply. In full: ${long} acme/app#41`,
        },
        "Sam",
      )?.ask,
    ).toBe(`${long} acme/app#41`);
  });

  it("keeps two repositories' pull requests out of one row", () => {
    const item = (id: string, title: string): Waiting => ({
      id,
      title,
      clientId: "acme",
      since: `2026-12-0${id}`,
      raisedBy: [],
      blocking: false,
    });
    const rows = cluster([
      item("1", "Merge #41"),
      item("2", "Merge acme/app#41"),
      item("3", "Merge globex/app#41"),
    ]);
    expect(rows.map((r) => r.ids)).toEqual([["1", "2"], ["3"]]);
  });

  it("reads the headings the closing hook accepts, nested items and names with underscores", () => {
    expect(
      toDoItems(
        "__To do__\n1. Approve the release:\n   - Check the rollback plan\n   - Confirm monitoring\n2. Set `DATABASE_URL` in _app_config.json_.",
      ),
    ).toEqual([
      "Approve the release: Check the rollback plan Confirm monitoring",
      "Set DATABASE_URL in app_config.json.",
    ]);
  });

  it("warns when a search gave only part of the open items", () => {
    const warnings: string[] = [];
    const db: Database = {
      search: () => ({ items: [], cut: true }),
      show: () => {
        throw new Error("not read");
      },
      add: () => {},
      log: () => {},
    };
    expect(readWaiting("Sam", ["acme"], db, warnings)).toEqual([]);
    expect(warnings[0]).toContain("acme");
  });
});

describe("pull requests named without an owner", () => {
  it("keeps asks about two repositories apart, however alike the words", () => {
    const a = "Re-run the checks on billing-svc#15 (approved by Robin)";
    const b = "Close ledger-svc#25 (approved by Robin)";
    expect(sameAsk(a, b)).toBe(false);
    expect(conflicts(a, b)).toBe(true);
  });

  it("joins the short and the full name of one pull request", () => {
    expect(
      sameRef("Merge billing-svc#15", "acme/billing-svc#15 is green"),
    ).toBe(true);
    expect(
      conflicts("Merge billing-svc#15", "acme/billing-svc#15 is green"),
    ).toBe(false);
    expect([...refs("See PR#12 and issue#3").prs]).toEqual(["#12", "#3"]);
  });
});

describe("asks through the day", () => {
  const task = (id: string, title: string, more: Partial<Full> = {}): Full => ({
    id,
    title,
    clientId: "acme",
    state: "todo",
    blocked: true,
    blockedOn: { since: "2026-12-01", waitingFor: "Sam" },
    scheduledFor: "2026-12-04",
    history: [{ by: "Acme" }],
    log: [],
    ...more,
  });
  /** A database whose search gives only the open tasks, as the real one does. */
  const db = (stored: Full[]): Database => ({
    search: (clientId) => ({
      items: stored
        .filter((t) => t.state !== "done" && t.state !== "dropped")
        .filter((t) => !clientId || t.clientId === clientId)
        .map((t) => ({ ...t, blocked: !!t.blocked })),
      cut: false,
    }),
    show: (id) => {
      const found = stored.find((t) => t.id === id);
      if (!found) throw new Error(`no task ${id}`);
      return found;
    },
    add: () => {},
    log: () => {},
  });
  const morning = [
    { ids: ["a"] },
    { ids: ["b"] },
    { ids: ["c"] },
    { ids: ["d"] },
    { ids: ["e"] },
  ].map((row) => ({
    ...row,
    title: "",
    clientIds: ["acme"],
    since: "2026-12-01",
    raisedBy: [],
    blocking: false,
  }));
  const stored = [
    task("a", "Approve the Globex budget"),
    task("b", "Sign the Initech contract", {
      state: "done",
      blocked: false,
      blockedOn: null,
      log: [
        { note: "Decision: signed, sent on Friday." },
        { note: "Also raised by Globex." },
      ],
    }),
    task("c", "Pick a date for the workshop", {
      scheduledFor: "2026-12-07",
      log: [{ note: "Sam is away." }, { note: "decision: after the holiday" }],
    }),
    task("d", "Review the hiring plan", { state: "dropped", blocked: false }),
    task("e", "Answer the audit question", {
      blocked: false,
      blockedOn: null,
      log: [{ note: "The auditor withdrew it." }],
    }),
    task("f", "Choose the conference venue"),
    task("g", "Someone else's blocker", {
      blockedOn: { waitingFor: "Robin" },
    }),
  ];

  it("gives a task's status by the first rule that fits", () => {
    expect(statusOf({ state: "done" }, "2026-12-04", false)).toBe("done");
    expect(statusOf({ state: "dropped" }, "2026-12-04", true)).toBe("dropped");
    expect(
      statusOf(
        { state: "todo", scheduledFor: "2026-12-07" },
        "2026-12-04",
        true,
      ),
    ).toBe("moved");
    expect(
      statusOf(
        { state: "todo", scheduledFor: "2026-12-04" },
        "2026-12-04",
        true,
      ),
    ).toBe("open");
    expect(statusOf({ state: "todo" }, "2026-12-04", false)).toBe("unblocked");
  });

  it("takes the newest decision as the comment, or the newest note", () => {
    expect(
      commentOf([
        { note: "Decision: first" },
        { note: "Decision: second" },
        { note: "a later note" },
      ]),
    ).toBe("second");
    expect(commentOf([{ note: "older" }, { note: "newer" }])).toBe("newer");
    expect(commentOf([{ note: "Also raised by Globex." }])).toBe("");
    expect(commentOf([])).toBe("");
  });

  it("reads decided tasks by id and new asks from the search", () => {
    const found = readTracked(
      "Sam",
      "2026-12-04",
      ["a", "b"],
      ["acme"],
      db(stored),
    );
    expect(found.map((t) => [t.id, t.status])).toEqual([
      ["a", "open"],
      ["b", "done"],
      ["c", "moved"],
      ["f", "open"],
    ]);
  });

  it("puts open rows first and marks what was added since the brief", () => {
    const warnings: string[] = [];
    const rows = trackedAsks(
      "Sam",
      "2026-12-04",
      morning,
      [],
      warnings,
      db(stored),
      ["acme"],
    )!;
    expect(rows.map((r) => [r.ids[0], r.status, !!r.added])).toEqual([
      ["a", "open", false],
      ["f", "open", true],
      ["b", "done", false],
      ["c", "moved", false],
      ["d", "dropped", false],
      ["e", "unblocked", false],
    ]);
    expect(rows[2]!.comment).toBe("signed, sent on Friday.");
    expect(rows[3]!.movedTo).toBe("2026-12-07");
    expect(rows[3]!.comment).toBe("after the holiday");
    expect(rows[5]!.comment).toBe("The auditor withdrew it.");
    expect(warnings).toEqual([]);
  });

  it("keeps an ask that was added and then decided between two refreshes", () => {
    const first = trackedAsks(
      "Sam",
      "2026-12-04",
      morning,
      [],
      [],
      db(stored),
      ["acme"],
    )!;
    const later = stored.map((t) =>
      t.id === "f" ? { ...t, state: "done", blocked: false } : t,
    );
    const second = trackedAsks(
      "Sam",
      "2026-12-04",
      morning,
      first,
      [],
      db(later),
      ["acme"],
    )!;
    const row = second.find((r) => r.ids[0] === "f")!;
    expect([row.status, row.added]).toEqual(["done", true]);
  });

  it("does not let a decided ask take in a new one that reads alike", () => {
    const rows = asks(
      [
        {
          ...asWaiting(task("a", "Merge the Globex release"), "Sam")!,
          status: "done",
        },
        {
          ...asWaiting(task("n", "Merge the Globex release again"), "Sam")!,
          status: "open",
        },
      ],
      [["a"]],
    );
    expect(rows.map((r) => [r.ids, r.status, !!r.added])).toEqual([
      [["n"], "open", true],
      [["a"], "done", false],
    ]);
  });

  it("reads question list rows from the list, and adds one that arrived after the brief", () => {
    const home = process.env.COMMANDER_HOME!;
    const write = (open: object[]) =>
      writeFileSync(
        join(home, "questions.json"),
        JSON.stringify({ next: 3, open, closed: [] }),
      );
    const entry = (id: string) => ({
      id,
      client: "acme",
      text: `Question ${id}`,
      askers: [{ session: "A", at: "2026-12-04T09:00:00Z", text: "x" }],
      since: "2026-12-04",
      ownerOnly: false,
    });
    write([entry("Q1"), entry("Q2")]);
    const atBrief = [
      {
        title: "Question Q1",
        clientIds: ["acme"],
        since: "2026-12-04",
        raisedBy: ["A"],
        blocking: false,
        ids: ["Q1"],
      },
    ];
    try {
      const rows = trackedAsks("Sam", "2026-12-04", atBrief, [], [], db([]), [
        "acme",
      ])!;
      expect(rows.map((r) => [r.ids[0], r.status, !!r.added])).toEqual([
        ["Q1", "open", false],
        ["Q2", "open", true],
      ]);
      write([entry("Q2")]);
      const later = trackedAsks(
        "Sam",
        "2026-12-04",
        atBrief,
        rows,
        [],
        db([]),
        ["acme"],
      )!;
      expect(later.map((r) => [r.ids[0], r.status])).toEqual([
        ["Q2", "open"],
        ["Q1", "done"],
      ]);
    } finally {
      write([]);
    }
  });

  it("keeps a row as it was when its task cannot be read", () => {
    const first = trackedAsks(
      "Sam",
      "2026-12-04",
      morning,
      [],
      [],
      db(stored),
      ["acme"],
    )!;
    // The new ask is done, and both it and a morning ask cannot be read this time.
    const broken = db(stored.filter((t) => t.id !== "f" && t.id !== "b"));
    const warnings: string[] = [];
    const second = trackedAsks(
      "Sam",
      "2026-12-04",
      morning,
      first,
      warnings,
      broken,
      ["acme"],
    )!;
    expect(second.map((r) => [r.ids[0], r.status, !!r.added])).toEqual([
      ["a", "open", false],
      ["f", "open", true],
      ["c", "moved", false],
      ["d", "dropped", false],
      ["e", "unblocked", false],
      ["b", "done", false],
    ]);
    expect(warnings).toHaveLength(2);
    // With no earlier refresh, a morning ask that cannot be read shows as open.
    const fresh = trackedAsks("Sam", "2026-12-04", morning, [], [], broken, [
      "acme",
    ])!;
    expect(fresh.find((r) => r.ids[0] === "b")!.status).toBe("open");
  });

  it("finds an ask that was added and decided before any run saw it", () => {
    const quick = [
      ...stored,
      task("q1", "Close the old Globex ticket", {
        state: "done",
        blocked: false,
        blockedOn: null,
        log: [{ note: "Decision: close it." }],
      }),
      task("q2", "Renew the Initech licence", {
        state: "done",
        blocked: false,
        blockedOn: null,
        summary: "A to-do for Sam, raised by Acme at the end of a reply.",
      }),
      task("q3", "Ordinary work that was finished", {
        state: "done",
        blocked: false,
        blockedOn: null,
      }),
      task("q4", "Ordinary work with a note", { blocked: false }),
    ];
    const withActive: Database = {
      ...db(quick),
      active: () => [
        { id: "b", state: "done", notes: [] },
        { id: "q1", state: "done", notes: ["Decision: close it."] },
        { id: "q2", state: "done", notes: [] },
        { id: "q3", state: "done", notes: ["finished"] },
        { id: "q4", state: "todo", notes: ["half way"] },
      ],
    };
    const rows = trackedAsks("Sam", "2026-12-04", morning, [], [], withActive, [
      "acme",
    ])!;
    const found = rows.filter((r) => r.ids[0]!.startsWith("q"));
    expect(found.map((r) => [r.ids[0], r.status, r.added])).toEqual([
      ["q1", "done", true],
      ["q2", "done", true],
    ]);
    expect(found[0]!.comment).toBe("close it.");
  });

  it("warns and keeps the other rows when the day's changes cannot be read", () => {
    const warnings: string[] = [];
    const rows = trackedAsks(
      "Sam",
      "2026-12-04",
      morning,
      [],
      warnings,
      {
        ...db(stored),
        active: () => {
          throw new Error("no report");
        },
      },
      ["acme"],
    )!;
    expect(rows).toHaveLength(6);
    expect(warnings[0]).toContain("may be missing: no report");
  });

  it("leaves a task of the day's order to the order table", () => {
    const noted: Database = {
      ...db([
        ...stored,
        task("p1", "Planned work that was dropped", {
          state: "dropped",
          blocked: false,
          log: [{ note: "Decision: not needed." }],
        }),
      ]),
      active: () => [
        { id: "p1", state: "dropped", notes: ["Decision: not needed."] },
      ],
    };
    const rows = trackedAsks(
      "Sam",
      "2026-12-04",
      morning,
      [],
      [],
      noted,
      ["acme"],
      new Set(["p1"]),
    )!;
    expect(rows.some((r) => r.ids.includes("p1"))).toBe(false);
    const warnings: string[] = [];
    expect(
      orderState(
        ["a", "c", "p1", "gone", "lost"],
        "2026-12-04",
        { gone: { status: "done" } },
        warnings,
        noted,
      ),
    ).toEqual({
      c: {
        status: "moved",
        movedTo: "2026-12-07",
        comment: "after the holiday",
      },
      p1: { status: "dropped", comment: "not needed." },
      gone: { status: "done" },
    });
    expect(warnings).toEqual([
      "2 tasks of today's order could not be read again, so their rows are as they were.",
    ]);
  });

  it("strikes decided asks through, on the table and in the order", () => {
    const html = renderBrief(
      {
        date: "2026-12-04",
        brief: {
          generatedAt: "x",
          load: {
            verdict: "unknown",
            planned: 0,
            capacity: null,
            ratio: null,
            reason: "r",
          },
          usual: null,
          planned: [
            {
              id: "b",
              title: "Sign the Initech contract",
              clientId: "acme",
              state: "todo",
              position: 1,
              value: 2,
              effortSize: 1,
              sized: true,
              score: 2,
              urgency: "none",
              moveTo: null,
              why: "",
            },
          ],
          clients: [
            { clientId: "acme", name: "Acme", items: 1, effort: 1, hours: 4 },
          ],
          meetings: [],
          meetingHours: 0,
          caughtUp: [],
          warnings: [],
          notes: [],
          asksAt: "09:30 UTC",
          asks: trackedAsks("Sam", "2026-12-04", morning, [], [], db(stored), [
            "acme",
          ])!,
        },
      } as never,
      { brand: "x", logo: false },
    );
    expect(html).toContain("Waiting on you: 2 open, 4 decided");
    expect(html).toContain("Read again at 09:30 UTC.");
    expect(html).toContain(
      "<th>Status</th><th>Client</th><th>Ask</th><th>Comment</th>",
    );
    expect(html).toContain("moved to Mon 7 Dec");
    expect(html).toContain(`<span class="tag new">new</span>`);
    expect(html).toContain("<s>Pick a date for the workshop</s>");
    expect(html).not.toContain("<s>Approve the Globex budget</s>");
    // Once in the asks table and once in the order.
    expect(html.split("<s>Sign the Initech contract</s>")).toHaveLength(3);
  });

  it("shows a decided task of the order with its status and comment", () => {
    const html = renderBrief(
      {
        date: "2026-12-04",
        brief: {
          generatedAt: "x",
          load: {
            verdict: "unknown",
            planned: 0,
            capacity: null,
            ratio: null,
            reason: "r",
          },
          usual: null,
          planned: ["Write the Globex report", "Plan the Initech visit"].map(
            (title, at) => ({
              id: `p${at}`,
              title,
              clientId: "acme",
              state: "todo",
              position: at + 1,
              value: 2,
              effortSize: 1,
              sized: true,
              score: 2,
              urgency: "none",
              moveTo: at ? "2026-12-07" : null,
              why: "over capacity",
            }),
          ),
          clients: [],
          meetings: [],
          meetingHours: 0,
          caughtUp: [],
          warnings: [],
          notes: [],
          order: {
            p1: {
              status: "moved",
              movedTo: "2026-12-08",
              comment: "agreed, after the audit",
            },
          },
        },
      } as never,
      { brand: "x", logo: false },
    );
    expect(html).toContain("<s>Plan the Initech visit</s>");
    expect(html).toContain(`<div class="said">agreed, after the audit</div>`);
    expect(html).toContain("moved to Tue 8 Dec");
    expect(html).not.toContain("move to Mon 7 Dec");
    expect(html).not.toContain("<s>Write the Globex report</s>");
  });
});

describe("asks that quote the same phrase", () => {
  const first = 'Say "wrap up" when you\'re done for the day.';
  const second =
    "Say \"wrap up\" when you're done, and I'll run the end-of-day wrap for every client.";

  it("are one ask, in whatever words", () => {
    expect(jaccard(words(first), words(second))).toBeLessThan(SAME_ABOVE);
    expect(sameAsk(first, second)).toBe(true);
    expect(
      sameAsk(
        "Run /commander:wrap when the release is out.",
        "When you are finished, type `/commander:wrap`.",
      ),
    ).toBe(true);
  });

  it("stay apart on one quoted word, and on different pull requests", () => {
    expect(
      sameAsk(
        'Reply "OK" to release the page.',
        'Reply "OK" to send the invoice.',
      ),
    ).toBe(false);
    expect(
      sameAsk(
        'Say "go ahead" to merge acme/app#41.',
        'Say "go ahead" to merge acme/app#42.',
      ),
    ).toBe(false);
  });

  it("reads the phrases and commands a title quotes", () => {
    expect([
      ...quoted('Say "Wrap  Up" or run `/commander:wrap` at /home'),
    ]).toEqual(["wrap up", "/commander:wrap"]);
    expect(quoted("It's done when you're back.").size).toBe(0);
  });
});

describe("an ask that only asks for the wrap", () => {
  it("is told from an ask that asks for more", () => {
    expect(isWrapAsk('Say "wrap up" when you\'re done for the day.')).toBe(
      true,
    );
    expect(isWrapAsk("Type /commander:wrap when the day ends.")).toBe(true);
    expect(isWrapAsk('Say "wrap up" once acme/app#41 is merged.')).toBe(false);
    expect(isWrapAsk("Wrap up the release notes for the client.")).toBe(false);
    expect(isWrapAsk("Say which day the wrap-up meeting is.")).toBe(false);
  });
});

describe("asks a page holds back", () => {
  const ask = (id: string, clientId: string, scheduledFor?: string) => ({
    id,
    clientId,
    ...(scheduledFor ? { scheduledFor } : {}),
  });
  const backOn = (clientId: string) =>
    clientId === "globex" ? "2027-01-04" : null;

  it("leaves out a paused client's asks and asks planned for later", () => {
    const { shown, held } = hold(
      [
        ask("a", "acme"),
        ask("b", "acme", "2026-12-21"),
        ask("c", "acme", "2026-12-28"),
        ask("d", "acme", "2026-12-23"),
        ask("e", "globex"),
        ask("f", "globex", "2026-12-21"),
      ],
      "2026-12-21",
      backOn,
    );
    expect(shown.map((s) => s.id)).toEqual(["a", "b"]);
    expect(held).toEqual([
      { clientId: "acme", count: 2, until: "2026-12-23" },
      { clientId: "globex", count: 2, until: "2027-01-04" },
    ]);
  });

  it("holds nothing when every client works and nothing is planned later", () => {
    const { shown, held } = hold([ask("a", "acme")], "2026-12-21", () => null);
    expect(shown).toHaveLength(1);
    expect(held).toEqual([]);
  });
});

describe("the waiting list at a second render", () => {
  const ask = (id: string, title: string): Cluster => ({
    title,
    clientIds: ["acme"],
    since: "2026-09-28",
    raisedBy: ["Builder"],
    blocking: false,
    ids: [id],
  });
  const stored = {
    waiting: [ask("a", "Approve the release"), ask("b", "Pick a colour")],
    waitingDone: [{ title: "Sign the form", clientId: "acme" }],
  };

  it("shows an ask closed after the wrap as done today", () => {
    const out = refreshWaiting(
      stored,
      [ask("b", "Pick a colour")],
      (id) => id === "a",
    );
    expect(out.waiting.map((c) => c.ids[0])).toEqual(["b"]);
    expect(out.waitingDone).toEqual([
      { title: "Sign the form", clientId: "acme" },
      { title: "Approve the release", clientId: "acme" },
    ]);
  });

  it("takes a dropped ask off the page", () => {
    const out = refreshWaiting(
      stored,
      [ask("b", "Pick a colour")],
      () => false,
    );
    expect(out.waitingDone).toEqual(stored.waitingDone);
  });

  it("lists a new ask, and no done ask twice", () => {
    const once = refreshWaiting(
      stored,
      [ask("c", "Name the host")],
      () => true,
    );
    const twice = refreshWaiting(once, [ask("c", "Name the host")], () => true);
    expect(twice.waiting.map((c) => c.ids[0])).toEqual(["c"]);
    expect(twice.waitingDone).toHaveLength(3);
  });
});

describe("one ask in other words", () => {
  // Wordings seen on one day, with the names made up.
  const worker =
    "Approve web-catalog#146, or tell me to admin merge it, if you want the staging steps done tonight. (identity: main needs one approval)";
  const relay =
    "Acme: approve or admin merge https://github.com/acme/web-catalog/pull/146 (identity: you wrote it, so you can't approve it)";
  const both =
    "Acme: admin merge https://github.com/acme/app/pull/925 and https://github.com/acme/app/pull/923, or allow it in this session (identity: you wrote them)";
  const one =
    "Acme: admin merge https://github.com/acme/app/pull/923 (identity: you wrote it, so you can't approve it)";
  const noteByWorker =
    "Send the note and both PDFs to Robin and Kim (identity: it goes out in your name)";
  const noteByRelay =
    "Acme: send the note and both PDFs to Robin and Kim. (identity: only you send it)";

  it("is one subject: the same pull request, or the same words but a leading name and the reason", () => {
    expect(sameSubject(worker, relay)).toBe(true);
    expect(sameSubject(both, one)).toBe(true);
    expect(sameSubject(noteByWorker, noteByRelay)).toBe(true);
  });

  it("stays apart on other pull requests, other tickets and words that only look alike", () => {
    expect(sameSubject("Merge acme/app#41", "Merge acme/app#42")).toBe(false);
    expect(sameSubject("Review ACME-12 today", "Review ACME-13 today")).toBe(
      false,
    );
    expect(
      sameSubject(
        "Send Robin the proposal for the service window",
        "Tell Robin the text messages wait until the service window",
      ),
    ).toBe(false);
    expect(sameSubject(noteByWorker, "Send the note to Kim")).toBe(false);
    // Two leading names that differ are two asks.
    expect(
      sameSubject(
        "Production: run the migration",
        "Staging: run the migration",
      ),
    ).toBe(false);
    // One pull request, two different things to do with it.
    expect(
      sameSubject(
        "Approve acme/app#923 (identity: you are the code owner)",
        "Decide whether to revert acme/app#923 (judgement: it is in production)",
      ),
    ).toBe(false);
    // A standard's name is not a ticket key.
    expect(
      sameSubject(
        "Approve switching the export to UTF-8",
        "Decide whether the importer rejects non-UTF-8 files",
      ),
    ).toBe(false);
  });

  it("does not raise again an ask answered today when the commander relays it in other words", () => {
    const closed = full("t1", noteByWorker, {
      state: "done",
      blocked: false,
      blockedOn: null,
    });
    const stored = [closed];
    const { db } = memory(stored);
    db.active = () => [{ id: "t1", state: "done", notes: [] }];
    const done = recordToDos(
      {
        reply: reply(noteByRelay),
        session: "Commander",
        clientFor: () => "acme",
        operator: "Sam",
        day: "2026-12-02",
      },
      db,
    );
    expect(done[0]).toMatchObject({ action: "closed today", id: "t1" });
    expect(stored).toHaveLength(1);
  });

  const full = (id: string, title: string, more: Partial<Full> = {}): Full => ({
    id,
    title,
    clientId: "acme",
    state: "todo",
    blocked: true,
    blockedOn: { since: "2026-12-01", waitingFor: "Sam" },
    summary: "A to-do for Sam, raised by Builder at the end of a reply.",
    createdAt: "2026-12-01T09:00:00Z",
    history: [{ by: "Builder" }],
    log: [],
    ...more,
  });
  const memory = (stored: Full[]) => {
    let next = 0;
    const closed: [string, string][] = [];
    const db: Database = {
      search: (clientId) => ({
        items: stored
          .filter((t) => t.clientId === clientId && t.state === "todo")
          .map((t) => ({ ...t, blocked: true })),
        cut: false,
      }),
      show: (id) => stored.find((t) => t.id === id)!,
      add: (input) => {
        stored.push(
          full(`n${++next}`, input.title, {
            summary: input.summary,
            history: [{ by: input.by }],
            createdAt: `2026-12-02T10:00:0${next}Z`,
          }),
        );
      },
      log: (id, note) => {
        stored.find((t) => t.id === id)!.log!.push({ note });
      },
      drop: (id, note) => {
        const task = stored.find((t) => t.id === id)!;
        task.state = "dropped";
        task.log!.push({ note });
      },
      done: (id, note) => {
        stored.find((t) => t.id === id)!.state = "done";
        closed.push([id, note]);
      },
    };
    return { db, closed };
  };
  const reply = (...items: string[]) =>
    ["Done.", "", "**To do**", ...items.map((t, i) => `${i + 1}. ${t}`)].join(
      "\n",
    );
  const record = (db: Database, session: string, ...items: string[]) =>
    recordToDos(
      {
        reply: reply(...items),
        session,
        clientFor: () => "acme",
        operator: "Sam",
      },
      db,
    );

  it("is one task when the commander relays a worker's ask in its own words, and the task gets the new words once", () => {
    const stored = [full("t1", worker)];
    const { db } = memory(stored);
    expect(record(db, "Commander", relay)[0]).toMatchObject({
      action: "also raised",
      id: "t1",
    });
    expect(record(db, "Commander", relay)[0]!.action).toBe("already there");
    expect(stored).toHaveLength(1);
    expect(stored[0]!.log!.map((e) => e.note)).toEqual([
      askedAgain("Commander", relay),
      "Also raised by Commander.",
    ]);
  });

  it("updates the task when a session asks again in other words, and adds nothing", () => {
    const stored = [full("t1", one)];
    const { db } = memory(stored);
    expect(record(db, "Builder", both)[0]).toMatchObject({
      action: "already there",
      id: "t1",
    });
    expect(stored).toHaveLength(1);
    expect(stored[0]!.log!.map((e) => e.note)).toEqual([
      askedAgain("Builder", both),
    ]);
  });

  it("keeps one task when two runs add the same to-do at once and the database gives no id back", () => {
    const stored: Full[] = [];
    const { db } = memory(stored);
    const search = db.search;
    // Each run read the open asks before the other added its task.
    record(
      { ...db, search: () => ({ items: [], cut: false }) },
      "Builder",
      one,
    );
    let reads = 0;
    const second = record(
      {
        ...db,
        search: (clientId) =>
          reads++ === 0 ? { items: [], cut: false } : search(clientId),
      },
      "Builder",
      one,
    );
    expect(second[0]).toMatchObject({ action: "added twice", id: "n1" });
    expect(stored.map((t) => [t.id, t.state])).toEqual([
      ["n1", "todo"],
      ["n2", "dropped"],
    ]);
  });

  it("keeps a worker's ask open while its later list holds it in other words", () => {
    const { db, closed } = memory([full("t1", one)]);
    sweepToDos(
      {
        session: "Builder",
        items: [both],
        operator: "Sam",
        clientIds: ["acme"],
      },
      db,
    );
    expect(closed).toEqual([]);
  });

  describe("the commander's own list", () => {
    const answered = (task: Full) =>
      (task.log ?? []).some((e) => (e.note ?? "").startsWith("Decision:"));
    const sweep = (stored: Full[], items: string[]) => {
      const { db, closed } = memory(stored);
      sweepToDos(
        {
          session: "Commander",
          items,
          operator: "Sam",
          clientIds: ["acme"],
          answered,
        },
        db,
      );
      return closed;
    };
    const decided = { log: [{ note: "Decision: merge it (Sam)" }] };

    it("closes an ask it raised when the list dropped it and an answer was recorded", () => {
      expect(
        sweep(
          [full("t1", one, { history: [{ by: "Commander" }], ...decided })],
          ["Something else."],
        ),
      ).toEqual([["t1", answeredNote("Commander")]]);
    });

    it("leaves one a worker raised too to that worker's list", () => {
      expect(
        sweep(
          [
            full("t1", worker, {
              log: [{ note: "Also raised by Commander." }, ...decided.log],
            }),
          ],
          ["Something else."],
        ),
      ).toEqual([]);
    });

    it("leaves open an ask with no answer, one it did not raise, and one the list still holds in other words", () => {
      expect(
        sweep(
          [
            full("t1", one, { history: [{ by: "Commander" }] }),
            full("t2", "Renew the certificate.", decided),
            full("t3", worker, {
              history: [{ by: "Commander" }],
              ...decided,
            }),
          ],
          [relay],
        ),
      ).toEqual([]);
    });
  });
});
