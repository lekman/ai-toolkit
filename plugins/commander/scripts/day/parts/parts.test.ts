import { describe, expect, it } from "bun:test";

import { look } from "../fixtures/shared.ts";
import { archive, days } from "../fixtures/variants.ts";
import { renderBrief, renderEvening, renderIndex } from "../render.ts";
import {
  briefCalendarSection,
  eveningCalendarSection,
  travelSection,
} from "./calendar.ts";
import { decideSection, waitingSection } from "./decide.ts";
import { doneSection } from "./done.ts";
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
