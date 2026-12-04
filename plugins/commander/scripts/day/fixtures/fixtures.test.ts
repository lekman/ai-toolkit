import { describe, expect, it } from "bun:test";

import { renderBrief, renderEvening } from "../render.ts";
import { briefDay } from "./brief-day.ts";
import { look } from "./shared.ts";
import { wrapDay } from "./wrap-day.ts";

/** What a tab shows when the day file gave it nothing. */
const EMPTY_TAB = "No data came for this tab.";

describe("the made-up days", () => {
  it("fill every tab of the brief", () => {
    const html = renderBrief(briefDay, look);
    expect(html).not.toContain(EMPTY_TAB);
    expect(html).toContain("Overloaded");
    expect(html).toContain("Send the cost summary to the sponsor");
  });

  it("fill every tab of the evening report", () => {
    const html = renderEvening(wrapDay, look);
    expect(html).not.toContain(EMPTY_TAB);
    expect(html).not.toContain("No finance pack");
    expect(html).toContain("Owed to you");
  });

  it("name only invented clients", () => {
    const clients = new Set([
      ...briefDay.brief!.clients.map((c) => c.name),
      ...wrapDay.wrap!.done.map((d) => d.clientName),
    ]);
    expect([...clients].sort()).toEqual(["Acme", "Globex", "Initech"]);
  });
});
