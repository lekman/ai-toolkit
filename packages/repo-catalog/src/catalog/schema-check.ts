import { Ajv, type ErrorObject } from "ajv";
import addFormats from "ajv-formats";
import Ajv2020 from "ajv/dist/2020.js";

/** Checks data against a JSON Schema, draft 2020-12 or draft-07. */
export class SchemaCheck {
  /** One plain line per problem, or [] when the data passes. */
  static validate(schema: Record<string, unknown>, data: unknown): string[] {
    const is2020 = String(schema.$schema ?? "").includes("2020-12");
    const ajv = is2020
      ? new Ajv2020({ allErrors: true, strict: false })
      : new Ajv({ allErrors: true, strict: false });
    (addFormats as unknown as (a: unknown) => void)(ajv);
    const validate = ajv.compile(schema);
    if (validate(data)) return [];
    return (validate.errors ?? []).map(SchemaCheck.describe);
  }

  private static describe(e: ErrorObject): string {
    const where = e.instancePath === "" ? "the file" : e.instancePath;
    const extra =
      e.keyword === "additionalProperties"
        ? ` (${String((e.params as { additionalProperty?: string }).additionalProperty)})`
        : e.keyword === "enum"
          ? ` (${((e.params as { allowedValues?: unknown[] }).allowedValues ?? []).join(", ")})`
          : "";
    return `${where}: ${e.message ?? e.keyword}${extra}`;
  }
}
