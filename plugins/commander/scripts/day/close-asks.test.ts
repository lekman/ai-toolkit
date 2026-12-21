import { describe, expect, it } from "bun:test";

import type { Full } from "./waiting-io.ts";

import {
  byLedger,
  settled,
  waitsOn,
  wrapClosings,
  wrapRanNote,
} from "./close-asks.ts";

const ask = (id: string, title: string, more: Partial<Full> = {}): Full => ({
  id,
  title,
  clientId: "acme",
  state: "todo",
  blocked: true,
  blockedOn: { since: "2026-12-01", waitingFor: "Sam" },
  summary: "A to-do for Sam, raised by Builder at the end of a reply.",
  history: [{ by: "Builder" }],
  log: [],
  ...more,
});

describe("what the wrap closes by itself", () => {
  const merged = (ref: string) =>
    ref === "acme/app#41"
      ? { kind: "pull request" as const, at: "2026-12-02T10:00:00Z" }
      : null;

  it("closes an ask for the wrap, a merged pull request and a logged decision", () => {
    const closed = wrapClosings(
      [
        ask("w", 'Say "wrap up" when you are done for the day.'),
        ask("m", "Approve acme/app#41 so it can merge."),
        ask("d", "Pick the colour of the header.", {
          log: [{ at: "2026-12-02T09:00:00Z", note: "Decision: blue." }],
        }),
        ask("o", "Name the reviewer for the contract."),
      ],
      "Sam",
      merged,
      "17:05 UTC",
    );
    expect(closed.map((c) => c.id).sort()).toEqual(["d", "m", "w"]);
    const wrap = closed.find((c) => c.id === "w")!;
    expect(wrap.action).toBe("done");
    expect(wrap.note).toBe(wrapRanNote("17:05 UTC"));
    expect(wrap.note).toBe("Wrap ran 17:05 UTC.");
    expect(closed.find((c) => c.id === "m")!.note).toContain("acme/app#41");
  });

  it("leaves an ask that waits on somebody else, and one that asks for more than the wrap", () => {
    const closed = wrapClosings(
      [
        ask("x", 'Say "wrap up" when you are done.', {
          blockedOn: { since: "2026-12-01", waitingFor: "Robin" },
        }),
        ask("y", 'Say "wrap up" once acme/app#77 is merged.'),
      ],
      "Sam",
      () => null,
      "17:05 UTC",
    );
    expect(closed).toEqual([]);
  });
});

