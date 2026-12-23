import { describe, expect, it } from "bun:test";

import type { Config } from "./io.ts";

import { type Outcome, score } from "./jev-trial.ts";
import { heldJudge, settledBy, within } from "./jev.system.ts";
import {
  blockedNames,
  decide,
  jevSettings,
  noulOf,
  sendable,
  settlesRequest,
  stillAskedRequest,
  termPatterns,
  withRoles,
} from "./jev.ts";

const thresholds = { yes: 0.7, no: 0.3 };

describe("decide", () => {
  it("takes Jev's answer when it is clear, and the rule's otherwise", () => {
    expect(decide(0.92, false, thresholds)).toEqual({
      value: true,
      by: "jev",
      p: 0.92,
    });
    expect(decide(0.05, true, thresholds)).toEqual({
      value: false,
      by: "jev",
      p: 0.05,
    });
    expect(decide(0.5, true, thresholds)).toEqual({
      value: true,
      by: "rule",
      p: 0.5,
    });
    expect(decide(0.5, false, thresholds)).toEqual({
      value: false,
      by: "rule",
      p: 0.5,
    });
  });

  it("leaves the question to the rule when Jev was not asked or the call failed", () => {
    expect(decide(null, true, thresholds)).toEqual({ value: true, by: "rule" });
  });

  it("counts a probability on a threshold as clear", () => {
    expect(decide(0.7, false, thresholds).by).toBe("jev");
    expect(decide(0.3, true, thresholds).by).toBe("jev");
  });
});

describe("sendable", () => {
  const blocked = { names: ["Acme", "kestrel-freight"], terms: [/halcyon/i] };

  it("lets a text through that names no client and holds nothing personal", () => {
    expect(
      sendable("Merge lekman/atlas#531 when the checks pass.", blocked),
    ).toBe(true);
  });

  it("stops a client's name as a whole word, in any case", () => {
    expect(sendable("Send the acme report.", blocked)).toBe(false);
    expect(sendable("Ask Kestrel-Freight for the date.", blocked)).toBe(false);
    expect(sendable("Read the acmeville notes.", blocked)).toBe(true);
  });

  it("stops a blocked term, an email address and a long number", () => {
    expect(sendable("The Halcyon cut-over", blocked)).toBe(false);
    expect(sendable("Mail sam@example.com", blocked)).toBe(false);
    expect(sendable("Call 0701 234 567", blocked)).toBe(false);
    expect(sendable("Patient 19121212-1212", blocked)).toBe(false);
    expect(sendable("Merge #1921 by 22 Dec", blocked)).toBe(true);
    expect(sendable("Pick 2026-12-22 for the release", blocked)).toBe(true);
  });
});

describe("withRoles", () => {
  const roles = { Sam: "the reviewer", "Sam Lee": "the client contact" };

  it("replaces each name with its role as a whole word, in any case, and keeps a possessive", () => {
    expect(withRoles("Ask sam about Sam's draft", roles)).toBe(
      "Ask the reviewer about the reviewer's draft",
    );
    expect(withRoles("Samuel and Samsung stay", roles)).toBe(
      "Samuel and Samsung stay",
    );
  });

  it("replaces a full name before the first name inside it", () => {
    expect(withRoles("Send Sam Lee the link", roles)).toBe(
      "Send the client contact the link",
    );
  });

  it("puts a role in as written, even with a dollar sign", () => {
    expect(withRoles("Pay Sam", { Sam: "the $& payee" })).toBe(
      "Pay the $& payee",
    );
  });
});

describe("termPatterns", () => {
  it("reads one pattern a line, without case, and skips blanks and comments", () => {
    const terms = termPatterns("# clients\n\nacme\n  kestrel\\b  \n");
    expect(terms.map((t) => t.source)).toEqual(["acme", "kestrel\\b"]);
    expect(terms[0]!.test("ACME")).toBe(true);
  });

  it("blocks every text when a line uses a POSIX class", () => {
    const terms = termPatterns("acme[[:space:]]+health\n");
    expect(terms.some((t) => t.test("anything at all"))).toBe(true);
  });

  it("blocks every text when a line uses a word edge from grep", () => {
    const terms = termPatterns("\\<acme\\>\n");
    expect(terms.some((t) => t.test("anything at all"))).toBe(true);
  });

  it("blocks every text when a line is not a valid pattern", () => {
    const terms = termPatterns("acme\n(unclosed\n");
    expect(terms.some((t) => t.test("anything at all"))).toBe(true);
  });
});

