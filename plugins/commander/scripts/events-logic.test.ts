import { describe, expect, it } from "bun:test";

import {
  alertGoes,
  alertKey,
  draftKey,
  eventRecord,
  firstNumber,
  handoffIds,
  itemCount,
  LABEL,
  LABEL_LIMIT,
  labelValue,
  messageText,
  promptVerdict,
  questionVerdict,
  seenEvent,
  stopVerdict,
  toDoList,
  toEvent,
  WAKES,
} from "./events-logic.ts";

const pattern = "\\bH-\\d{4}-\\d+\\b";
const now = new Date("2026-12-12T14:00:00Z");
const place = { machine: "laptop", session: "Portal", terminal: "t2" };
const waitingReply = `Opened the pull request.

To do
1. Approve the release in the console.
2. Pick the region for the cut-over.`;

describe("stopVerdict", () => {
  it("reads a reply that ends with a To do list as waiting", () => {
    const verdict = stopVerdict(waitingReply, pattern);
    expect(verdict.draft.kind).toBe("waiting");
    expect(verdict.rule).toBe("todo-waits");
    expect(verdict.draft.items).toBe(2);
    expect(verdict.draft.payload.startsWith("To do")).toBe(true);
  });

  it("reads a reply that names a handoff id and no To do as done", () => {
    const verdict = stopVerdict(
      "H-1212-5 DONE: the pull request is open.",
      pattern,
    );
    expect(verdict.draft.kind).toBe("done");
    expect(verdict.draft.handoffs).toEqual(["H-1212-5"]);
  });

  it("reads BLOCKED with a handoff id as blocked", () => {
    const verdict = stopVerdict(
      "H-1212-5 BLOCKED: no access to the repository.",
      pattern,
    );
    expect(verdict.draft.kind).toBe("blocked");
    expect(verdict.rule).toBe("handoff-blocked");
  });

  it("reads a stop with neither as idle, which wakes nobody", () => {
    const verdict = stopVerdict("Fixed the typo.", pattern);
    expect(verdict.draft.kind).toBe("idle");
    expect(verdict.rule).toBe("no-todo-no-handoff");
    expect(WAKES).not.toContain("idle");
  });

  it("does not read a To do heading in the middle of a reply as waiting", () => {
    const reply = "To do\n1. Something.\n\nThen I did it, and all is merged.";
    expect(stopVerdict(reply, pattern).draft.kind).toBe("idle");
  });
});

describe("questionVerdict and promptVerdict", () => {
  it("puts each question with its options in the payload", () => {
    const verdict = questionVerdict({
      questions: [
        {
          options: [
            { description: "Faster", label: "West" },
            { label: "North" },
          ],
          question: "Which region?",
        },
      ],
    });
    expect(verdict.draft.kind).toBe("question");
    expect(verdict.draft.payload).toBe(
      "Which region?\n  - West: Faster\n  - North",
    );
    expect(WAKES).toContain("question");
  });

  it("reads a new prompt as resumed, which wakes nobody", () => {
    expect(promptVerdict().draft.kind).toBe("resumed");
    expect(WAKES).not.toContain("resumed");
  });
});

describe("toEvent", () => {
  const draft = stopVerdict(waitingReply, pattern).draft;

  it("carries the text in full mode", () => {
    const event = toEvent(
      draft,
      { ...place, turn: 7 },
      { cardOnly: false, mode: "full", now },
    );
    expect(event.payload).toContain("Pick the region");
    expect(event.items).toBe(2);
    expect(event.turn).toBe(7);
    expect(event.at).toBe(now.toISOString());
  });

  it("carries no text in kind mode, but keeps the item count", () => {
    const event = toEvent(draft, place, { cardOnly: false, mode: "kind", now });
    expect(event.payload).toBeUndefined();
    expect(event.items).toBe(2);
  });

  it("carries no text for a card-only client", () => {
    const event = toEvent(draft, place, { cardOnly: true, mode: "full", now });
    expect(event.payload).toBeUndefined();
  });

  it("gives two events of the same draft different ids", () => {
    const a = toEvent(draft, place, { cardOnly: false, mode: "full", now });
    const b = toEvent(draft, place, {
      cardOnly: false,
      mode: "full",
      now: new Date(now.getTime() + 1000),
    });
    expect(a.id).not.toBe(b.id);
    expect(draftKey(draft, "Portal")).toBe(draftKey(draft, "Portal"));
  });
});