describe("what the evidence settles before a page", () => {
  const row = (id: string, status: string) => ({
    id,
    agent: "Builder",
    task: "t",
    status,
    result: "",
  });
  const carrying = (id: string, handoffs: string) =>
    ask(id, `Ask ${id}`, {
      summary: `A to-do for Sam, raised by Builder at the end of a reply. Handoff: ${handoffs}.`,
    });

  it("drops a to-do whose handoffs were all cancelled, and names them", () => {
    const closed = byLedger(
      [
        carrying("a", "H-0310-1"),
        carrying("b", "H-0310-1, H-0310-2"),
        carrying("c", "H-0310-3"),
        carrying("d", "H-0310-9"),
        ask("e", "Ask e"),
      ],
      "Sam",
      [
        row("H-0310-1", "cancelled"),
        row("H-0310-2", "sent"),
        row("H-0310-3", "done"),
      ],
    );
    expect(closed).toEqual([
      expect.objectContaining({
        id: "a",
        action: "dropped",
        note: "Decision: handoff H-0310-1 was cancelled in the ledger.",
      }),
    ]);
  });

  it("reads whom a decision says the ask waits on, and nobody else", () => {
    const decided = (note: string) =>
      ask("m", "Send Robin the proposal", {
        log: [{ note, at: "2026-12-02T09:00:00Z" }],
      });
    expect(
      waitsOn(
        decided("Decision: Sam, 2 Dec: waits on Robin until the 5th."),
        "Sam",
      ),
    ).toBe("Robin");
    expect(
      waitsOn(decided("Decision: waiting for Robin's reply."), "Sam"),
    ).toBe("Robin");
    expect(waitsOn(decided("Decision: waits on Sam."), "sam")).toBeNull();
    expect(
      waitsOn(decided("Decision: waits on Robin Lee until the 5th."), "Sam"),
    ).toBe("Robin Lee");
    expect(
      waitsOn(decided("Decision: waits on Sam Lee."), "Sam Lee"),
    ).toBeNull();
    expect(waitsOn(decided("Decision: waits on Sam Lee."), "Sam")).toBeNull();
    // A decision from before the ask began does not move it.
    expect(
      waitsOn(decided("Decision: waits on Robin."), "Sam", "2026-12-03"),
    ).toBeNull();
    expect(
      waitsOn(decided("Decision: waits on Robin."), "Sam", "2026-12-02"),
    ).toBe("Robin");
    expect(
      waitsOn(decided("Decision: waits on the release."), "Sam"),
    ).toBeNull();
    expect(waitsOn(decided("Waits on Robin."), "Sam")).toBeNull();
    // Only the latest decision counts.
    expect(
      waitsOn(
        ask("n", "x", {
          log: [
            { note: "Decision: waits on Robin." },
            { note: "Decision: Robin answered; go on." },
          ],
        }),
        "Sam",
      ),
    ).toBeNull();
  });

  it("closes what is answered, drops what was cancelled, and moves what waits on somebody else", () => {
    const out = settled(
      [
        ask("d", "Pick the colour", {
          log: [{ at: "2026-12-02T09:00:00Z", note: "Decision: blue." }],
        }),
        carrying("c", "H-0310-1"),
        ask("w", "Send Robin the proposal", {
          log: [
            { at: "2026-12-02T09:00:00Z", note: "Decision: waits on Robin." },
          ],
        }),
        ask("o", "Name the reviewer"),
        ask("x", "Not the operator's", {
          blockedOn: { since: "2026-12-01", waitingFor: "Robin" },
          log: [{ note: "Decision: waits on Kim." }],
        }),
      ],
      "Sam",
      () => null,
      [row("H-0310-1", "cancelled")],
    );
    expect(out.map((s) => [s.id, s.action])).toEqual([
      ["d", "done"],
      ["c", "dropped"],
      ["w", "wait"],
    ]);
    expect(out[2]).toMatchObject({
      waitFor: "Robin",
      note: "Moved to Robin: its decision note says it waits on Robin.",
    });
  });
});

describe("an ask that took in a copy", () => {
  it("is not closed by the ledger, as the copy's handoff may still be open", () => {
    const out = settled(
      [
        ask("a", "Rotate the key", {
          createdAt: "2026-12-01T09:00:00Z",
          summary:
            "A to-do for Sam, raised by Builder at the end of a reply. Handoff: H-0310-1.",
        }),
        ask("b", "Rotate the key", {
          createdAt: "2026-12-01T10:00:00Z",
          summary:
            "A to-do for Sam, raised by Builder at the end of a reply. Handoff: H-0310-2.",
        }),
      ],
      "Sam",
      () => null,
      [
        {
          id: "H-0310-1",
          agent: "B",
          task: "t",
          status: "cancelled",
          result: "",
        },
        { id: "H-0310-2", agent: "B", task: "t", status: "sent", result: "" },
      ],
    );
    expect(out.map((s) => [s.id, s.action])).toEqual([["b", "dropped"]]);
  });
});

describe("the asks a brief settled", () => {
  it("keeps what an earlier brief settled when a later one settles nothing", async () => {
    const { settledToday } = await import("./brief.ts");
    const one = { id: "a", title: "A", clientId: "acme", note: "n" };
    const two = { id: "b", title: "B", clientId: "acme", note: "m" };
    expect(settledToday([one], [])).toEqual({ asksClosed: [one] });
    expect(settledToday([one], [two, { ...one, note: "again" }])).toEqual({
      asksClosed: [{ ...one, note: "again" }, two],
    });
    expect(settledToday(undefined, [])).toEqual({});
  });
});