describe("the requests", () => {
  it("send only the ask and the list, on a named model", () => {
    const request = stillAskedRequest("jev-1.16.0", "Renew the certificate", [
      "Merge #4",
    ]);
    expect(request.model).toBe("jev-1.16.0");
    expect(request.state).toEqual({
      ask: "Renew the certificate",
      to_do: ["Merge #4"],
    });
    expect(Object.keys(request.questions)).toEqual(["still_asked"]);
    expect(request.questions.still_asked!.type).toBe("noul");
  });

  it("send only the ask and the answer", () => {
    const request = settlesRequest("jev-1.16.0", "Pick a date", "The 22nd.");
    expect(request.state).toEqual({ ask: "Pick a date", answer: "The 22nd." });
    expect(Object.keys(request.questions)).toEqual(["settles"]);
  });
});

describe("noulOf", () => {
  it("reads a Noul's probability by the question's name", () => {
    expect(
      noulOf({ answers: { settles: { type: "noul", noul: 0.81 } } }, "settles"),
    ).toBe(0.81);
  });

  it("gives null for a missing, mistyped or out-of-range answer", () => {
    expect(noulOf({ answers: {} }, "settles")).toBeNull();
    expect(
      noulOf(
        { answers: { settles: { type: "choice", noul: 0.8 } } },
        "settles",
      ),
    ).toBeNull();
    expect(
      noulOf({ answers: { settles: { type: "noul", noul: 1.4 } } }, "settles"),
    ).toBeNull();
    expect(noulOf(null, "settles")).toBeNull();
  });
});

describe("jevSettings", () => {
  it("is off by default and then allows no client", () => {
    const settings = jevSettings(undefined, "home");
    expect(settings.on).toBe(false);
    expect(settings.allows("home")).toBe(false);
    expect(settings.model).toBe("jev-1.16.0");
  });

  it("allows only the home client when on with no list", () => {
    const settings = jevSettings({ on: true }, "home");
    expect(settings.allows("home")).toBe(true);
    expect(settings.allows("acme")).toBe(false);
    expect(settings.allows(undefined)).toBe(false);
  });

  it("allows the listed clients in place of the home client", () => {
    const settings = jevSettings({ on: true, clients: ["Acme"] }, "home");
    expect(settings.allows("acme")).toBe(true);
    expect(settings.allows("home")).toBe(false);
  });
});

describe("blockedNames", () => {
  it("blocks the clients that may not be sent, and lets an allowed client name itself", () => {
    const clients = { home: { name: "Home Co" }, acme: { name: "Acme" } };
    expect(blockedNames(clients, (id) => id === "home")).toEqual([
      "acme",
      "Acme",
    ]);
  });
});

describe("the operator's role", () => {
  it("replaces the operator's name, and a configured role wins", () => {
    expect(jevSettings({ on: true }, "home", "Sam").roles).toEqual({
      Sam: "the operator",
    });
    expect(
      jevSettings({ on: true, roles: { Sam: "the owner" } }, "home", "Sam")
        .roles,
    ).toEqual({ Sam: "the owner" });
    expect(jevSettings({ on: true }, "home").maxCalls).toBe(10);
  });
});

