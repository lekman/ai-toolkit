import { describe, expect, it } from "bun:test";

import { look } from "../fixtures/shared.ts";
import { days } from "../fixtures/variants.ts";
import { renderBrief, renderEvening } from "../render.ts";
import { decideSection, waitingSection } from "./decide.ts";
import { doneSection } from "./done.ts";
import { briefHeader, eveningHeader, hero } from "./hero.ts";
import { effortSection, orderSection, proposedSection } from "./order.ts";
import { BRIEF_TABS, EVENING_TABS, tabBar, tabScript } from "./tabs.ts";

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
});
