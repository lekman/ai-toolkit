#!/usr/bin/env bun
/**
 * export — print one day's file as JSON, for another tool to read.
 *
 * Usage:
 *   bun export.ts [--date YYYY-MM-DD]             the day without its private parts
 *   bun export.ts [--date YYYY-MM-DD] --private   the day as stored, money included
 *
 * The private parts are the Admin session's finance pack and account
 * actions, the wrap's summary, which names the money in short, and the links
 * to the archived pages. They are left out unless --private is given, so a
 * tool that asks for a day gets no money and no link to it by default. The output follows contract.ts and
 * day.schema.json, and always names the contract's version.
 *
 * Exit codes: 0 printed; 1 the day has no file, the date is not a day, or
 * the file is at another version of the contract.
 */
import { existsSync } from "node:fs";

import { atVersion, withoutPrivate } from "./contract.ts";
import { checkedDay, dayPath, flag, readConfig, readDay } from "./io.ts";
import { today } from "./model.ts";

if (import.meta.main) {
  try {
    const given = flag("date");
    if (given === true) throw new Error("--date needs a day, as YYYY-MM-DD");
    const date =
      typeof given === "string"
        ? checkedDay(given)
        : today(readConfig().timezone);
    if (!existsSync(dayPath(date)))
      throw new Error(`no day file at ${dayPath(date)}`);
    const day = readDay(date);
    console.log(
      JSON.stringify(
        flag("private") === true ? atVersion(day) : withoutPrivate(day),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(`export: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
