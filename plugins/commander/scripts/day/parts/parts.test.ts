import { describe, expect, it } from "bun:test";

import { look } from "../fixtures/shared.ts";
import { archive, days } from "../fixtures/variants.ts";
import { esc, renderBrief, renderEvening, renderIndex } from "../render.ts";
import {
  briefCalendarSection,
  eveningCalendarSection,
  travelSection,
} from "./calendar.ts";
import { decideSection, heldLines, waitingSection } from "./decide.ts";
import { doneSection } from "./done.ts";
import { filterScript, filterTools } from "./filter.ts";
import {
  cashSection,
  financeSections,
  forecastSection,
  movedSection,
  profitSection,
  waterfallSections,
} from "./finance.ts";
import { briefHeader, eveningHeader, hero } from "./hero.ts";
import { indexBody } from "./index-list.ts";
import {
  aboutTodaySection,
  accountsSection,
  beforeStartSection,
  keyDatesSection,
  standupSection,
  tomorrowSection,
} from "./notes.ts";
import { effortSection, orderSection, proposedSection } from "./order.ts";
import { promisesSection, valueSection } from "./outcome.ts";
import { briefPrsSection, eveningPrsSection } from "./prs.ts";
import { head } from "./shell.ts";
import { STYLES } from "./styles.ts";
import { BRIEF_TABS, EVENING_TABS, tabBar, tabScript } from "./tabs.ts";
import { tokens } from "./tokens.ts";

describe("the brief's filter", () => {
  const day = days.brief.day;
  const rows = (html: string) =>
    html.match(/<(tr|li)[^>]*data-clients[^>]*>/g)!;

  it("is the same beside each list of work and names every client with a row", () => {
    const tools = filterTools(day.brief!);
    for (const html of [
      decideSection(day),
      orderSection(day),
      proposedSection(day),
    ])
      expect(html.split(tools)).toHaveLength(2);
    const ids = new Set([
      ...day.brief!.asks!.flatMap((a) => a.clientIds),
      ...day.brief!.planned.map((p) => p.clientId),
    ]);
    expect(tools.match(/<option/g)).toHaveLength(ids.size + 1);
    expect(tools).toContain('<option value="">All clients</option>');
    expect(tools).toContain('<option value="acme">Acme</option>');
  });

  it("finds the clients and the state of each row", () => {
    const asks = day.brief!.asks!;
    const waiting = rows(decideSection(day));
    expect(waiting).toHaveLength(asks.length);
    expect(waiting.filter((r) => r.includes('class="decided"'))).toHaveLength(
      asks.filter((a) => a.status !== "open").length,
    );
    expect(waiting[0]).toContain(
      `data-clients="${esc(JSON.stringify(asks[0]!.clientIds))}"`,
    );
    expect(rows(orderSection(day))).toHaveLength(day.brief!.planned.length);
    const moves = day.brief!.planned.filter((p) => p.moveTo);
    const later = rows(proposedSection(day));
    expect(later).toHaveLength(moves.length);
    expect(later.filter((r) => r.includes('class="decided"'))).toHaveLength(1);
  });

  it("is on the brief only, and not beside an empty table", () => {
    expect(renderBrief(day, look)).toContain(filterScript);
    expect(renderEvening(days.wrap.day, look)).not.toContain(filterScript);
    const empty = { ...day, brief: { ...day.brief!, planned: [] } };
    expect(orderSection(empty)).not.toContain("<select");
  });

  it("cannot be given markup by a client's name or id", () => {
    const id = '"><script>';
    const brief = {
      ...day.brief!,
      clients: [],
      planned: [{ ...day.brief!.planned[0]!, clientId: id }],
    };
    expect(orderSection({ ...day, brief })).not.toContain("<script>");
    expect(filterTools(brief)).not.toContain("<script>");
  });
});

describe("a load from weekly hours", () => {
  const day = structuredClone(days.brief.day);
  const brief = day.brief!;
  brief.load.budget = {
    clients: [
      {
        clientId: "acme",
        name: "Acme",
        weekly: 20,
        logged: 6,
        meetings: 1,
        left: 13,
        today: 6.5,
        planned: 9,
      },
    ],
    other: 0,
    planned: 9,
    capacity: 6.5,
  };

  it("shows hours at the top and each client's week", () => {
    const tiles = briefHeader(day).tiles[0]!;
    expect(tiles[0]!.s).toBe("153% of the hours left");
    expect(tiles[1]).toEqual({
      k: "Planned work",
      v: "9 h",
      s: "6.5 h left for today",
    });
    expect(effortSection(day)).toContain("13 of 20 h left this week");
  });

  it("says so when no hours are left", () => {
    brief.load.ratio = null;
    expect(briefHeader(day).tiles[0]![0]!.s).toBe("no hours left today");
  });
});

