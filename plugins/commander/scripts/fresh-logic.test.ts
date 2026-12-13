import { expect, test } from "bun:test";

import {
  bootPrompt,
  expand,
  ledgerRows,
  lostRows,
  startFiles,
} from "./fresh-logic";

const LEDGER = `# Commander ledger

| Id       | Agent  | Task              | Sent             | Status   | Updated          | Result           |
| -------- | ------ | ----------------- | ---------------- | -------- | ---------------- | ---------------- |
| H-0101-1 | Acme   | Release to stage  | 2026-01-01 10:00 | sent     | 2026-01-01 10:00 |                  |
| H-0101-2 | Globex | Fix the importer  |                  | queued   | 2026-01-01 10:05 | worker busy      |
| H-0101-3 | Globex | Rename the module |                  | queued   | 2026-01-01 10:06 | worker busy      |
| H-0101-4 | Acme   | Pick a database   | 2026-01-01 09:00 | decision | 2026-01-01 09:30 |                  |
| H-0101-5 | Acme   | Rotate the key    | 2026-01-01 09:00 | blocked  | 2026-01-01 09:40 | needs a sign-in  |
| H-0101-6 | Admin  | Timesheet         | 2026-01-01 08:00 | DONE     | 2026-01-01 08:30 | sent             |
| H-0101-7 | Admin  | Invoices          | 2026-01-01 08:00 | parked   | 2026-01-01 08:30 |                  |
`;

test("reads the ledger's rows and skips the header and the rule", () => {
  const rows = ledgerRows(LEDGER);
  expect(rows.map((r) => r.id)).toEqual([
    "H-0101-1",
    "H-0101-2",
    "H-0101-3",
    "H-0101-4",
    "H-0101-5",
    "H-0101-6",
    "H-0101-7",
  ]);
  expect(rows[5].status).toBe("done");
  expect(rows[4].result).toBe("needs a sign-in");
});

test("a fresh start loses rows whose state is only in the conversation", () => {
  const lost = lostRows(ledgerRows(LEDGER), new Set(["H-0101-2"]));
  expect(lost.map((l) => [l.row.id, l.why])).toEqual([
    ["H-0101-3", "queued, and briefs/H-0101-3.md is missing"],
    ["H-0101-4", "decision, and Result is empty"],
    ["H-0101-7", 'status "parked" is not a ledger status'],
  ]);
});

test("an escaped pipe in a task does not shift the columns", () => {
  const [row] = ledgerRows(
    "| H-0101-8 | Acme | Compare A \\| B | x | sent | x | |\n",
  );
  expect(row.task).toBe("Compare A | B");
  expect(row.status).toBe("sent");
});

test("a ledger with nothing lost gives no rows", () => {
  expect(
    lostRows(ledgerRows(LEDGER).slice(0, 2), new Set(["H-0101-2"])),
  ).toEqual([]);
  expect(ledgerRows("# Commander ledger\n")).toEqual([]);
});

test("the start files come from the roster, with defaults", () => {
  expect(
    startFiles(
      { charter: "~/Vault/Charter.md", commander: "Chief", ledger: "~/l.md" },
      "/home/sam",
      "/home/sam/.claude/commander",
    ),
  ).toEqual({
    charter: "/home/sam/Vault/Charter.md",
    commander: "Chief",
    handover: "/home/sam/.claude/commander/handovers/Chief.md",
    ledger: "/home/sam/l.md",
  });
  expect(startFiles({}, "/home/sam", "/c")).toEqual({
    charter: "",
    commander: "Commander",
    handover: "/c/handovers/Commander.md",
    ledger: "/c/ledger.md",
  });
});

test("expand leaves a path without a leading tilde alone", () => {
  expect(expand("/a/~/b", "/home/sam")).toBe("/a/~/b");
  expect(expand("~", "/home/sam")).toBe("/home/sam");
});

test("the boot prompt is one line that names the three files in order", () => {
  const prompt = bootPrompt({
    charter: "/v/Charter.md",
    commander: "Commander",
    handover: "/c/handovers/Commander.md",
    ledger: "/c/ledger.md",
  });
  expect(prompt).not.toContain("\n");
  const at = (s: string) => prompt.indexOf(s);
  expect(at("/v/Charter.md")).toBeGreaterThan(0);
  expect(at("/c/handovers/Commander.md")).toBeGreaterThan(at("/v/Charter.md"));
  expect(at("/c/ledger.md")).toBeGreaterThan(at("/c/handovers/Commander.md"));
  expect(prompt).toContain("Report back in one line");
});