describe("labelValue and seenEvent", () => {
  it("round-trips an event through a Herdr labels change", () => {
    const event = toEvent(stopVerdict(waitingReply, pattern).draft, place, {
      cardOnly: false,
      mode: "full",
      now,
    });
    const line = JSON.stringify({
      jsonrpc: "2.0",
      method: "event",
      params: {
        data: {
          labels: {
            [LABEL]: labelValue(event),
            "herdr.space": "sp1",
            "herdr.tab": "tb1",
            where: "Portal / 1",
          },
        },
        seq: 1,
        terminal: "laptop/t2",
        type: "labels",
      },
    });
    const seen = seenEvent(line);
    expect(seen?.address).toBe("laptop/t2");
    expect(seen?.space).toBe("sp1");
    expect(seen?.tab).toBe("tb1");
    expect(seen?.kind).toBe("waiting");
    expect(seen?.id).toBe(event.id);
  });

  it("ignores a label that is not an event object", () => {
    const line = (value: string) =>
      JSON.stringify({
        params: {
          data: { labels: { [LABEL]: value } },
          terminal: "t1",
          type: "labels",
        },
      });
    for (const value of ["null", "[]", "42", '{"v":1,"id":"x"}', '{"v":2}'])
      expect(seenEvent(line(value))).toBeNull();
  });

  it("ignores other events and labels without an event", () => {
    expect(seenEvent('{"params":{"type":"state","terminal":"t1"}}')).toBeNull();
    expect(
      seenEvent(
        '{"params":{"type":"labels","terminal":"t1","data":{"labels":{}}}}',
      ),
    ).toBeNull();
    expect(seenEvent("not json")).toBeNull();
  });

  it("cuts a long payload so the label fits", () => {
    const event = toEvent(
      { handoffs: [], kind: "question", payload: "x".repeat(10000) },
      place,
      { cardOnly: false, mode: "full", now },
    );
    const value = labelValue(event);
    expect(value.length).toBeLessThanOrEqual(LABEL_LIMIT);
    expect(JSON.parse(value).kind).toBe("question");
  });
});

describe("messageText", () => {
  it("starts with a header line that holds the event without its text", () => {
    const event = toEvent(stopVerdict(waitingReply, pattern).draft, place, {
      cardOnly: false,
      mode: "full",
      now,
    });
    const [head, summary] = messageText(event).split("\n");
    expect(head?.startsWith("[commander-event] {")).toBe(true);
    expect(
      JSON.parse(head!.slice("[commander-event] ".length)).payload,
    ).toBeUndefined();
    expect(summary).toBe(
      "Portal on laptop waits on the operator with 2 To do items.",
    );
    expect(messageText(event)).toContain("Pick the region");
  });
});

describe("alerts", () => {
  const options = { change: 0.2, intervalSeconds: 3600 };

  it("keys an alert without its numbers", () => {
    expect(alertKey("watchdog", "Disk", "fseventsd holds 10.5 GB")).toBe(
      alertKey("watchdog", "Disk", "fseventsd holds 10.3 GB"),
    );
    expect(firstNumber("fseventsd holds 10.5 GB")).toBe(10.5);
  });

  it("sends the first, holds a small change, and sends a material one", () => {
    expect(alertGoes(undefined, 10.5, 0, options)).toEqual({
      go: true,
      rule: "alert-first",
    });
    const previous = { at: 0, value: 10.5 };
    expect(alertGoes(previous, 10.3, 60, options).go).toBe(false);
    expect(alertGoes(previous, 14, 60, options)).toEqual({
      go: true,
      rule: "alert-changed",
    });
    expect(alertGoes(previous, 10.5, 3600, options)).toEqual({
      go: true,
      rule: "alert-interval",
    });
  });
});

describe("eventRecord", () => {
  it("has the decision log's shape and no text", () => {
    const event = toEvent(stopVerdict(waitingReply, pattern).draft, place, {
      cardOnly: false,
      mode: "full",
      now,
    });
    const record = eventRecord(
      event,
      {
        hookEvent: "stop",
        outcome: "written to the Herdr label",
        project: "portal",
        rule: "todo-waits",
      },
      now,
    );
    expect(Object.keys(record).sort()).toEqual(
      [
        "at",
        "class",
        "decided_by",
        "event",
        "id",
        "input",
        "outcome",
        "project",
        "rule",
        "session",
      ].sort(),
    );
    expect(record.decided_by).toBe("hook");
    expect(JSON.stringify(record)).not.toContain("Pick the region");
  });
});

describe("helpers", () => {
  it("finds each handoff id once", () => {
    expect(
      handoffIds("H-1212-5 and H-1212-5, then H-0101-12", pattern),
    ).toEqual(["H-1212-5", "H-0101-12"]);
  });

  it("counts numbered and bulleted items", () => {
    expect(itemCount("To do\n1. One\n2) Two\n- Three\nnot an item")).toBe(3);
    expect(toDoList("No list here.")).toBe("");
  });
});
