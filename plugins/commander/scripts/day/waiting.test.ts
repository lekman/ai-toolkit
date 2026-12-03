import { describe, expect, it } from "bun:test";

import { clientIdFor, clientNameFor } from "../todo-tasks.ts";
import { renderBrief } from "./render.ts";
import {
  asWaiting,
  type Database,
  type Full,
  raisedBy,
  readWaiting,
  recordToDos,
} from "./waiting-io.ts";
import {
  blocks,
  cluster,
  names,
  refs,
  sameAsk,
  titleOf,
  toDoItems,
  type Waiting,
  words,
} from "./waiting.ts";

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
        clientId: "acme",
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
      reply: reply("acme/app#41 is green and waits for a merge."),
      session: "Commander",
      clientId: "acme",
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

  it("does nothing for a reply with no To do list, and reads each task once", () => {
    const { db, added } = fake([full("t1", "x")]);
    expect(
      recordToDos(
        { reply: "Done.", session: "A", clientId: "acme", operator: "Sam" },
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
    expect(html).toContain("Waiting on you: 1");
    expect(html).toContain("Merge &lt;the&gt; thing");
    expect(html).toContain("3 d");
    expect(html).toContain("Acme, Commander");
    expect(html.indexOf("Waiting on you: 1")).toBeLessThan(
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
        clientId: "acme",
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