describe("within", () => {
  it("calls while the budget lasts, and stops for good after a failure", () => {
    const budget = { left: 3, failed: false };
    const warnings: string[] = [];
    let calls = 0;
    const ok = () => {
      calls += 1;
      return 0.9;
    };
    const fail = () => {
      calls += 1;
      throw new Error("Jev: HTTP 503.");
    };
    expect(within(budget, ok, warnings)).toBe(0.9);
    expect(within(budget, fail, warnings)).toBeNull();
    expect(within(budget, ok, warnings)).toBeNull();
    expect(calls).toBe(2);
    expect(budget).toEqual({ left: 1, failed: true });
    expect(warnings).toEqual(["Jev: HTTP 503."]);
  });

  it("makes no call once the budget is spent", () => {
    let calls = 0;
    const result = within(
      { left: 0, failed: false },
      () => {
        calls += 1;
        return 0.9;
      },
      [],
    );
    expect(result).toBeNull();
    expect(calls).toBe(0);
  });
});

describe("with the switch off", () => {
  const config = { clients: {}, homeClientId: "home" } as unknown as Config;

  it("gives the sweep no judge, so its own rule runs", () => {
    expect(heldJudge(config, [])).toBeUndefined();
  });

  it("picks no ask for an answer, so respond asks which as before", () => {
    expect(
      settledBy(config, [{ id: "t1", clientId: "home", ask: "x" }], "y", []),
    ).toBeNull();
  });
});

describe("the switch for the sweep only", () => {
  it("turns on the sweep's judge but not the answer's", () => {
    const settings = jevSettings({ on: true }, "home");
    expect(settings.on).toBe(true);
    expect(settings.answers).toBe(false);
    const config = {
      clients: {},
      homeClientId: "home",
      jev: { on: true },
    } as unknown as Config;
    expect(heldJudge(config, [])).toBeDefined();
    expect(
      settledBy(config, [{ id: "t1", clientId: "home", ask: "x" }], "y", []),
    ).toBeNull();
  });

  it("needs on as well as answers for the answer's judge", () => {
    expect(jevSettings({ answers: true }, "home").answers).toBe(false);
    expect(jevSettings({ on: true, answers: true }, "home").answers).toBe(true);
  });

  it("keeps an ask open when the call fails, though the rule would close it", () => {
    // No key and no tools on the PATH, so reading the key fails at once and nothing is sent.
    const saved = process.env.TYPESAFE_API_KEY;
    const path = process.env.PATH;
    delete process.env.TYPESAFE_API_KEY;
    process.env.PATH = "/nonexistent";
    try {
      const config = {
        clients: {},
        homeClientId: "home",
        jev: { on: true, tokenFile: "/nonexistent/jev-test-token" },
      } as unknown as Config;
      const warnings: string[] = [];
      const judge = heldJudge(config, warnings)!;
      const ask = { id: "t1", clientId: "home", title: "Approve the plan" };
      expect(judge(ask as never, ["Something else entirely"])).toBe(true);
      expect(judge(ask as never, ["Another thing"])).toBe(true);
      expect(warnings.length).toBe(1);
    } finally {
      process.env.PATH = path;
      if (saved !== undefined) process.env.TYPESAFE_API_KEY = saved;
    }
  });
});

describe("score", () => {
  const outcome = (
    truth: boolean | null,
    rule: boolean,
    p: number | null,
    switched: boolean,
    by: "jev" | "rule",
  ): Outcome => ({ id: "x", truth, rule, p, switched, by });

  it("counts right answers and closes for each judge, and leaves out unsettled cases", () => {
    const counts = score([
      outcome(false, false, 0.1, false, "jev"),
      outcome(false, true, 0.2, false, "jev"),
      outcome(true, false, 0.9, true, "jev"),
      outcome(true, true, 0.5, true, "rule"),
      outcome(null, true, 0.6, true, "rule"),
    ]);
    expect(counts.cases).toBe(5);
    expect(counts.scored).toBe(4);
    expect(counts.shouldClose).toBe(2);
    expect(counts.rule).toEqual({
      right: 2,
      closedRight: 1,
      closedWrong: 1,
      keptWrong: 1,
    });
    expect(counts.switched).toEqual({
      right: 4,
      closedRight: 2,
      closedWrong: 0,
      keptWrong: 0,
      byJev: 3,
    });
    expect(counts.jevAlone).toEqual({ asked: 4, right: 4 });
  });
});