describe("the parts of a day page", () => {
  it("the morning brief is put together from its parts", () => {
    for (const { day } of [days.brief, days.briefLight, days.briefMorning]) {
      const page = renderBrief(day, look);
      for (const part of [
        hero(briefHeader(day)),
        tabBar(BRIEF_TABS),
        tabScript(BRIEF_TABS),
        decideSection(day),
        orderSection(day),
        proposedSection(day),
        effortSection(day),
        beforeStartSection(day),
        keyDatesSection(day),
        briefCalendarSection(day),
        travelSection("today", day.brief!.travel),
        briefPrsSection(day),
        accountsSection(day),
        standupSection(day),
      ])
        expect(page).toContain(part);
    }
  });

  it("the evening report is put together from its parts", () => {
    for (const { day } of [days.wrap, days.wrapNoFinance]) {
      const page = renderEvening(day, look);
      for (const part of [
        hero(eveningHeader(day)),
        tabBar(EVENING_TABS),
        tabScript(EVENING_TABS),
        waitingSection(day),
        doneSection(day),
        aboutTodaySection(day),
        valueSection(day),
        promisesSection(day),
        ...financeSections(day),
        eveningPrsSection(day),
        eveningCalendarSection(day),
        travelSection("travel", day.wrap!.travel),
        tomorrowSection(day),
      ])
        expect(page).toContain(part);
    }
  });

  it("a part with nothing to show gives no markup", () => {
    const light = days.briefLight.day;
    expect(proposedSection(light)).toBe("");
    const none = {
      ...light,
      brief: { ...light.brief!, asks: undefined, waiting: [] },
    };
    expect(decideSection(none)).toBe("");
    const wrap = days.wrap.day;
    expect(
      waitingSection({
        ...wrap,
        wrap: { ...wrap.wrap!, waiting: [], waitingDone: [] },
      }),
    ).toBe("");
  });

  it("names the asks a page holds back, one line per client", () => {
    const held = [
      {
        clientId: "globex",
        clientName: "Globex",
        count: 13,
        until: "2027-01-04",
      },
      { clientId: "acme", count: 1, until: "2026-12-23" },
    ];
    const lines = heldLines(held, (id) => id.toUpperCase());
    expect(lines).toContain("Globex: 13 asks held until");
    expect(lines).toContain("ACME: 1 ask held until");
    expect(heldLines([], (id) => id)).toBe("");
    const wrap = days.wrap.day;
    expect(
      waitingSection({
        ...wrap,
        wrap: {
          ...wrap.wrap!,
          waiting: [],
          waitingDone: [],
          waitingHeld: held,
        },
      }),
    ).toContain("13 asks held until");
  });

  it("the hero leaves out a row with no tiles", () => {
    const html = hero(eveningHeader(days.wrapNoFinance.day));
    expect(html.match(/class="tiles"/g)).toHaveLength(1);
    expect(
      hero(eveningHeader(days.wrap.day)).match(/class="tiles"/g),
    ).toHaveLength(2);
  });

  it("the Finance tab is its sections in order, and one notice with no pack", () => {
    const day = days.wrap.day;
    const tab = financeSections(day);
    for (const part of [
      movedSection(day),
      forecastSection(day),
      cashSection(day),
      profitSection(day),
      ...waterfallSections(day),
    ]) {
      expect(part).not.toBe("");
      expect(tab).toContain(part);
    }
    expect(tab.indexOf(movedSection(day))).toBeLessThan(
      tab.indexOf(profitSection(day)),
    );
    const none = days.wrapNoFinance.day;
    expect(financeSections(none)).toHaveLength(1);
    expect(financeSections(none)[0]).toContain("No finance pack");
    expect(movedSection(none)).toBe("");
    expect(waterfallSections(none)).toEqual([]);
  });

  it("the archive index is the shell around its list", () => {
    expect(renderIndex(archive, look)).toContain(indexBody(archive));
    expect(indexBody([])).toContain("No page is archived yet.");
  });
});

describe("the styles", () => {
  it("start with the design values, and every page carries all of them", () => {
    expect(STYLES.startsWith(tokens)).toBe(true);
    for (const page of [
      renderBrief(days.brief.day, look),
      renderEvening(days.wrap.day, look),
      renderIndex(archive, look),
    ])
      expect(page).toContain(`<style>${STYLES}</style>`);
  });

  it("hold no markup, so a style cannot close its own element", () => {
    expect(STYLES).not.toContain("<");
  });

  it("only a page with tabs hides the tabs that are not open", () => {
    expect(head("A page", true)).toContain('classList.add("js")');
    expect(head("A page", false)).not.toContain("<script>");
  });
});
