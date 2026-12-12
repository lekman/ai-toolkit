import { expect, test } from "bun:test";

import { CatalogFile, Entities, SchemaCheck } from "../src/catalog";
import { Inventories } from "../src/inventory";
import { harbourRepo } from "./fixtures";

const settings = {
  apiVersion: "catalog.example.com/v1",
  schemaUrl: "https://example.com/catalog/v1.json",
};
const generated = () => Entities.fromInventory(Inventories.scan(harbourRepo()));

test("makes kebab refs and readable titles", () => {
  expect(Entities.slug("@acme/Hosted_API v2")).toBe("hosted-api-v2");
  expect(Entities.slug("fortress.core")).toBe("fortress-core");
  expect(Entities.slug("ledgerService")).toBe("ledger-service");
  expect(Entities.title("@acme/hosted-api")).toBe("Hosted API");
});

test("turns the inventory into entities with refs, links and the system", () => {
  const e = generated();
  expect(e.map((x) => x.ref)).toEqual([
    "system:harbour",
    "component:portal",
    "component:harbour-infra",
    "component:harbour-cli",
    "component:harbour-core",
    "component:ledger-service",
    "component:harbour-tests",
    "api:ledger-api",
    "resource:ledger-store",
  ]);
  expect(e.find((x) => x.ref === "component:ledger-service")).toEqual({
    kind: "component",
    links: [{ rel: "providesApi", to: "api:ledger-api" }],
    owner: "@acme/harbour-team",
    path: "services/ledger",
    ref: "component:ledger-service",
    source: "generated",
    system: "system:harbour",
    title: "Ledger Service",
    type: "service",
  });
  expect(e.find((x) => x.ref === "component:harbour-infra")?.links).toEqual([
    { rel: "provisions", to: "resource:ledger-store" },
  ]);
  expect(e.every((x) => x.source === "generated")).toBe(true);
});

test("gives two things with the same name different refs", () => {
  const inv = Inventories.scan(
    harbourRepo({
      "services/other/package.json": JSON.stringify({ name: "@zeta/core" }),
    }),
  );
  const refs = Entities.fromInventory(inv).map((x) => x.ref);
  expect(refs).toContain("component:harbour-core");
  expect(refs).toContain("component:harbour-core-2");
});

test("a new file starts with the schema line and the apiVersion", () => {
  const { report, text } = CatalogFile.merge(null, generated(), settings);
  expect(text.split("\n").filter(Boolean).slice(0, 3)).toEqual([
    "# yaml-language-server: $schema=https://example.com/catalog/v1.json",
    "apiVersion: catalog.example.com/v1",
    "entities:",
  ]);
  expect(report.added).toHaveLength(9);
  expect(CatalogFile.schemaUrlOf(text)).toBe(settings.schemaUrl);
  expect(() => CatalogFile.merge(null, generated(), {})).toThrow(
    "schema URL and an apiVersion",
  );
});

test("a rerun with nothing changed gives the same text", () => {
  const first = CatalogFile.merge(null, generated(), settings).text;
  const again = CatalogFile.merge(first, generated(), {});
  expect(again.text).toBe(first);
  expect(again.report).toEqual({
    added: [],
    kept: [],
    removed: [],
    updated: [],
  });
});

test("a rerun keeps operator entries and their comments, and rewrites generated ones", () => {
  const first = CatalogFile.merge(null, generated(), settings).text;
  const edited = first
    .replace("title: Core\n", "title: Core\n    cell: cell:ledgers\n")
    .replace(
      "entities:\n",
      'entities:\n  # Written by hand.\n  - ref: component:ledger-service\n    kind: component\n    title: Ledger\n    source: operator\n    system: system:harbour\n    owner: "@acme/payments"\n  - ref: component:gone\n    kind: component\n    title: Gone\n    source: generated\n',
    );
  const { report, text } = CatalogFile.merge(edited, generated(), {});
  const entities = CatalogFile.entitiesOf(text);
  expect(text).toContain("# Written by hand.");
  expect(entities.filter((e) => e.ref === "component:ledger-service")).toEqual([
    {
      kind: "component",
      owner: "@acme/payments",
      ref: "component:ledger-service",
      source: "operator",
      system: "system:harbour",
      title: "Ledger",
    },
  ]);
  expect(entities.find((e) => e.ref === "component:harbour-core")?.cell).toBe(
    "cell:ledgers",
  );
  expect(report).toEqual({
    added: [],
    kept: ["component:ledger-service"],
    removed: ["component:gone", "component:ledger-service"],
    updated: [],
  });
});

test("a component renamed by hand is not added again under its generated ref", () => {
  const first = CatalogFile.merge(null, generated(), settings).text;
  const renamed = first.replace(
    "  - ref: component:ledger-service\n    kind: component\n    title: Ledger Service\n    source: generated\n",
    "  - ref: component:ledger\n    kind: component\n    title: Ledger Service\n    source: operator\n",
  );
  expect(renamed).not.toBe(first);
  const { report, text } = CatalogFile.merge(renamed, generated(), {});
  const refs = CatalogFile.entitiesOf(text).map((e) => e.ref);
  expect(refs).toContain("component:ledger");
  expect(refs).not.toContain("component:ledger-service");
  expect(report.added).toEqual([]);
});

