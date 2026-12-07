/**
 * Make the JSON Schema of a day file from the types in the commander
 * plugin's contract.ts, and write it beside them as day.schema.json.
 *
 *   bun run schema
 *
 * The plugin is installed by copying its folder and runs with no
 * dependencies, so the schema is made here and committed there.
 * tests/schema.test.ts fails when the committed file is not what this makes.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createGenerator } from "ts-json-schema-generator";

import {
  CONTRACT_VERSION,
  PRIVATE_PARTS,
} from "../../../plugins/commander/scripts/day/contract.ts";

const day = join(import.meta.dir, "../../../plugins/commander/scripts/day");

/** Where the schema is committed. */
export const schemaPath = join(day, "day.schema.json");

/**
 * The schema of a day file, from the DayFile type.
 * @returns The schema, with the contract's version and its private parts.
 */
export function generate(): Record<string, unknown> {
  const made = createGenerator({
    // A reader must accept a field it does not know, because a new optional
    // field does not change the contract's version.
    additionalProperties: true,
    path: join(day, "contract.ts"),
    skipTypeCheck: true,
    topRef: false,
    tsconfig: join(import.meta.dir, "../tsconfig.json"),
    type: "DayFile",
  }).createSchema("DayFile") as Record<string, unknown>;
  const { $schema, ...rest } = made;
  // The type says the version is a number. This schema describes one
  // version, so a file that names another one does not pass. A file with no
  // version is version 1 and still passes.
  const properties = rest.properties as Record<string, Record<string, unknown>>;
  properties.version = { ...properties.version, const: CONTRACT_VERSION };
  return {
    $schema,
    $id: "https://github.com/lekman/ai-toolkit/blob/main/plugins/commander/scripts/day/day.schema.json",
    title: "Day file",
    description: `One day of the commander plugin: the morning brief, the evening wrap and the stand-up. Contract version ${CONTRACT_VERSION}.`,
    "x-version": CONTRACT_VERSION,
    // The parts that hold money or lead to it, as JSON Pointers. export.ts leaves them out
    // unless it is asked for them.
    "x-private": PRIVATE_PARTS.map((part) => `/${part.replaceAll(".", "/")}`),
    ...rest,
  };
}

if (import.meta.main) {
  writeFileSync(schemaPath, JSON.stringify(generate(), null, 2) + "\n");
  console.log(`day-report: wrote ${schemaPath}`);
}
