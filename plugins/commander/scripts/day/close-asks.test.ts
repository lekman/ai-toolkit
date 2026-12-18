import { describe, expect, it } from "bun:test";

import type { Full } from "./waiting-io.ts";

import { wrapClosings, wrapRanNote } from "./close-asks.ts";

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