test("a refresh keeps a schema line that sits directly above apiVersion", () => {
  const first = CatalogFile.merge(null, generated(), settings).text.replace(
    "\n\napiVersion",
    "\napiVersion",
  );
  expect(first.split("\n")[1]).toStartWith("apiVersion:");
  const { text } = CatalogFile.merge(first, generated(), {});
  expect(CatalogFile.schemaUrlOf(text)).toBe(settings.schemaUrl);
  expect(text.match(/yaml-language-server/g)).toHaveLength(1);
});

test("a generated component keeps its fields when its ref moves to another folder", () => {
  const two = harbourRepo({
    "services/other/package.json": JSON.stringify({ name: "@zeta/core" }),
  });
  const first = CatalogFile.merge(
    null,
    Entities.fromInventory(Inventories.scan(two)),
    settings,
  ).text.replace(
    "    path: packages/core\n",
    "    path: packages/core\n    cell: cell:shared\n",
  );
  // packages/core goes, so services/other now gets the unsuffixed ref.
  const after = harbourRepo({
    "services/other/package.json": JSON.stringify({ name: "@zeta/core" }),
  });
  const files = after.files().filter((f) => f !== "packages/core/package.json");
  const repo = Object.assign(after, { files: () => files });
  const { text } = CatalogFile.merge(
    first,
    Entities.fromInventory(Inventories.scan(repo)),
    {},
  );
  const other = CatalogFile.entitiesOf(text).find(
    (e) => e.path === "services/other",
  );
  expect(other?.ref).toBe("component:harbour-core");
  expect(other?.cell).toBeUndefined();
});

test("entries that are not objects are left to the schema", () => {
  expect(
    CatalogFile.entitiesOf(
      "apiVersion: x\nentities:\n  - null\n  - ref: component:a\n    kind: component\n    title: A\n",
    ),
  ).toEqual([{ kind: "component", ref: "component:a", title: "A" }]);
});

test("drift names components missing from the file and generated entries the code no longer has", () => {
  const code = generated();
  const file = [
    ...code.filter((e) => e.ref !== "component:harbour-core"),
    {
      kind: "component",
      ref: "component:old",
      source: "generated" as const,
      title: "Old",
    },
    {
      kind: "component",
      ref: "component:external",
      source: "operator" as const,
      title: "External",
    },
  ];
  expect(CatalogFile.drift(code, file).map((d) => [d.problem, d.ref])).toEqual([
    ["missing", "component:harbour-core"],
    ["removed", "component:old"],
  ]);
  expect(CatalogFile.drift(code, code)).toEqual([]);
});

test("drift matches a component by its path first, so a ref renamed by hand still matches", () => {
  const code = generated();
  const renamed = code.map((e) =>
    e.ref === "component:ledger-service"
      ? { ...e, ref: "component:ledger", source: "operator" as const }
      : e,
  );
  expect(CatalogFile.drift(code, renamed)).toEqual([]);
  const moved = code.map((e) =>
    e.ref === "component:ledger-service" ? { ...e, path: "services/old" } : e,
  );
  expect(CatalogFile.drift(code, moved).map((d) => [d.problem, d.ref])).toEqual(
    [
      ["missing", "component:ledger-service"],
      ["removed", "component:ledger-service"],
    ],
  );
});

const schema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  additionalProperties: false,
  properties: {
    apiVersion: { const: "catalog.example.com/v1" },
    entities: {
      items: {
        properties: {
          kind: { enum: ["system", "component", "api", "resource"] },
          ref: { pattern: "^[a-z]+:[a-z0-9-]+$", type: "string" },
          source: { enum: ["generated", "operator"] },
          title: { minLength: 1, type: "string" },
        },
        required: ["ref", "kind", "title"],
        type: "object",
      },
      type: "array",
    },
    homepage: { format: "uri", type: "string" },
  },
  required: ["apiVersion", "entities"],
  type: "object",
};

test("passes a valid file and lists each problem in an invalid one", () => {
  const text = CatalogFile.merge(null, generated(), settings).text;
  expect(SchemaCheck.validate(schema, Bun.YAML.parse(text))).toEqual([]);
  expect(
    SchemaCheck.validate(schema, {
      apiVersion: "catalog.example.com/v1",
      entities: [{ kind: "moon", ref: "Bad Ref", title: "" }],
      extra: 1,
      homepage: "not a url",
    }),
  ).toEqual([
    "the file: must NOT have additional properties (extra)",
    "/entities/0/kind: must be equal to one of the allowed values (system, component, api, resource)",
    '/entities/0/ref: must match pattern "^[a-z]+:[a-z0-9-]+$"',
    "/entities/0/title: must NOT have fewer than 1 characters",
    '/homepage: must match format "uri"',
  ]);
});

test("reads a draft-07 schema too", () => {
  expect(
    SchemaCheck.validate(
      {
        $schema: "http://json-schema.org/draft-07/schema#",
        required: ["a"],
        type: "object",
      },
      {},
    ),
  ).toEqual(["the file: must have required property 'a'"]);
});
