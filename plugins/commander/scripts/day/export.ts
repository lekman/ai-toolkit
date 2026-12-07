#!/usr/bin/env bun
/**
 * export — print one day's file as JSON, for another tool to read.
 *
 * Usage:
 *   bun export.ts [--date YYYY-MM-DD]             the day without its private parts
 *   bun export.ts [--date YYYY-MM-DD] --private   the day as stored, money included
 *
 * The private parts are the Admin session's finance pack and account
 * actions. They are left out unless --private is given, so a tool that asks
 * for a day gets no money by default. The output follows contract.ts and
 * day.schema.json, and always names the contract's version.
 *
 * Exit codes: 0 printed; 1 the day has no file, or the date is not a day.
 */
import { atVersion, withoutPrivate } from "./contract.ts";
import { checkedDay, dayPath, flag, readConfig, readDay } from "./io.ts";
import { today } from "./model.ts";

if (import.meta.main) {
  try {
    const date =
      typeof flag("date") === "string"
        ? checkedDay(flag("date") as string)
        : today(readConfig().timezone);
    const day = readDay(date);
    if (!day.brief && !day.wrap && !day.standup)
      throw new Error(`no day file at ${dayPath(date)}`);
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
