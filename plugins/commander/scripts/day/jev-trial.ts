#!/usr/bin/env bun
/**
 * jev-trial — score the text rule and Jev against cases whose right answer
 * a person has set, for the question the To do sweep asks: does a worker's
 * To do list still hold this ask? An ask the list no longer holds is closed.
 *
 * Usage:
 *   bun jev-trial.ts --cases FILE [--yes 0.7] [--no 0.3]
 *
 * FILE is JSON: `{ "clientId": "...", "roles": { "Name": "the role" },
 * "cases": [{ "id", "ask", "toDo": ["..."], "stillAsked": true | false |
 * null }] }`. The roles add to day.json's `jev.roles`. A null right answer is
 * a case people could disagree on; it is run and shown, and left out of the
 * counts. Every text goes through the same filter as the sweep, and a case
 * that may not be sent is counted as the rule's. The cases file is not
 * kept in the repository, because it holds real asks.
 *
 * It prints one JSON object: each case with the rule's answer, Jev's
 * probability and the switch's answer, then the counts.
 */
import { readFileSync } from "node:fs";

import { flag, readConfig } from "./io.ts";
import { blockedOf, stillAsked } from "./jev.system.ts";
import { decide, jevSettings } from "./jev.ts";
import { sameText } from "./waiting.ts";

/** One case: an ask, a To do list, and whether the list still holds the ask. */
export interface TrialCase {
  id: string;
  ask: string;
  toDo: string[];
  stillAsked: boolean | null;
}

/** One case's outcome under each judge. A close is the answer false. */
export interface Outcome {
  id: string;
  truth: boolean | null;
  rule: boolean;
  p: number | null;
  switched: boolean;
  by: "jev" | "rule";
}

/** The counts that compare the judges: right answers, right closes and wrong closes. */
export function score(outcomes: readonly Outcome[]) {
  const scored = outcomes.filter((o) => o.truth !== null);
  const tally = (answer: (o: Outcome) => boolean) => ({
    right: scored.filter((o) => answer(o) === o.truth).length,
    closedRight: scored.filter((o) => !answer(o) && o.truth === false).length,
    closedWrong: scored.filter((o) => !answer(o) && o.truth === true).length,
    keptWrong: scored.filter((o) => answer(o) && o.truth === false).length,
  });
  const asked = scored.filter((o) => o.p !== null);
  return {
    cases: outcomes.length,
    scored: scored.length,
    shouldClose: scored.filter((o) => o.truth === false).length,
    rule: tally((o) => o.rule),
    jevAlone: {
      asked: asked.length,
      right: asked.filter((o) => o.p! >= 0.5 === o.truth).length,
    },
    switched: {
      ...tally((o) => o.switched),
      byJev: scored.filter((o) => o.by === "jev").length,
    },
  };
}

if (import.meta.main) {
  const path = flag("cases");
  if (typeof path !== "string") {
    console.error("jev-trial needs --cases FILE.");
    process.exit(2);
  }
  const input = JSON.parse(readFileSync(path, "utf8")) as {
    clientId: string;
    cases: TrialCase[];
    roles?: Record<string, string>;
  };
  const config = readConfig();
  const settings = jevSettings(
    {
      ...config.jev,
      on: true,
      roles: { ...config.jev?.roles, ...input.roles },
    },
    config.homeClientId,
    config.operator,
  );
  const number = (name: string, fallback: number) => {
    const value = flag(name);
    if (value === undefined) return fallback;
    const n = typeof value === "string" ? Number(value) : Number.NaN;
    if (!Number.isFinite(n)) {
      console.error(`--${name} needs a number from 0 to 1.`);
      process.exit(2);
    }
    return n;
  };
  const thresholds = {
    yes: number("yes", settings.yes),
    no: number("no", settings.no),
  };
  if (!(
    0 <= thresholds.no &&
    thresholds.no < thresholds.yes &&
    thresholds.yes <= 1
  )) {
    console.error("The thresholds need 0 <= --no < --yes <= 1.");
    process.exit(2);
  }
  const blocked = blockedOf(config);
  const warnings: string[] = [];
  const outcomes: Outcome[] = input.cases.map((c) => {
    const rule = c.toDo.some((item) => sameText(c.ask, item));
    const p = stillAsked(
      settings,
      blocked,
      { clientId: input.clientId, ask: c.ask, toDo: c.toDo },
      warnings,
    );
    const judged = decide(p, rule, thresholds);
    return {
      id: c.id,
      truth: c.stillAsked,
      rule,
      p,
      switched: judged.value,
      by: judged.by,
    };
  });
  console.log(
    JSON.stringify(
      {
        model: settings.model,
        thresholds,
        outcomes,
        counts: score(outcomes),
        warnings,
      },
      null,
      2,
    ),
  );
}
