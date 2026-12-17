import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { badDaysOff, expandDays, readConfig, readDaysOff } from "./io.ts";
import { isDayOff, isWorkingDay, nextWorkingDay, setDaysOff } from "./model.ts";

const dir = () => mkdtempSync(join(tmpdir(), "commander-days-off-"));

describe("a client's own days off", () => {
  afterEach(() => setDaysOff([]));

  const config = (daysOff: unknown) => {
    const folder = dir();
    const path = join(folder, "day.json");
    writeFileSync(
      join(folder, "off.json"),
      JSON.stringify({ holidays: ["2026-12-25"] }),
    );
    writeFileSync(
      path,
      JSON.stringify({
        holidaysFile: join(folder, "off.json"),
        clients: { acme: { name: "Acme", daysOff }, globex: {} },
      }),
    );
    return readConfig(path);
  };

  it("join the shared list for that client and no other", () => {
    const read = config([
      { from: "2026-12-21", until: "2027-01-05" },
      "2027-02-01",
    ]);
    expect(badDaysOff(read)).toEqual([]);
    expect(nextWorkingDay("2026-12-18", "acme")).toBe("2027-01-06");
    expect(nextWorkingDay("2026-12-18", "globex")).toBe("2026-12-21");
    expect(nextWorkingDay("2026-12-18")).toBe("2026-12-21");
    expect(isWorkingDay("2027-02-01", "acme")).toBe(false);
    expect(isDayOff("2026-12-21")).toBe(false);
    // The shared list counts for every client.
    expect(isWorkingDay("2026-12-25", "globex")).toBe(false);
  });

  it("names a client whose list cannot be read", () => {
    const bad = [
      ["21 Dec"],
      [{ from: "2026-12-21" }],
      "2026-12-21",
      { from: "2026-12-21", until: "2026-12-24" },
    ];
    for (const daysOff of bad) {
      const [line, ...rest] = badDaysOff(config(daysOff));
      expect(line).toStartWith("Acme has an entry in daysOff");
      expect(rest).toEqual([]);
    }
  });
});

describe("days off from the holidays file", () => {
  afterEach(() => setDaysOff([]));

  it("expands ranges, both ends included, and drops what is not a date", () => {
    expect(
      expandDays([
        "2027-01-05",
        { from: "2026-12-31", until: "2027-01-02" },
        "2026-02-31",
        "2026-13-01",
        { from: "2026-12-30", until: "2026-12-32" },
        { from: "2026-12-22", until: "2026-12-21" },
        { from: "2026-12-21" },
        7,
      ]),
    ).toEqual(["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-05"]);
  });

  it("reads the holidays list of a finance file", () => {
    const file = join(dir(), "finance.json");
    writeFileSync(
      file,
      JSON.stringify({ holidays: ["2026-12-25"], rules: {} }),
    );
    expect(readDaysOff(file)).toEqual(["2026-12-25"]);
  });

  it("gives no days off when the file is missing or unreadable", () => {
    const d = dir();
    expect(readDaysOff(join(d, "missing.json"))).toEqual([]);
    writeFileSync(join(d, "bad.json"), "{ not json");
    expect(readDaysOff(join(d, "bad.json"))).toEqual([]);
    writeFileSync(join(d, "none.json"), JSON.stringify({ holidays: "x" }));
    expect(readDaysOff(join(d, "none.json"))).toEqual([]);
  });

  it("readConfig sets the days off from the file the config names", () => {
    const d = dir();
    writeFileSync(
      join(d, "finance.json"),
      JSON.stringify({
        holidays: [{ from: "2026-12-24", until: "2026-12-25" }],
      }),
    );
    writeFileSync(
      join(d, "day.json"),
      JSON.stringify({ holidaysFile: join(d, "finance.json") }),
    );
    readConfig(join(d, "day.json"));
    expect(isDayOff("2026-12-24")).toBe(true);
    expect(isDayOff("2026-12-25")).toBe(true);
    expect(isDayOff("2026-12-23")).toBe(false);
  });
});
